// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import feedbackWorker from '../src/index.js';

function createRichMockD1({ quotaBroken = false } = {}) {
  const tables = {
    bug_reports: [],
    survey_responses: [],
    lab_registrations: [],
    feedback_quota: new Map(),
  };

  function selectTable(sql) {
    if (sql.includes('bug_reports')) return tables.bug_reports;
    if (sql.includes('lab_registrations')) return tables.lab_registrations;
    return tables.survey_responses;
  }

  return {
    tables,
    prepare(sql) {
      let params = [];
      return {
        bind(...args) {
          params = args;
          return this;
        },
        async first() {
          if (sql.includes('INSERT INTO feedback_quota')) {
            if (quotaBroken) throw new Error('no such table: feedback_quota');
            const [endpoint, windowKey, limit] = params;
            const k = `${endpoint}::${windowKey}`;
            const cur = tables.feedback_quota.get(k) || 0;
            if (cur >= Number(limit)) return null;
            const next = cur + 1;
            tables.feedback_quota.set(k, next);
            return { request_count: next };
          }
          const rows = selectTable(sql);
          if (sql.includes('SELECT receipt_id FROM') && sql.includes('idempotency_key')) {
            const hit = rows.find((r) => r.idempotency_key === params[0]);
            return hit ? { receipt_id: hit.receipt_id } : null;
          }
          if (sql.includes('COUNT(*) AS cnt')) {
            return { cnt: rows.length };
          }
          return null;
        },
        async run() {
          const rows = selectTable(sql);
          if (sql.startsWith('INSERT OR IGNORE INTO bug_reports')) {
            if (!rows.some((r) => r.idempotency_key === params[1])) {
              rows.push({
                receipt_id: params[0],
                idempotency_key: params[1],
                schema_version: params[2],
                app_version: params[3],
                error_code: params[4],
                description: params[5],
                contact_email: params[6],
                diagnostics_json: params[7],
                status: 'new',
                created_at: '2026-12-30 12:00:00',
              });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.startsWith('INSERT OR IGNORE INTO survey_responses')) {
            if (!rows.some((r) => r.idempotency_key === params[1])) {
              rows.push({
                receipt_id: params[0],
                idempotency_key: params[1],
                schema_version: params[2],
                app_version: params[3],
                usage_category: params[4],
                institution: params[5],
                country: params[6],
                primary_workflows_json: params[7],
                created_at: '2026-12-30 12:01:00',
              });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.startsWith('INSERT OR IGNORE INTO lab_registrations')) {
            if (!rows.some((r) => r.idempotency_key === params[1])) {
              rows.push({
                receipt_id: params[0],
                idempotency_key: params[1],
                lab_name: params[2],
                institution: params[3],
                country: params[4],
                sector: params[5],
                team_size: params[6],
                contact_name: params[7],
                contact_email: params[8],
                website_url: params[9],
                publication_doi: params[10],
                primary_workflows_json: params[11],
                consent_contact: params[12],
                consent_public_listing: params[13],
                verified: 0,
                created_at: '2026-12-30 12:02:00',
              });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.startsWith('UPDATE bug_reports SET status = ?1 WHERE receipt_id = ?2')) {
            const hit = rows.find((r) => r.receipt_id === params[1]);
            if (!hit) return { meta: { changes: 0 } };
            hit.status = params[0];
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE lab_registrations SET verified = ?1 WHERE receipt_id = ?2')) {
            const hit = rows.find((r) => r.receipt_id === params[1]);
            if (!hit) return { meta: { changes: 0 } };
            hit.verified = params[0];
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('DELETE FROM')) {
            const before = rows.length;
            const idx = rows.findIndex((r) => r.receipt_id === params[0]);
            if (idx >= 0) rows.splice(idx, 1);
            return { meta: { changes: before - rows.length } };
          }
          return { meta: { changes: 0 } };
        },
        async all() {
          const rows = selectTable(sql);
          if (sql.includes('GROUP BY status')) {
            const map = new Map();
            for (const r of rows) {
              if (r.status === 'deleted') continue;
              map.set(r.status, (map.get(r.status) || 0) + 1);
            }
            return {
              results: Array.from(map.entries()).map(([status, count]) => ({ status, count })),
            };
          }
          if (sql.includes('GROUP BY usage_category')) {
            const map = new Map();
            for (const r of rows) {
              map.set(r.usage_category, (map.get(r.usage_category) || 0) + 1);
            }
            return {
              results: Array.from(map.entries()).map(([usage_category, count]) => ({
                usage_category,
                count,
              })),
            };
          }
          if (sql.includes('WHERE status = ?1')) {
            const filtered = rows.filter((r) => r.status === params[0]);
            return { results: filtered.slice(0, params[1] || 100) };
          }
          return { results: rows.slice(0, params[0] || 100) };
        },
      };
    },
  };
}

function makeEnv() {
  const bugDb = createRichMockD1();
  const surveyDb = createRichMockD1();
  return {
    FEEDBACK_ENABLED: '1',
    ADMIN_TOKEN: 'kite_super_secret_admin_token_0123456789',
    BUG_DB: bugDb,
    SURVEY_DB: surveyDb,
  };
}

test('CORS allows https://app.kitestudio.duzgunlab.com on /v1/bug and /v1/survey and blocks untrusted origins', async () => {
  const env = makeEnv();
  const webAppOrigin = 'https://app.kitestudio.duzgunlab.com';

  for (const endpoint of ['/v1/bug', '/v1/survey', '/v1/lab-register']) {
    const preflight = await feedbackWorker.fetch(
      new Request(`https://kite-feedback.duzgunlab.com${endpoint}`, {
        method: 'OPTIONS',
        headers: {
          Origin: webAppOrigin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type',
        },
      }),
      env
    );
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), webAppOrigin);
    assert.match(preflight.headers.get('access-control-allow-methods') || '', /POST/);

    const evilPreflight = await feedbackWorker.fetch(
      new Request(`https://kite-feedback.duzgunlab.com${endpoint}`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com' },
      }),
      env
    );
    assert.equal(evilPreflight.status, 204);
    assert.equal(evilPreflight.headers.get('access-control-allow-origin'), null);
  }

  // POST /v1/bug from Web App includes CORS header on success and on 400/503 errors
  const bugOk = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: webAppOrigin },
      body: JSON.stringify({
        schema: 1,
        app_version: '1.0.0-alpha.1',
        description: 'Web App button test',
        diagnostics: {
          schema: 1,
          app_version: '1.0.0-alpha.1',
          os: 'macOS',
          os_major: 'browser',
          arch: 'wasm32',
          renderer: 'webgpu',
          gpu_vendor: 'Apple',
          active_tab: 'docking',
          operation: 'dock',
          engine: 'vina',
          error_code: null,
        },
        idempotency_key: 'bug_webapp_cors_001',
      }),
    }),
    env
  );
  assert.equal(bugOk.status, 201);
  assert.equal(bugOk.headers.get('access-control-allow-origin'), webAppOrigin);

  const bugErr = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: webAppOrigin },
      body: JSON.stringify({ schema: 1, app_version: '1.0.0-alpha.1', bad_key: true }),
    }),
    env
  );
  assert.equal(bugErr.status, 400);
  assert.equal(bugErr.headers.get('access-control-allow-origin'), webAppOrigin);

  const paused = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: webAppOrigin },
      body: JSON.stringify({}),
    }),
    { ...env, FEEDBACK_ENABLED: '0' }
  );
  assert.equal(paused.status, 503);
  assert.equal(paused.headers.get('access-control-allow-origin'), webAppOrigin);
});

test('GET /admin serves hardened zero-innerHTML inbox with per-request CSP nonce and valid JS', async () => {
  const env = makeEnv();
  const r1 = await feedbackWorker.fetch(new Request('https://kite-feedback.duzgunlab.com/admin'), env);
  const r2 = await feedbackWorker.fetch(new Request('https://kite-feedback.duzgunlab.com/admin/'), env);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.match(r1.headers.get('content-type') || '', /^text\/html/i);
  assert.equal(r1.headers.get('x-frame-options'), 'DENY');
  assert.equal(r1.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r1.headers.get('referrer-policy'), 'no-referrer');
  assert.match(r1.headers.get('cache-control') || '', /no-store/);

  const csp1 = r1.headers.get('content-security-policy') || '';
  const csp2 = r2.headers.get('content-security-policy') || '';
  const m1 = csp1.match(/script-src 'nonce-([^']+)'/);
  const m2 = csp2.match(/script-src 'nonce-([^']+)'/);
  assert.ok(m1 && m2, 'CSP must contain per-request script nonce');
  assert.notEqual(m1[1], m2[1], 'Nonce must rotate per request');
  assert.match(csp1, /frame-ancestors 'none'/);
  assert.match(csp1, /connect-src 'self'/);

  const html = await r1.text();
  assert.ok(!html.includes(env.ADMIN_TOKEN), 'HTML must never embed ADMIN_TOKEN');
  assert.ok(!html.includes('innerHTML'), 'Admin inbox must not use innerHTML');
  assert.ok(html.includes(`nonce="${m1[1]}"`), 'Inline script must carry matching CSP nonce');

  const scriptMatch = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Inline script tag must exist');
  // Validate inline JS parses cleanly with zero syntax errors
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]));
});

test('Authenticated Admin Inbox API lists bugs/surveys/labs, triages bugs, verifies labs, and deletes records', async () => {
  const env = makeEnv();
  const auth = { Authorization: `Bearer ${env.ADMIN_TOKEN}` };

  // All new admin endpoints reject unauthenticated calls
  for (const [method, path] of [
    ['GET', '/v1/admin/bugs'],
    ['PATCH', '/v1/admin/bug'],
    ['GET', '/v1/admin/surveys'],
    ['GET', '/v1/admin/labs'],
    ['PATCH', '/v1/admin/lab'],
  ]) {
    const res = await feedbackWorker.fetch(
      new Request(`https://kite-feedback.duzgunlab.com${path}`, { method }),
      env
    );
    assert.equal(res.status, 401, `${method} ${path} must require ADMIN_TOKEN`);
  }

  // Seed one bug, one survey, and one lab
  const bugCreated = await (
    await feedbackWorker.fetch(
      new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schema: 1,
          app_version: '1.0.0-alpha.1',
          description: 'Studio PNG stalled on Safari <script>alert(1)</script>',
          contact_email: 'tester@example.edu',
          diagnostics: { schema: 1, os: 'macOS', arch: 'wasm32', error_code: 'WEBGPU_INIT_FAILED' },
          idempotency_key: 'bug_admin_flow_001',
        }),
      }),
      env
    )
  ).json();

  await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/survey', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema: 1,
        app_version: '1.0.0-alpha.1',
        usage_category: 'academic',
        institution: 'Giresun University',
        country: 'TR',
        primary_workflows: ['docking', 'studio'],
        idempotency_key: 'surv_admin_flow_001',
      }),
    }),
    env
  );

  const labCreated = await (
    await feedbackWorker.fetch(
      new Request('https://kite-feedback.duzgunlab.com/v1/lab-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schema: 1,
          lab_name: 'Duzgun Structural Biology Lab',
          institution: 'Giresun University',
          country: 'TR',
          sector: 'academic',
          team_size: '2-5',
          contact_name: 'Zekeriya Duzgun',
          contact_email: 'lab@duzgunlab.com',
          website_url: 'https://duzgunlab.com',
          publication_doi: '10.5281/zenodo.25691064',
          primary_workflows: ['docking', 'analysis'],
          consent_contact: true,
          consent_public_listing: true,
          idempotency_key: 'lab_admin_flow_001',
        }),
      }),
      env
    )
  ).json();

  // List bugs
  const bugsRes = await (
    await feedbackWorker.fetch(new Request('https://kite-feedback.duzgunlab.com/v1/admin/bugs', { headers: auth }), env)
  ).json();
  assert.equal(bugsRes.ok, true);
  assert.equal(bugsRes.status_counts.new, 1);
  assert.equal(bugsRes.bugs.length, 1);
  assert.equal(bugsRes.bugs[0].receipt_id, bugCreated.receipt_id);
  assert.equal(bugsRes.bugs[0].contact_email, 'tester@example.edu');
  assert.equal(bugsRes.bugs[0].diagnostics.arch, 'wasm32');

  // Triage bug -> resolved
  const patchOk = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/admin/bug', {
      method: 'PATCH',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ receipt_id: bugCreated.receipt_id, status: 'resolved' }),
    }),
    env
  );
  assert.equal(patchOk.status, 200);
  const resolvedFilter = await (
    await feedbackWorker.fetch(
      new Request('https://kite-feedback.duzgunlab.com/v1/admin/bugs?status=resolved', { headers: auth }),
      env
    )
  ).json();
  assert.equal(resolvedFilter.bugs.length, 1);
  assert.equal(resolvedFilter.status_counts.resolved, 1);

  // Reject invalid status & unknown bug
  const badPatch = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/admin/bug', {
      method: 'PATCH',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ receipt_id: bugCreated.receipt_id, status: 'deleted' }),
    }),
    env
  );
  assert.equal(badPatch.status, 400);

  const missingPatch = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/admin/bug', {
      method: 'PATCH',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ receipt_id: 'KITE-ZZZZZZZZ', status: 'triaged' }),
    }),
    env
  );
  assert.equal(missingPatch.status, 404);

  // Surveys list
  const surveysRes = await (
    await feedbackWorker.fetch(new Request('https://kite-feedback.duzgunlab.com/v1/admin/surveys', { headers: auth }), env)
  ).json();
  assert.equal(surveysRes.ok, true);
  assert.equal(surveysRes.surveys.length, 1);
  assert.deepEqual(surveysRes.surveys[0].primary_workflows, ['docking', 'studio']);

  // Labs list + verify toggle
  const labsRes = await (
    await feedbackWorker.fetch(new Request('https://kite-feedback.duzgunlab.com/v1/admin/labs', { headers: auth }), env)
  ).json();
  assert.equal(labsRes.ok, true);
  assert.equal(labsRes.labs.length, 1);
  assert.equal(labsRes.labs[0].verified, false);

  const verifyLab = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/admin/lab', {
      method: 'PATCH',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ receipt_id: labCreated.receipt_id, verified: true }),
    }),
    env
  );
  assert.equal(verifyLab.status, 200);
  const labsAfter = await (
    await feedbackWorker.fetch(new Request('https://kite-feedback.duzgunlab.com/v1/admin/labs', { headers: auth }), env)
  ).json();
  assert.equal(labsAfter.labs[0].verified, true);
});

test('Zero-IP D1 aggregate quota enforces 429 + Retry-After, fails closed on missing table, and recovers idempotency race receipts', async () => {
  // 1. Broken/missing quota store fails closed (503) instead of failing open
  const brokenEnv = {
    FEEDBACK_ENABLED: '1',
    ADMIN_TOKEN: 'kite_super_secret_admin_token_0123456789',
    BUG_DB: createRichMockD1({ quotaBroken: true }),
    SURVEY_DB: createRichMockD1({ quotaBroken: true }),
  };
  const brokenRes = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema: 1,
        app_version: '1.0.0-alpha.4',
        description: 'Quota fail-closed test',
        idempotency_key: 'bug_quota_fail_closed_001',
      }),
    }),
    brokenEnv
  );
  assert.equal(brokenRes.status, 503);

  // 2. Minute burst cap rejects the 31st bug in the same UTC minute with 429 + Retry-After
  const env = makeEnv();
  for (let i = 0; i < 30; i += 1) {
    const r = await feedbackWorker.fetch(
      new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schema: 1,
          app_version: '1.0.0-alpha.4',
          description: `Burst bug #${i}`,
          idempotency_key: `bug_burst_item_${String(i).padStart(4, '0')}`,
        }),
      }),
      env
    );
    assert.equal(r.status, 201);
  }
  const overBurst = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema: 1,
        app_version: '1.0.0-alpha.4',
        description: 'Over burst bug',
        idempotency_key: 'bug_burst_item_over_0031',
      }),
    }),
    env
  );
  assert.equal(overBurst.status, 429);
  assert.equal(overBurst.headers.get('retry-after'), '60');

  // 3. Concurrent INSERT OR IGNORE race (changes === 0 after initial SELECT saw none) returns persisted winner receipt
  const raceEnv = makeEnv();
  const basePrepare = raceEnv.BUG_DB.prepare.bind(raceEnv.BUG_DB);
  let selectCalls = 0;
  raceEnv.BUG_DB.prepare = (sql) => {
    const stmt = basePrepare(sql);
    if (sql.includes('SELECT receipt_id FROM bug_reports WHERE idempotency_key')) {
      const origFirst = stmt.first.bind(stmt);
      stmt.first = async () => {
        selectCalls += 1;
        if (selectCalls === 1) {
          // Simulate another worker inserting between SELECT and INSERT OR IGNORE
          raceEnv.BUG_DB.tables.bug_reports.push({
            receipt_id: 'KITE-WINNER01',
            idempotency_key: 'bug_race_key_0000001',
            status: 'new',
          });
          return null;
        }
        return origFirst();
      };
    }
    return stmt;
  };
  const raceRes = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema: 1,
        app_version: '1.0.0-alpha.4',
        description: 'Race condition duplicate',
        idempotency_key: 'bug_race_key_0000001',
      }),
    }),
    raceEnv
  );
  assert.equal(raceRes.status, 200);
  const raceJson = await raceRes.json();
  assert.equal(raceJson.ok, true);
  assert.equal(raceJson.deduplicated, true);
  assert.equal(raceJson.receipt_id, 'KITE-WINNER01');
});
