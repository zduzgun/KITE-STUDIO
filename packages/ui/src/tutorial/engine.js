// SPDX-License-Identifier: Apache-2.0
// Guided Virtual-Cursor Tutorial state machine & execution engine.
//
// Invariants enforced:
// - Semantic commands drive real KITE Studio controllers; the animated cursor narrates visually.
// - Every scenario is 100% completable via Next -> alone (no blocking mandatory quizzes).
// - Every step owns an AbortController and monotonic tourEpoch to prevent stale async races.
// - Any isTrusted user click outside the coach card & 3D canvas pauses cleanly (never fights user).
// - Esc respects active modals/context menus first, then pauses with Resume / Exit confirmation.

import { EN_STRINGS } from './locales/en.js';
import { TR_STRINGS } from './locales/tr.js';
import { createTutorialOverlay } from './cursor.js';
import { observeTargetRect, waitForTourTarget } from './targets.js';
import { getScenarioById } from './scenarios/index.js';

const LOCALE_STORAGE_KEY = 'kite.tutorial.locale.v1';

function detectInitialLocale() {
  try {
    const saved = globalThis.localStorage?.getItem?.(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'tr') return saved;
  } catch {
    // Ignore restricted storage.
  }
  const navLang = String(globalThis.navigator?.language || 'en').toLowerCase();
  return navLang.startsWith('tr') ? 'tr' : 'en';
}

function getLocaleStrings(locale) {
  return locale === 'tr' ? TR_STRINGS : EN_STRINGS;
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted || ms <= 0) return resolve();
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

function hasOpenBlockingModal(mountRoot) {
  if (!mountRoot?.querySelectorAll) return false;
  const backdrops = mountRoot.querySelectorAll('.kite-modal-backdrop');
  for (const el of backdrops) {
    const disp = el.style?.display;
    if (!el.hidden && disp && disp !== 'none') return true;
  }
  return false;
}

export function createTutorialPlayer(host, options = {}) {
  let locale = options.locale || detectInitialLocale();
  let state = 'IDLE'; // IDLE | INITIALIZING | REVEALING | ANIMATING | EXECUTING | VERIFYING | WAITING_FOR_NEXT | PAUSED | EXPLORING | FINISHED
  let activeScenario = null;
  let stepIndex = 0;
  let tourEpoch = 0;
  let stepAbort = null;
  let stopObservingTarget = null;
  let pauseMode = null; // null | 'user' | 'confirm-exit' | 'target-missing'
  let lastStatusKey = 'step'; // 'step' | 'waitingTarget' | 'running' | 'pauseConfirmTitle' | 'targetMissingTitle' | 'raw'
  let lastStatusRaw = '';
  let lastStatusTone = '';
  let completedStepIds = new Set();
  const headless = Boolean(options.headless);
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;

  const overlay = headless
    ? {
        mount() {},
        unmount() {},
        moveToRect() {},
        pulseClick() {},
        hidePointer() {},
        render() {},
        showPreflight() {
          return Promise.resolve('discard');
        },
        getCardElement() {
          return null;
        },
      }
    : createTutorialOverlay({
        mountRoot: options.overlayRoot || globalThis.document?.body,
        onNext: () => void handleNext(),
        onBack: () => void handleBack(),
        onReplay: () => void runCurrentStep({ replayOnly: true }),
        onToggleControl: () => handleToggleControl(),
        onRequestExit: () => handleRequestExit(),
        onConfirmExit: () => void exitTutorial({ returnToWelcome: true }),
        onResumeFromPause: () => handleResumeFromPause(),
        onCancelCompute: () => void handleCancelCompute(),
        onToggleLocale: () => toggleLocale(),
        onStartScenario: (nextId) => void start(nextId, { fromTutorialChain: true }),
        onChallengeAction: () => void runChallengeAction(),
        onRetryStep: () => void runCurrentStep({ replayOnly: false }),
        onSkipStep: () => void advanceToStep(stepIndex + 1, { allowSkip: true }),
      });

  function emit(kind, payload = {}) {
    onEvent?.({ kind, state, scenarioId: activeScenario?.id || null, stepIndex, ...payload });
  }

  function currentStep() {
    return activeScenario?.steps?.[stepIndex] || null;
  }

  function getStepCopy(step) {
    const strings = getLocaleStrings(locale);
    const scCopy = strings[activeScenario?.localeKey] || { title: activeScenario?.id || '', steps: {} };
    const stCopy = scCopy.steps?.[step?.id] || {};
    return {
      strings,
      scenarioTitle: scCopy.title || activeScenario?.id || '',
      title: stCopy.title || step?.id || '',
      body: stCopy.body || '',
      status: stCopy.status || '',
      challenge: stCopy.challenge || '',
    };
  }

  function resolveStatusText(copy) {
    if (lastStatusKey === 'raw') return lastStatusRaw || copy.status || '';
    if (lastStatusKey === 'step') return copy.status || '';
    return copy.strings.ui[lastStatusKey] || copy.status || '';
  }

  function renderCard() {
    if (!activeScenario) return;
    const step = currentStep();
    if (!step) return;
    const copy = getStepCopy(step);
    const busy =
      state === 'INITIALIZING' ||
      state === 'REVEALING' ||
      state === 'ANIMATING' ||
      state === 'EXECUTING' ||
      state === 'VERIFYING';
    const scopeNote = step.showScopeOutOfScope ? copy.strings.ui.scopeOutOfScope : '';
    const nextScId =
      stepIndex >= activeScenario.steps.length - 1 ? activeScenario.nextScenarioId || null : null;
    let nextScenarioLabel = '';
    if (nextScId) {
      const nextSc = getScenarioById(nextScId);
      const nextTitle =
        (nextSc && copy.strings[nextSc.localeKey]?.title) || nextSc?.code || nextScId;
      nextScenarioLabel = String(copy.strings.ui.startNextTour || 'Start {code}: {title} →')
        .replace('{code}', nextSc?.code || '')
        .replace('{title}', nextTitle);
    }
    overlay.render({
      locale,
      strings: copy.strings,
      scenarioTitle: copy.scenarioTitle,
      stepIndex,
      totalSteps: activeScenario.steps.length,
      title: copy.title,
      body: copy.body,
      statusText: resolveStatusText(copy),
      statusTone: lastStatusTone || (busy ? 'busy' : 'ok'),
      provenance: step.provenance || activeScenario.provenance || 'LIVE',
      scopeNote,
      state,
      busy,
      canBack: stepIndex > 0,
      isLastStep: stepIndex >= activeScenario.steps.length - 1,
      pauseMode,
      challengeText: copy.challenge,
      hasChallengeAction: Boolean(step.challengeAction),
      nextScenarioId: nextScId,
      nextScenarioLabel,
    });
  }

  function stopTargetTracking() {
    if (typeof stopObservingTarget === 'function') {
      stopObservingTarget();
      stopObservingTarget = null;
    }
  }

  function abortStepWork() {
    stopTargetTracking();
    if (stepAbort) {
      stepAbort.abort();
      stepAbort = null;
    }
  }

  function isEpochCurrent(epoch) {
    return epoch === tourEpoch && activeScenario !== null;
  }

  function toggleLocale() {
    locale = locale === 'tr' ? 'en' : 'tr';
    try {
      globalThis.localStorage?.setItem?.(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage error.
    }
    renderCard();
  }

  // Global Esc & keyboard handler + user-input auto-pause listener
  function onKeyDown(ev) {
    if (!activeScenario || state === 'IDLE') return;
    const key = ev.key;
    const mountRoot = host.getMountRoot?.();
    if (key === 'Escape') {
      if (hasOpenBlockingModal(mountRoot)) return;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      if (pauseMode === 'confirm-exit') {
        handleResumeFromPause();
      } else {
        handleRequestExit();
      }
      return;
    }
    // Never hijack typing in inputs/textareas
    const tag = String(ev.target?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (key === 'ArrowRight' || key === ' ') {
      if (state === 'WAITING_FOR_NEXT' || state === 'FINISHED') {
        ev.preventDefault?.();
        void handleNext();
      }
    } else if (key === 'ArrowLeft') {
      if (stepIndex > 0 && state !== 'EXECUTING') {
        ev.preventDefault?.();
        void handleBack();
      }
    } else if (key === 'p' || key === 'P') {
      if (state !== 'EXECUTING') {
        ev.preventDefault?.();
        handleToggleControl();
      }
    }
  }

  function onUserPointerDown(ev) {
    if (!activeScenario || !ev.isTrusted) return;
    if (state !== 'REVEALING' && state !== 'ANIMATING') return;
    const cardEl = overlay.getCardElement?.();
    if (cardEl && cardEl.contains?.(ev.target)) return;
    // Allow free 3D Mol* / Studio canvas rotation without interrupting the tour!
    if (ev.target?.closest?.('#pane-molstar, #pane-studio, canvas')) return;
    abortStepWork();
    state = 'PAUSED';
    pauseMode = 'user';
    overlay.hidePointer();
    renderCard();
    emit('paused_by_user');
  }

  function attachGlobalListeners() {
    if (headless) return;
    globalThis.document?.addEventListener?.('keydown', onKeyDown, true);
    globalThis.document?.addEventListener?.('pointerdown', onUserPointerDown, true);
  }

  function detachGlobalListeners() {
    if (headless) return;
    globalThis.document?.removeEventListener?.('keydown', onKeyDown, true);
    globalThis.document?.removeEventListener?.('pointerdown', onUserPointerDown, true);
  }

  async function handleCancelCompute() {
    abortStepWork();
    try {
      await host.cancelActiveDocking?.();
    } catch {
      // Ignore cancel errors cleanly.
    }
    state = 'PAUSED';
    pauseMode = 'confirm-exit';
    lastStatusKey = 'pauseConfirmTitle';
    lastStatusTone = 'warn';
    overlay.hidePointer();
    renderCard();
    emit('compute_cancelled');
  }

  function handleRequestExit() {
    if (state === 'EXECUTING') {
      void handleCancelCompute();
      return;
    }
    abortStepWork();
    state = 'PAUSED';
    pauseMode = 'confirm-exit';
    overlay.hidePointer();
    renderCard();
  }

  function handleToggleControl() {
    if (state === 'EXPLORING' || state === 'PAUSED') {
      handleResumeFromPause();
      return;
    }
    abortStepWork();
    state = 'EXPLORING';
    pauseMode = 'user';
    overlay.hidePointer();
    renderCard();
  }

  function handleResumeFromPause() {
    pauseMode = null;
    if (!activeScenario) return;
    const step = currentStep();
    if (step && completedStepIds.has(step.id)) {
      state = stepIndex >= activeScenario.steps.length - 1 ? 'FINISHED' : 'WAITING_FOR_NEXT';
      void runCurrentStep({ replayOnly: true });
    } else {
      void runCurrentStep({ replayOnly: false });
    }
  }

  async function runChallengeAction() {
    const step = currentStep();
    if (!step?.challengeAction) return;
    const epoch = tourEpoch;
    try {
      await host.executeCommand?.(step.challengeAction, { scenario: activeScenario, step });
    } catch {
      // Ignore non-fatal challenge errors.
    }
    if (isEpochCurrent(epoch)) {
      renderCard();
    }
  }

  async function runCurrentStep({ replayOnly = false } = {}) {
    const step = currentStep();
    if (!step || !activeScenario) return false;
    const epoch = tourEpoch;
    abortStepWork();
    pauseMode = null;
    stepAbort = new AbortController();
    const { signal } = stepAbort;
    const copy = getStepCopy(step);

    // 1. Reveal required tab / analyze section before resolving target
    state = 'REVEALING';
    lastStatusKey = 'waitingTarget';
    lastStatusTone = 'busy';
    renderCard();

    try {
      if (step.tab) {
        await host.executeCommand?.({ type: 'switchTab', tab: step.tab }, { scenario: activeScenario, step, signal });
      }
      if (step.analyzeSection) {
        await host.executeCommand?.(
          { type: 'setAnalyzeSection', section: step.analyzeSection },
          { scenario: activeScenario, step, signal }
        );
      }
    } catch {
      // Continue target lookup cleanly.
    }
    if (!isEpochCurrent(epoch) || signal.aborted) return false;

    // 2. Locate target in live DOM (skipped in headless pure-command runs if no DOM)
    let resolvedEl = null;
    let rect = null;
    const mountRoot = host.getMountRoot?.();
    if (!headless && mountRoot && step.targetId) {
      const found = await waitForTourTarget(mountRoot, step.targetId, {
        reveal: step.reveal || [],
        timeoutMs: 3500,
        signal,
      });
      if (!isEpochCurrent(epoch) || signal.aborted) return false;
      resolvedEl = found.el;
      rect = found.rect;
      if (!resolvedEl || !rect) {
        state = 'PAUSED';
        pauseMode = 'target-missing';
        lastStatusKey = 'targetMissingTitle';
        lastStatusTone = 'warn';
        overlay.hidePointer();
        renderCard();
        emit('target_missing', { targetId: step.targetId });
        return false;
      }

      // 3. Animate SVG virtual cursor smoothly to target & pulse click
      state = 'ANIMATING';
      renderCard();
      overlay.moveToRect(rect, { showCursor: true, pulseRing: true });
      stopObservingTarget = observeTargetRect(resolvedEl, (nextRect) => {
        if (isEpochCurrent(epoch) && !pauseMode) {
          overlay.moveToRect(nextRect, { showCursor: state === 'ANIMATING', pulseRing: false });
        }
      });
      await sleepAbortable(380, signal);
      if (!isEpochCurrent(epoch) || signal.aborted) return false;
      overlay.pulseClick(rect);
      await sleepAbortable(180, signal);
      if (!isEpochCurrent(epoch) || signal.aborted) return false;
    }

    // 4. Execute authoritative semantic action (skip expensive recompute on replay!)
    const shouldExecute =
      step.action &&
      step.action.type !== 'noop' &&
      !(replayOnly && step.expensive && completedStepIds.has(step.id));

    if (shouldExecute) {
      state = 'EXECUTING';
      lastStatusKey = 'running';
      lastStatusTone = 'busy';
      renderCard();
      try {
        await host.executeCommand?.(step.action, { scenario: activeScenario, step, signal });
      } catch (err) {
        if (!isEpochCurrent(epoch) || signal.aborted) return false;
        const msg = err?.message || String(err);
        if (/cancel/i.test(msg)) {
          state = 'PAUSED';
          pauseMode = 'confirm-exit';
          lastStatusKey = 'pauseConfirmTitle';
          lastStatusTone = 'warn';
          renderCard();
          return false;
        }
        state = 'PAUSED';
        pauseMode = 'target-missing';
        lastStatusKey = 'raw';
        lastStatusRaw = msg;
        lastStatusTone = 'warn';
        renderCard();
        emit('step_error', { stepId: step.id, error: msg });
        return false;
      }
      if (!isEpochCurrent(epoch) || signal.aborted) return false;
    }

    // 5. Verify deterministic scientific/UI postcondition
    state = 'VERIFYING';
    if (step.expect && typeof host.evaluateCondition === 'function') {
      const ok = await host.evaluateCondition(step.expect, { scenario: activeScenario, step, signal });
      if (!isEpochCurrent(epoch) || signal.aborted) return false;
      if (!ok) {
        emit('expect_failed', { stepId: step.id, expect: step.expect });
        if (options.assertExpectations) {
          throw new Error(`Tutorial assertion failed on ${activeScenario.id}/${step.id}: ${JSON.stringify(step.expect)}`);
        }
        // Fail visibly in production: never mark an unverified step as completed; offer Retry or explicit Skip
        state = 'PAUSED';
        pauseMode = 'target-missing';
        lastStatusKey = 'raw';
        lastStatusRaw =
          locale === 'tr'
            ? 'Beklenen bilimsel/arayüz durumu doğrulanamadı — Tekrar Dene veya Atla seçin.'
            : 'Expected scientific/UI postcondition was not verified — choose Retry or Skip.';
        lastStatusTone = 'warn';
        overlay.hidePointer();
        renderCard();
        return false;
      }
    }

    completedStepIds.add(step.id);
    const isLast = stepIndex >= activeScenario.steps.length - 1;
    state = isLast ? 'FINISHED' : 'WAITING_FOR_NEXT';
    lastStatusKey = 'step';
    lastStatusTone = 'ok';
    // Re-measure target after action (or switch to postTargetId if action changed tabs)
    if (!headless && mountRoot) {
      if (step.postTargetId) {
        const post = await waitForTourTarget(mountRoot, step.postTargetId, {
          reveal: step.reveal || [],
          timeoutMs: 2000,
          signal,
        });
        if (!isEpochCurrent(epoch) || signal.aborted) return false;
        if (post.el && post.rect) {
          stopTargetTracking();
          resolvedEl = post.el;
          overlay.moveToRect(post.rect, { showCursor: false, pulseRing: false });
          stopObservingTarget = observeTargetRect(post.el, (nextRect) => {
            if (isEpochCurrent(epoch) && !pauseMode) {
              overlay.moveToRect(nextRect, { showCursor: false, pulseRing: false });
            }
          });
        }
      } else if (resolvedEl && typeof resolvedEl.getBoundingClientRect === 'function') {
        const nextRect = resolvedEl.getBoundingClientRect();
        if (nextRect.width > 1 && nextRect.height > 1) {
          overlay.moveToRect(nextRect, { showCursor: false, pulseRing: false });
        }
      }
    }
    renderCard();
    emit('step_completed', { stepId: step.id });
    return true;
  }

  let navTransitionLocked = false;

  async function advanceToStep(nextIdx) {
    if (!activeScenario || navTransitionLocked) return false;
    navTransitionLocked = true;
    try {
      if (nextIdx >= activeScenario.steps.length) {
        // Finish & Explore: keep loaded sample open for user experimentation, remove overlay cleanly!
        await exitTutorial({ returnToWelcome: false });
        return true;
      }
      stepIndex = Math.max(0, nextIdx);
      return await runCurrentStep({ replayOnly: false });
    } finally {
      navTransitionLocked = false;
    }
  }

  async function handleNext() {
    if (!activeScenario || navTransitionLocked) return;
    if (
      state === 'EXECUTING' ||
      state === 'INITIALIZING' ||
      state === 'REVEALING' ||
      state === 'ANIMATING' ||
      state === 'VERIFYING'
    ) {
      return;
    }
    await advanceToStep(stepIndex + 1);
  }

  async function handleBack() {
    if (!activeScenario || stepIndex <= 0 || navTransitionLocked) return;
    if (
      state === 'EXECUTING' ||
      state === 'INITIALIZING' ||
      state === 'REVEALING' ||
      state === 'ANIMATING' ||
      state === 'VERIFYING'
    ) {
      return;
    }
    navTransitionLocked = true;
    try {
      stepIndex -= 1;
      const prev = currentStep();
      if (prev?.checkpoint) {
        try {
          await host.executeCommand?.({ type: 'restoreCheckpoint', checkpoint: prev.checkpoint }, {
            scenario: activeScenario,
            step: prev,
          });
        } catch {
          // Best-effort checkpoint sync.
        }
      }
      await runCurrentStep({ replayOnly: true });
    } finally {
      navTransitionLocked = false;
    }
  }

  async function start(scenarioId, { skipPreflight = false, fromTutorialChain = false } = {}) {
    const scenario = getScenarioById(scenarioId);
    if (!scenario) {
      throw new Error(`Unknown tutorial scenario: ${scenarioId}`);
    }

    if (typeof host.getWorkspaceDisposition === 'function') {
      const disp = host.getWorkspaceDisposition();
      const canAutoSkip =
        skipPreflight ||
        Boolean(disp?.empty) ||
        (fromTutorialChain && Boolean(disp?.tutorialUnmodified) && !disp?.busy);
      if (!canAutoSkip) {
        if (disp?.busy) {
          await overlay.showPreflight(disp, getLocaleStrings(locale));
          return { started: false, reason: 'busy' };
        }
        if (disp?.hasUserData) {
          const choice = await overlay.showPreflight(disp, getLocaleStrings(locale));
          if (choice === 'cancel') {
            return { started: false, reason: 'cancelled' };
          }
          if (choice === 'save') {
            const saved = await host.saveCurrentProject?.();
            if (!saved) {
              return { started: false, reason: 'save_cancelled' };
            }
          }
        }
      } else if (disp?.busy) {
        await overlay.showPreflight(disp, getLocaleStrings(locale));
        return { started: false, reason: 'busy' };
      }
    }

    // Cancel any previous active tour cleanly
    abortStepWork();
    tourEpoch += 1;
    state = 'INITIALIZING';

    try {
      await host.cancelActiveDocking?.();
      const resetRes = await host.clearWorkspace?.({ silent: true });
      if (resetRes === false) {
        detachGlobalListeners();
        activeScenario = null;
        stepIndex = 0;
        pauseMode = null;
        state = 'IDLE';
        overlay.hidePointer();
        overlay.unmount();
        emit('reset_failed', { scenarioId: scenario.id });
        return { started: false, reason: 'reset_failed' };
      }
    } catch (err) {
      detachGlobalListeners();
      activeScenario = null;
      stepIndex = 0;
      pauseMode = null;
      state = 'IDLE';
      overlay.hidePointer();
      overlay.unmount();
      emit('reset_failed', { scenarioId: scenario.id, error: err?.message || String(err) });
      return { started: false, reason: 'reset_failed' };
    }

    activeScenario = scenario;
    stepIndex = 0;
    pauseMode = null;
    completedStepIds = new Set();

    overlay.mount();
    attachGlobalListeners();
    emit('tour_started', { scenarioId: scenario.id });
    const ok = await runCurrentStep({ replayOnly: false });
    return { started: true, scenarioId: scenario.id, firstStepOk: ok };
  }

  async function exitTutorial({ returnToWelcome = true } = {}) {
    tourEpoch += 1;
    abortStepWork();
    detachGlobalListeners();
    try {
      await host.cancelActiveDocking?.();
      await host.executeCommand?.({ type: 'closeModals' });
    } catch {
      // Ignore cancel cleanup errors.
    }
    const prevId = activeScenario?.id || null;
    activeScenario = null;
    stepIndex = 0;
    pauseMode = null;
    state = 'IDLE';
    overlay.hidePointer();
    overlay.unmount();
    if (returnToWelcome) {
      try {
        await host.clearWorkspace?.({ silent: true });
      } catch {
        // Ignore clear cleanup errors.
      }
    }
    emit('tour_exited', { scenarioId: prevId, returnToWelcome });
  }

  /**
   * Programmatic headless runner (`--assert`) for automated CI & regression testing.
   */
  async function runAllStepsHeadless(scenarioId) {
    const res = await start(scenarioId, { skipPreflight: true });
    if (!res.started) throw new Error(`Failed to start ${scenarioId}: ${res.reason}`);
    while (activeScenario && stepIndex < activeScenario.steps.length - 1) {
      const ok = await advanceToStep(stepIndex + 1);
      if (!ok) throw new Error(`Tutorial step ${stepIndex} failed in ${scenarioId}`);
    }
    await exitTutorial({ returnToWelcome: true });
    return { passed: true, scenarioId };
  }

  return {
    start,
    exitTutorial,
    handleNext,
    handleBack,
    runAllStepsHeadless,
    setLocale(nextLoc) {
      if (nextLoc === 'en' || nextLoc === 'tr') {
        locale = nextLoc;
        renderCard();
      }
    },
    getState() {
      return {
        state,
        locale,
        scenarioId: activeScenario?.id || null,
        stepIndex,
        totalSteps: activeScenario?.steps?.length || 0,
        pauseMode,
        completedStepIds: Array.from(completedStepIds),
        tourEpoch,
      };
    },
    dispose() {
      return exitTutorial({ returnToWelcome: false });
    },
  };
}
