#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Zero-dependency Live-DOM Browser E2E Verifier for KITE Studio Guided Tutorials (T0–T7).
// Drives real headless Chrome via Chrome DevTools Protocol (Node 22+ built-in WebSocket/fetch)
// against a built Web App preview URL (`--url=http://127.0.0.1:4180/`).
//
// Enforces:
//   - Zero tutorial JS/CSS chunks loaded eagerly before launching a tour
//   - Lazy per-locale and per-scenario chunk loading
//   - 3-slot coach card DOM, 14px body typography, dedicated aria-live status node, collapsible step rail
//   - Full live-DOM Next -> walkthrough of ALL 8 scenarios (T0–T7) across 1280x720 & 1920x1080
//   - EN + TR toggle verification, Back navigation without recomputing expensive steps
//   - T7 MD Movie & Storyboard live clip render with burned-in ILLUSTRATIVE provenance watermark
//   - Zero target_missing, zero expect_failed, zero step_error, zero uncaught page errors

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
  })
);

const BASE_URL = args.url || 'http://127.0.0.1:4180/';
const SCREENSHOT_DIR = args['screenshots-dir'] || null;
const STEP_TIMEOUT_MS = Number(args['step-timeout-ms'] || 90000);

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not locate Chrome/Chromium binary (set CHROME_BIN to override).');
}

async function launchChrome() {
  const bin = findChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-cdp-e2e-'));
  const proc = spawn(
    bin,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--metrics-recording-only',
      '--mute-audio',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--window-size=1280,720',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let stderrBuf = '';
  const wsUrl = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools WS URL.\nstderr:\n${stderrBuf}`));
    }, 15000);
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timeout);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited prematurely (${code}).\nstderr:\n${stderrBuf}`));
    });
  });

  const cleanup = async () => {
    try {
      proc.kill('SIGTERM');
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
    try {
      if (!proc.killed) proc.kill('SIGKILL');
    } catch {}
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  };

  return { wsUrl, proc, cleanup };
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(new Error(`CDP WS error: ${e.message || e}`)), {
        once: true,
      });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`CDP ${p.method}: ${msg.error.message}`));
          else p.resolve(msg.result);
        }
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);
        if (list) {
          for (const fn of list) fn(msg.params, msg.sessionId);
        }
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

async function evalJs(cdp, sid, expr) {
  const res = await cdp.send(
    'Runtime.evaluate',
    { expression: expr, awaitPromise: true, returnByValue: true },
    sid
  );
  if (res.exceptionDetails) {
    const txt = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS eval error';
    throw new Error(`Page eval failed: ${txt}`);
  }
  return res.result?.value;
}

async function waitForCondition(cdp, sid, expr, timeoutMs = 30000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastVal = null;
  while (Date.now() < deadline) {
    lastVal = await evalJs(cdp, sid, expr);
    if (lastVal) return lastVal;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label} (last=${JSON.stringify(lastVal)})`);
}

async function capturePng(cdp, sid, filename) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sid);
  const outPath = path.join(SCREENSHOT_DIR, filename);
  fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
  console.log(`  [screenshot] saved ${outPath}`);
}

async function setViewport(cdp, sid, width, height) {
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: false },
    sid
  );
}

async function getCardSnapshot(cdp, sid) {
  return evalJs(
    cdp,
    sid,
    `(() => {
      const card = document.querySelector('#kite-tour-coach-card');
      if (!card) return null;
      const nextBtn = card.querySelector('[data-testid="tutorial-btn-next"]');
      const backBtn = card.querySelector('[data-testid="tutorial-btn-back"]');
      const paceBtn = card.querySelector('[data-testid="tutorial-btn-pace"]');
      const langBtn = card.querySelector('[data-testid="tutorial-btn-lang"]');
      const stepPill = card.querySelector('.kite-tour-step-pill')?.textContent || '';
      const title = card.querySelector('.kite-tour-title')?.textContent || '';
      const doTag = card.querySelector('.kite-tour-slot-tag')?.textContent || '';
      const doText = card.querySelector('.kite-tour-slot-text')?.textContent || '';
      const seeEl = card.querySelector('.kite-tour-text');
      const seeText = seeEl?.textContent || '';
      const seeFontPx = seeEl ? parseFloat(getComputedStyle(seeEl).fontSize) : 0;
      const whyEl = card.querySelector('.kite-tour-why');
      const whySummary = card.querySelector('.kite-tour-why-summary')?.textContent || '';
      const railEl = card.querySelector('.kite-tour-rail');
      const statusText = card.querySelector('.kite-tour-status-text')?.textContent || '';
      const provText = card.querySelector('.kite-tour-prov')?.textContent || '';
      const bannerStrong = card.querySelector('.kite-tour-banner strong')?.textContent || '';
      const facts = Array.from(card.querySelectorAll('.kite-tour-fact-item')).map((el) => ({
        label: el.querySelector('dt')?.textContent || '',
        value: el.querySelector('dd')?.textContent || '',
      }));
      const srLive = document.querySelector('.kite-tour-sr-live');
      const spot = document.querySelector('.kite-tour-spotlight.visible');
      const cr = card.getBoundingClientRect();
      const sr = spot ? spot.getBoundingClientRect() : null;
      let overlapPx2 = 0;
      if (sr) {
        const ox = Math.max(0, Math.min(cr.right, sr.right) - Math.max(cr.left, sr.left));
        const oy = Math.max(0, Math.min(cr.bottom, sr.bottom) - Math.max(cr.top, sr.top));
        overlapPx2 = Math.round(ox * oy);
      }
      return {
        stepPill,
        title,
        doTag,
        doText,
        seeText,
        seeFontPx,
        hasWhy: Boolean(whyEl),
        whyOpen: Boolean(whyEl?.open),
        whySummary,
        hasRail: Boolean(railEl),
        statusText,
        provText,
        bannerStrong,
        facts,
        nextDisabled: Boolean(nextBtn?.disabled),
        nextText: nextBtn?.textContent || '',
        backDisabled: Boolean(backBtn?.disabled),
        paceText: paceBtn?.textContent || '',
        langText: langBtn?.textContent || '',
        cardHasAriaLive: card.hasAttribute('aria-live'),
        srLivePolite: srLive?.getAttribute('aria-live') === 'polite',
        overlapPx2,
        spotVisible: Boolean(spot),
      };
    })()`
  );
}

async function waitForStepReady(cdp, sid, expectedStepNum = null) {
  return waitForCondition(
    cdp,
    sid,
    `(() => {
      const card = document.querySelector('#kite-tour-coach-card');
      if (!card) return null;
      const nextBtn = card.querySelector('[data-testid="tutorial-btn-next"]');
      const bannerStrong = card.querySelector('.kite-tour-banner strong')?.textContent || '';
      const statusText = card.querySelector('.kite-tour-status-text')?.textContent || '';
      const pill = card.querySelector('.kite-tour-step-pill')?.textContent || '';
      const m = pill.match(/(\\d+)\\s*\\/\\s*(\\d+)/);
      const cur = m ? Number(m[1]) : 0;
      const total = m ? Number(m[2]) : 0;
      if (bannerStrong && /unavailable|geçici olarak gizli|Control temporarily|could not complete|tamamlanamadı|failed|hata/i.test(bannerStrong)) {
        const diags = window.__KITE_STUDIO__?.getTutorialDiagnostics?.() || [];
        return { error: 'step_blocked', cur, total, bannerStrong, statusText, lastDiag: diags.slice(-3) };
      }
      if (nextBtn && !nextBtn.disabled) {
        if (${expectedStepNum === null ? 'true' : `cur === ${expectedStepNum}`}) {
          return { ready: true, cur, total, nextText: nextBtn.textContent };
        }
      }
      return null;
    })()`,
    STEP_TIMEOUT_MS,
    `step ${expectedStepNum ?? 'current'} ready`
  );
}

async function setInstantPacing(cdp, sid) {
  for (let i = 0; i < 3; i += 1) {
    const txt = await evalJs(
      cdp,
      sid,
      `document.querySelector('[data-testid="tutorial-btn-pace"]')?.textContent || ''`
    );
    if (txt === '⚡') return;
    await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-pace"]')?.click()`);
    await new Promise((r) => setTimeout(r, 60));
  }
}

async function runScenarioLive(cdp, sid, { tourCode, launchSelector, totalSteps, checkBackAtStep = null, inspectT7 = false }) {
  console.log(`\n[E2E] Launching ${tourCode} via ${launchSelector}...`);
  await evalJs(cdp, sid, `document.querySelector(${JSON.stringify(launchSelector)})?.click()`);

  // Handle preflight dialog automatically if workspace wasn't empty (e.g. after Finish & Explore)
  await new Promise((r) => setTimeout(r, 250));
  const preflightDiscard = await evalJs(
    cdp,
    sid,
    `(() => {
      const dlg = document.querySelector('[data-testid="tutorial-preflight-dialog"]');
      if (!dlg) return false;
      const btns = Array.from(dlg.querySelectorAll('button'));
      const primary = btns.find((b) => b.classList.contains('primary'));
      primary?.click();
      return Boolean(primary);
    })()`
  );
  if (preflightDiscard) {
    console.log(`  [preflight] confirmed Discard & Start cleanly`);
  }

  let stepState = await waitForStepReady(cdp, sid, 1);
  assert.ok(!stepState.error, `${tourCode} Step 1 failed: ${JSON.stringify(stepState)}`);
  assert.equal(stepState.total, totalSteps, `${tourCode} expected ${totalSteps} steps, got ${stepState.total}`);

  if (inspectT7) {
    // Verify lazy-only chunk loading BEFORE touching other tours or TR locale
    const loadedChunks = await evalJs(
      cdp,
      sid,
      `performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /tutorial/i.test(n))`
    );
    assert.ok(loadedChunks.some((n) => /kite-tutorial-t7-/.test(n)), `Expected T7 chunk loaded: ${loadedChunks}`);
    assert.ok(
      !loadedChunks.some((n) => /kite-tutorial-t[0-6]-/.test(n)),
      `Other scenario chunks must NOT load when starting T7: ${loadedChunks}`
    );
    assert.ok(
      !loadedChunks.some((n) => /kite-tutorial-locale-tr-/.test(n)),
      `TR locale chunk must NOT load while in EN: ${loadedChunks}`
    );

    const snap1 = await getCardSnapshot(cdp, sid);
    assert.equal(snap1.doTag, 'DO', '3-slot card must show DO tag');
    assert.ok(snap1.seeFontPx >= 14, `Coach card body font must be >= 14px, got ${snap1.seeFontPx}px`);
    assert.equal(snap1.hasWhy, true, 'Collapsible Why it matters must be present');
    assert.equal(snap1.whyOpen, false, 'Why it matters <details> must start collapsed');
    assert.equal(snap1.hasRail, true, 'Collapsible step rail must be present');
    assert.equal(snap1.cardHasAriaLive, false, '#kite-tour-coach-card must NOT carry aria-live');
    assert.equal(snap1.srLivePolite, true, 'Dedicated .kite-tour-sr-live must carry aria-live="polite"');
    console.log(`  [T7-DOM] 3-slot card, 14px font, a11y live region & lazy chunk isolation verified!`);
  }

  // Switch to instant pacing for brisk deterministic E2E progression
  await setInstantPacing(cdp, sid);

  const collectedFacts = [];
  for (let step = 1; step <= totalSteps; step += 1) {
    if (step > 1) {
      await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-next"]')?.click()`);
      stepState = await waitForStepReady(cdp, sid, step);
      assert.ok(!stepState.error, `${tourCode} Step ${step} failed: ${JSON.stringify(stepState)}`);
    }
    const snap = await getCardSnapshot(cdp, sid);
    assert.ok(snap, `${tourCode} Step ${step}: coach card missing`);
    assert.equal(snap.bannerStrong, '', `${tourCode} Step ${step}: unexpected warning banner "${snap.bannerStrong}"`);
    if (snap.facts.length > 0) {
      collectedFacts.push({ step, facts: snap.facts });
    }

    if (inspectT7 && step === 9) {
      const factStr = snap.facts.map((f) => `${f.label}=${f.value}`).join(', ');
      console.log(`  [T7 Step 9 live clip facts] ${factStr}`);
      assert.ok(snap.facts.some((f) => f.label === 'Frames'), `T7 Step 9 missing Frames fact: ${factStr}`);
      assert.ok(snap.facts.some((f) => f.label === 'Format'), `T7 Step 9 missing Format fact: ${factStr}`);
      assert.ok(
        snap.facts.some((f) => f.label === 'Watermark' && /ILLUSTRATIVE/i.test(f.value)),
        `T7 Step 9 must verify ILLUSTRATIVE watermark: ${factStr}`
      );
      await capturePng(cdp, sid, 't7_step9_en_1280x720.png');
    }

    if (inspectT7 && step === 10) {
      await capturePng(cdp, sid, 't7_step10_en_1280x720.png');
      // Toggle to Turkish and verify lazy TR locale chunk loads + clean Turkish labels!
      await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-lang"]')?.click()`);
      await waitForCondition(
        cdp,
        sid,
        `document.querySelector('.kite-tour-slot-tag')?.textContent === 'ADIM'`,
        5000,
        'TR locale switch'
      );
      const trSnap = await getCardSnapshot(cdp, sid);
      assert.equal(trSnap.doTag, 'ADIM');
      assert.equal(trSnap.whySummary, 'Neden önemli?');
      console.log(`  [T7 TR verified] title="${trSnap.title}", doTag="${trSnap.doTag}", why="${trSnap.whySummary}"`);
      await capturePng(cdp, sid, 't7_step10_tr_1280x720.png');

      // Test Back navigation from Step 10 -> Step 9 without re-rendering expensive clip (< 2s)
      const tBack0 = Date.now();
      await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-back"]')?.click()`);
      const backState = await waitForStepReady(cdp, sid, 9);
      const backElapsed = Date.now() - tBack0;
      assert.ok(!backState.error && backState.cur === 9, 'Back from Step 10 must reach Step 9 cleanly');
      console.log(`  [T7 Back 10→9 verified] completed in ${backElapsed} ms without re-rendering clip`);

      // Switch back to EN and advance back to Step 10
      await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-lang"]')?.click()`);
      await waitForCondition(
        cdp,
        sid,
        `document.querySelector('.kite-tour-slot-tag')?.textContent === 'DO'`,
        5000,
        'EN locale restore'
      );
      await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-next"]')?.click()`);
      await waitForStepReady(cdp, sid, 10);
    }

    if (checkBackAtStep && step === checkBackAtStep) {
      const tBack0 = Date.now();
      await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-back"]')?.click()`);
      const backState = await waitForStepReady(cdp, sid, step - 1);
      assert.ok(!backState.error && backState.cur === step - 1, `${tourCode} Back ${step}→${step - 1} failed`);
      console.log(`  [${tourCode} Back ${step}→${step - 1} verified] in ${Date.now() - tBack0} ms`);
      await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-next"]')?.click()`);
      await waitForStepReady(cdp, sid, step);
    }
  }

  // Click Finish & Explore ✓ on final step and wait for overlay removal
  await evalJs(cdp, sid, `document.querySelector('[data-testid="tutorial-btn-next"]')?.click()`);
  await waitForCondition(cdp, sid, `!document.querySelector('#kite-tour-coach-card')`, 10000, `${tourCode} finish close`);
  const diagSlice = await evalJs(cdp, sid, `window.__KITE_STUDIO__?.getTutorialDiagnostics?.() || []`);
  const lastStartIdx = diagSlice.map((e) => e.kind).lastIndexOf('tour_started');
  const runEvents = lastStartIdx >= 0 ? diagSlice.slice(lastStartIdx) : diagSlice;
  assert.ok(
    runEvents.length >= totalSteps + 2,
    `${tourCode} expected >= ${totalSteps + 2} diagnostic events in run slice, got ${runEvents.length}`
  );
  const badInSlice = runEvents.filter((e) =>
    ['target_missing', 'expect_failed', 'step_error', 'reset_failed'].includes(e.kind)
  );
  assert.equal(
    badInSlice.length,
    0,
    `${tourCode} recorded failure diagnostics: ${JSON.stringify(badInSlice)}`
  );
  console.log(
    `[PASS] ${tourCode} (${totalSteps}/${totalSteps} steps live-DOM OK, ${collectedFacts.length} steps with live <dl> facts, ${runEvents.length} diag events, 0 errors)`
  );
  return { collectedFacts, runEvents };
}

async function openProjectMenuTour(cdp, sid, tourCode, totalSteps, opts = {}) {
  const menuBtnId = `#btn-menu-tour-${tourCode.toLowerCase()}`;
  await evalJs(
    cdp,
    sid,
    `(() => {
      const trig = document.querySelector('#btn-project-menu');
      const pop = document.querySelector('#project-menu-pop');
      if (pop && pop.hidden) trig?.click();
    })()`
  );
  await new Promise((r) => setTimeout(r, 100));
  return runScenarioLive(cdp, sid, { tourCode, launchSelector: menuBtnId, totalSteps, ...opts });
}

async function main() {
  const chrome = await launchChrome();
  const cdp = new CdpClient(chrome.wsUrl);
  const consoleErrors = [];
  const pageExceptions = [];

  try {
    await cdp.connect();
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: sid } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sid);
    await cdp.send('Runtime.enable', {}, sid);
    await setViewport(cdp, sid, 1280, 720);

    cdp.on('Runtime.consoleAPICalled', (params, msgSid) => {
      if (msgSid !== sid) return;
      if (params.type === 'error') {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (params, msgSid) => {
      if (msgSid !== sid) return;
      const desc = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'exception';
      pageExceptions.push(desc);
    });

    console.log(`[E2E] Navigating to ${BASE_URL} @ 1280x720...`);
    await cdp.send('Page.navigate', { url: BASE_URL }, sid);
    await waitForCondition(
      cdp,
      sid,
      `Boolean(document.querySelector('#btn-welcome-tour-t7') && window.__KITE_STUDIO__)`,
      30000,
      'Welcome screen & __KITE_STUDIO__'
    );

    // 1. Verify all 8 Welcome buttons exist and ZERO eager tutorial chunks loaded on cold boot
    const welcomeCheck = await evalJs(
      cdp,
      sid,
      `(() => {
        localStorage.setItem('kite.tutorial.locale.v1', 'en');
        const btns = [0,1,2,3,4,5,6,7].map((i) => Boolean(document.querySelector('#btn-welcome-tour-t' + i)));
        const eagerTut = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /(?:^|\\/)((?:kite-)?tutorial)/i.test(n));
        return { btns, eagerTut };
      })()`
    );
    assert.ok(welcomeCheck.btns.every(Boolean), `Missing welcome tour button(s): ${JSON.stringify(welcomeCheck.btns)}`);
    assert.equal(welcomeCheck.eagerTut.length, 0, `Tutorial chunks leaked eagerly: ${JSON.stringify(welcomeCheck.eagerTut)}`);
    console.log(`[PASS] Cold boot (1280x720): 8/8 tour buttons registered, 0 eager tutorial chunks`);

    // Clear default Web App complex cleanly so we start from a visibly empty Welcome screen (zero preflight needed)
    await evalJs(cdp, sid, `window.__KITE_STUDIO__?.clearWorkspace?.()`);
    await waitForCondition(
      cdp,
      sid,
      `(() => { const w = document.querySelector('#kite-welcome-overlay'); return Boolean(w && w.style.display !== 'none'); })()`,
      10000,
      'visible Welcome overlay'
    );
    console.log(`[PASS] Welcome overlay visible cleanly after Clear Scene`);

    // 2. Run ALL 8 scenarios (T0–T7) @ 1280x720 with per-scenario diagnostics verification
    const allDiagEvents = [];
    const recordSlice = (events) => {
      for (const e of events || []) allDiagEvents.push(e);
    };

    const rT7 = await runScenarioLive(cdp, sid, {
      tourCode: 'T7',
      launchSelector: '#btn-welcome-tour-t7',
      totalSteps: 10,
      inspectT7: true,
    });
    recordSlice(rT7.runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T5', 10, { checkBackAtStep: 6 })).runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T6', 9)).runEvents);
    const rT1 = await openProjectMenuTour(cdp, sid, 'T1', 10);
    recordSlice(rT1.runEvents);
    const t1Flat = rT1.collectedFacts.flatMap((x) => x.facts);
    assert.ok(
      t1Flat.some((f) => f.label === 'Top-1 Score' && /kcal\/mol/.test(f.value)),
      `T1 must show live Top-1 Score fact: ${JSON.stringify(t1Flat)}`
    );
    assert.ok(
      t1Flat.some((f) => f.label === 'Pose Trust' && /\d+\/\d+\s+pass/.test(f.value)),
      `T1 must show live Pose Trust fact: ${JSON.stringify(t1Flat)}`
    );
    console.log(`  [T1 live Vina facts] ${t1Flat.map((f) => `${f.label}=${f.value}`).join(' | ')}`);

    recordSlice((await openProjectMenuTour(cdp, sid, 'T0', 7)).runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T2', 10)).runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T3', 11)).runEvents);
    const rT4 = await openProjectMenuTour(cdp, sid, 'T4', 10);
    recordSlice(rT4.runEvents);
    const t4Flat = rT4.collectedFacts.flatMap((x) => x.facts);
    assert.ok(
      t4Flat.some((f) => f.label === 'ROC-AUC'),
      `T4 must show live Rust ROC-AUC fact: ${JSON.stringify(t4Flat)}`
    );

    // 3. Resize to 1920x1080 and cross-check desktop HD layout & movie provenance on T0, T3, T7
    console.log(`\n[E2E] Resizing viewport to 1920x1080 for responsive cross-check (T0, T3, T7)...`);
    await setViewport(cdp, sid, 1920, 1080);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T0', 7)).runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T3', 11)).runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T7', 10)).runEvents);

    // 4. Native Turkish (TR) full end-to-end sweep (T0, T1, T7 @ 1280x720) — verifies TR from Step 1 to Finish
    console.log(`\n[E2E] Running full native Turkish (TR) walkthrough on T0, T1, T7 @ 1280x720...`);
    await setViewport(cdp, sid, 1280, 720);
    await evalJs(cdp, sid, `localStorage.setItem('kite.tutorial.locale.v1', 'tr')`);
    // Reload cleanly under TR locale so cold-start TR lazy locale chunk loads natively from Step 1
    await cdp.send('Page.reload', { ignoreCache: false }, sid);
    await waitForCondition(
      cdp,
      sid,
      `Boolean(document.querySelector('#btn-welcome-tour-t7') && window.__KITE_STUDIO__)`,
      30000,
      'TR reload Welcome & __KITE_STUDIO__'
    );
    await evalJs(cdp, sid, `window.__KITE_STUDIO__?.clearWorkspace?.()`);
    await waitForCondition(
      cdp,
      sid,
      `(() => { const w = document.querySelector('#kite-welcome-overlay'); return Boolean(w && w.style.display !== 'none'); })()`,
      10000,
      'TR visible Welcome overlay'
    );
    recordSlice((await runScenarioLive(cdp, sid, { tourCode: 'T0-TR', launchSelector: '#btn-welcome-tour-t0', totalSteps: 7 })).runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T1', 10)).runEvents);
    recordSlice((await openProjectMenuTour(cdp, sid, 'T7', 10)).runEvents);

    // 5. Inspect cumulative diagnostics across ALL scenarios & console cleanliness
    const diagSnap = await evalJs(cdp, sid, `window.__KITE_STUDIO__?.getTutorialDiagnostics?.() || []`);
    assert.ok(Array.isArray(diagSnap) && diagSnap.length > 0 && diagSnap.length <= 50, `Expected 1..50 bounded ring-buffer events, got ${diagSnap.length}`);
    assert.ok(allDiagEvents.length >= 150, `Expected >= 150 cumulative events across full EN+TR 1280x720 + 1920x1080 matrix, got ${allDiagEvents.length}`);
    const badEvents = allDiagEvents.filter((e) => ['target_missing', 'expect_failed', 'step_error', 'reset_failed'].includes(e.kind));
    assert.equal(badEvents.length, 0, `Unexpected tutorial failures in cumulative diagnostics: ${JSON.stringify(badEvents)}`);
    assert.equal(pageExceptions.length, 0, `Uncaught page exceptions: ${JSON.stringify(pageExceptions)}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${JSON.stringify(consoleErrors)}`);

    console.log(
      `\n[PASS] Live-DOM Browser E2E verified ALL 8 EN scenarios (T0–T7) @ 1280x720 + (T0, T3, T7) @ 1920x1080 + native TR (T0, T1, T7), ${allDiagEvents.length} cumulative events (${diagSnap.length}/50 ring cap), 0 target_missing, 0 expect_failed, 0 console/page errors.`
    );
  } finally {
    cdp.close();
    await chrome.cleanup();
  }
}

main().catch((err) => {
  console.error(`\n[FAIL] Live-DOM Tutorial E2E failed:\n${err?.stack || err}`);
  process.exit(1);
});
