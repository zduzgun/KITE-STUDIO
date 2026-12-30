// SPDX-License-Identifier: Apache-2.0
// Virtual SVG pointer, spotlight ring, draggable non-modal coach card, and pre-flight guard dialog.
// Strictly uses textContent / DOM builders (zero innerHTML on dynamic copy).

function prefersReducedMotion() {
  try {
    return Boolean(globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

function el(tag, opts = null, children = null) {
  const node = document.createElement(tag);
  if (opts) {
    if (opts.className) node.className = opts.className;
    if (opts.id) node.id = opts.id;
    if (opts.text !== undefined) node.textContent = String(opts.text);
    if (opts.type) node.type = opts.type;
    if (opts.title) node.title = opts.title;
    if (opts.disabled) node.disabled = true;
    if (opts.attrs) {
      for (const [k, v] of Object.entries(opts.attrs)) {
        node.setAttribute(k, String(v));
      }
    }
    if (opts.onClick) node.addEventListener('click', opts.onClick);
  }
  if (Array.isArray(children)) {
    for (const c of children) {
      if (c) node.appendChild(c);
    }
  }
  return node;
}

function createCursorSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 28 28');
  svg.setAttribute('width', '28');
  svg.setAttribute('height', '28');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M4.5 2.5 L23.5 14.2 L14.8 16.4 L11.1 24.8 Z');
  path.setAttribute('fill', '#0b63ce');
  path.setAttribute('stroke', '#ffffff');
  path.setAttribute('stroke-width', '2.2');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

export function createTutorialOverlay({
  mountRoot = globalThis.document?.body,
  onNext,
  onBack,
  onReplay,
  onToggleControl,
  onRequestExit,
  onConfirmExit,
  onResumeFromPause,
  onCancelCompute,
  onToggleLocale,
  onStartScenario,
  onChallengeAction,
  onRetryStep,
  onSkipStep,
} = {}) {
  const doc = globalThis.document;
  if (!doc || !mountRoot) {
    return {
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
    };
  }

  const layer = el('div', {
    className: 'kite-tour-layer',
    id: 'kite-tutorial-overlay',
    attrs: { 'data-testid': 'tutorial-overlay' },
  });

  const spotlight = el('div', { className: 'kite-tour-spotlight', attrs: { 'aria-hidden': 'true' } });
  const ripple = el('div', { className: 'kite-tour-cursor-ripple', attrs: { 'aria-hidden': 'true' } });
  const cursor = el('div', { className: 'kite-tour-cursor', attrs: { 'aria-hidden': 'true' } });
  cursor.appendChild(createCursorSvg());

  const kickerEl = el('span', { className: 'kite-tour-kicker' });
  const stepPillEl = el('span', { className: 'kite-tour-step-pill' });
  const langBtn = el('button', {
    className: 'kite-tour-lang-btn',
    type: 'button',
    text: 'TR',
    title: 'Switch tutorial language (EN / TR)',
    onClick: () => onToggleLocale?.(),
  });
  const closeBtn = el('button', {
    className: 'kite-tour-close-btn',
    type: 'button',
    text: '×',
    title: 'Pause or exit tutorial (Esc)',
    attrs: { 'aria-label': 'Pause or exit tutorial' },
    onClick: () => onRequestExit?.(),
  });
  const headEl = el('div', { className: 'kite-tour-card-head' }, [
    el('div', { className: 'kite-tour-card-meta' }, [kickerEl, stepPillEl]),
    el('div', { className: 'kite-tour-head-actions' }, [langBtn, closeBtn]),
  ]);

  const progressFill = el('div', { className: 'kite-tour-progress-fill' });
  const progressTrack = el('div', { className: 'kite-tour-progress-track' }, [progressFill]);

  const titleEl = el('h3', { className: 'kite-tour-title', id: 'kite-tour-step-title' });
  const bodyEl = el('p', { className: 'kite-tour-text' });

  const statusTextEl = el('span', { className: 'kite-tour-status-text' });
  const provBadgeEl = el('span', { className: 'kite-tour-prov live' });
  const statusRowEl = el('div', { className: 'kite-tour-status-row' }, [
    statusTextEl,
    el('span', { className: 'kite-tour-badges' }, [provBadgeEl]),
  ]);

  const scopeNoteEl = el('div', { className: 'kite-tour-scope-note' });
  scopeNoteEl.style.display = 'none';

  const bannerHost = el('div');
  const challengeHost = el('div');

  const btnBack = el('button', {
    className: 'kite-tour-btn sm',
    type: 'button',
    attrs: { 'data-testid': 'tutorial-btn-back' },
    onClick: () => onBack?.(),
  });
  const btnReplay = el('button', {
    className: 'kite-tour-btn sm',
    type: 'button',
    attrs: { 'data-testid': 'tutorial-btn-replay' },
    onClick: () => onReplay?.(),
  });
  const btnControl = el('button', {
    className: 'kite-tour-btn sm',
    type: 'button',
    attrs: { 'data-testid': 'tutorial-btn-control' },
    onClick: () => onToggleControl?.(),
  });
  const btnNext = el('button', {
    className: 'kite-tour-btn primary',
    type: 'button',
    attrs: { 'data-testid': 'tutorial-btn-next' },
    onClick: () => onNext?.(),
  });

  const footerEl = el('div', { className: 'kite-tour-footer' }, [
    el('div', { className: 'kite-tour-footer-left' }, [btnBack, btnReplay, btnControl]),
    el('div', { className: 'kite-tour-footer-right' }, [btnNext]),
  ]);

  const cardBody = el('div', { className: 'kite-tour-card-body' }, [
    titleEl,
    bodyEl,
    statusRowEl,
    scopeNoteEl,
    bannerHost,
    challengeHost,
    footerEl,
  ]);

  const card = el(
    'aside',
    {
      className: 'kite-tour-card',
      id: 'kite-tour-coach-card',
      attrs: {
        role: 'dialog',
        'aria-modal': 'false',
        'aria-labelledby': 'kite-tour-step-title',
        'aria-live': 'polite',
        'data-testid': 'tutorial-coach-card',
      },
    },
    [headEl, progressTrack, cardBody]
  );

  layer.appendChild(spotlight);
  layer.appendChild(ripple);
  layer.appendChild(cursor);
  layer.appendChild(card);

  // Draggable coach card via header pointer events
  let dragState = null;
  let userDragged = false;
  const onPointerMove = (ev) => {
    if (!dragState) return;
    userDragged = true;
    const vw = globalThis.window?.innerWidth || 1280;
    const vh = globalThis.window?.innerHeight || 800;
    const cw = card.offsetWidth || 380;
    const ch = card.offsetHeight || 240;
    const nextLeft = Math.max(8, Math.min(vw - cw - 8, dragState.origLeft + (ev.clientX - dragState.startX)));
    const nextTop = Math.max(8, Math.min(vh - ch - 8, dragState.origTop + (ev.clientY - dragState.startY)));
    card.style.left = `${nextLeft}px`;
    card.style.top = `${nextTop}px`;
    card.style.right = 'auto';
    card.style.bottom = 'auto';
  };
  const onPointerUp = () => {
    dragState = null;
  };
  headEl.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest?.('button')) return;
    const r = card.getBoundingClientRect();
    dragState = { startX: ev.clientX, startY: ev.clientY, origLeft: r.left, origTop: r.top };
  });

  let mounted = false;
  let lastCursorPos = { x: 240, y: 180 };

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function resetCardPosition() {
    dragState = null;
    userDragged = false;
    card.style.top = '';
    card.style.bottom = '';
    card.style.right = '';
    card.style.left = '';
  }

  function mount() {
    resetCardPosition();
    globalThis.window?.addEventListener?.('pointermove', onPointerMove);
    globalThis.window?.addEventListener?.('pointerup', onPointerUp);
    if (!mounted) {
      mountRoot.appendChild(layer);
      mounted = true;
    }
  }

  function unmount() {
    dragState = null;
    userDragged = false;
    globalThis.window?.removeEventListener?.('pointermove', onPointerMove);
    globalThis.window?.removeEventListener?.('pointerup', onPointerUp);
    if (mounted && layer.parentNode) {
      layer.parentNode.removeChild(layer);
    }
    mounted = false;
  }

  function moveToRect(rect, { showCursor = true, pulseRing = false } = {}) {
    if (!rect || rect.width <= 1 || rect.height <= 1) {
      spotlight.classList.remove('visible');
      if (!showCursor) cursor.classList.remove('visible');
      return;
    }
    const pad = 5;
    spotlight.style.top = `${Math.max(2, rect.top - pad)}px`;
    spotlight.style.left = `${Math.max(2, rect.left - pad)}px`;
    spotlight.style.width = `${rect.width + pad * 2}px`;
    spotlight.style.height = `${rect.height + pad * 2}px`;
    spotlight.classList.add('visible');
    if (pulseRing && !prefersReducedMotion()) {
      spotlight.classList.remove('pulse');
      void spotlight.offsetWidth;
      spotlight.classList.add('pulse');
    }

    if (showCursor && !prefersReducedMotion()) {
      const cx = Math.round(rect.left + Math.min(rect.width * 0.55, rect.width - 10));
      const cy = Math.round(rect.top + Math.min(rect.height * 0.55, rect.height - 8));
      lastCursorPos = { x: cx, y: cy };
      cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      cursor.classList.add('visible');
    } else {
      cursor.classList.remove('visible');
    }

    // Auto-dodge lower-right docks (e.g. Tab 4 MD analytics dock, KITE Script console) unless dragged
    if (!userDragged) {
      const vw = globalThis.window?.innerWidth || 1280;
      const vh = globalThis.window?.innerHeight || 800;
      const targetInLowerDock = rect.top > vh * 0.44 && rect.right > vw * 0.34;
      if (targetInLowerDock) {
        card.style.top = '76px';
        card.style.bottom = 'auto';
        card.style.right = '16px';
        card.style.left = 'auto';
      } else {
        card.style.top = '';
        card.style.bottom = '';
        card.style.right = '';
        card.style.left = '';
      }
    }
  }

  function pulseClick(rect) {
    if (prefersReducedMotion()) return;
    const x = rect ? Math.round(rect.left + rect.width * 0.55) : lastCursorPos.x;
    const y = rect ? Math.round(rect.top + rect.height * 0.55) : lastCursorPos.y;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    ripple.classList.remove('firing');
    void ripple.offsetWidth;
    ripple.classList.add('firing');
  }

  function hidePointer() {
    cursor.classList.remove('visible');
    spotlight.classList.remove('visible');
  }

  function render(vm) {
    const {
      locale,
      strings,
      scenarioTitle,
      stepIndex,
      totalSteps,
      title,
      body,
      statusText,
      statusTone,
      provenance,
      scopeNote,
      state,
      busy,
      canBack,
      isLastStep,
      pauseMode, // null | 'user' | 'confirm-exit' | 'target-missing'
      challengeText,
      nextScenarioId,
    } = vm;

    const ui = strings.ui;
    kickerEl.textContent = `${ui.brand} · ${scenarioTitle}`;
    stepPillEl.textContent = ui.stepOf
      .replace('{cur}', String(stepIndex + 1))
      .replace('{total}', String(totalSteps));
    langBtn.textContent = locale === 'tr' ? 'EN' : 'TR';
    const pct = totalSteps > 0 ? Math.round(((stepIndex + 1) / totalSteps) * 100) : 0;
    progressFill.style.width = `${pct}%`;

    titleEl.textContent = title || '';
    bodyEl.textContent = body || '';

    statusTextEl.textContent = statusText || '';
    statusRowEl.className = `kite-tour-status-row${statusTone ? ` ${statusTone}` : ''}`;

    const prov = String(provenance || 'LIVE').toUpperCase();
    provBadgeEl.className = `kite-tour-prov ${prov.toLowerCase()}`;
    provBadgeEl.textContent =
      prov === 'REFERENCE'
        ? ui.badgeReference
        : prov === 'ILLUSTRATIVE'
          ? ui.badgeIllustrative
          : ui.badgeLive;

    if (scopeNote) {
      scopeNoteEl.style.display = '';
      scopeNoteEl.textContent = scopeNote;
    } else {
      scopeNoteEl.style.display = 'none';
      scopeNoteEl.textContent = '';
    }

    clearChildren(bannerHost);
    if (pauseMode === 'user') {
      bannerHost.appendChild(
        el('div', { className: 'kite-tour-banner' }, [
          el('strong', { text: ui.pausedByUserTitle }),
          el('span', { text: ui.pausedByUserBody }),
          el('div', { className: 'kite-tour-banner-actions' }, [
            el('button', {
              className: 'kite-tour-btn sm primary',
              type: 'button',
              text: ui.resume,
              onClick: () => onResumeFromPause?.(),
            }),
            el('button', {
              className: 'kite-tour-btn sm danger',
              type: 'button',
              text: ui.confirmExit,
              onClick: () => onConfirmExit?.(),
            }),
          ]),
        ])
      );
    } else if (pauseMode === 'confirm-exit') {
      bannerHost.appendChild(
        el('div', { className: 'kite-tour-banner' }, [
          el('strong', { text: ui.pauseConfirmTitle }),
          el('span', { text: ui.pauseConfirmBody }),
          el('div', { className: 'kite-tour-banner-actions' }, [
            el('button', {
              className: 'kite-tour-btn sm primary',
              type: 'button',
              text: ui.resume,
              onClick: () => onResumeFromPause?.(),
            }),
            el('button', {
              className: 'kite-tour-btn sm danger',
              type: 'button',
              text: ui.confirmExit,
              onClick: () => onConfirmExit?.(),
            }),
          ]),
        ])
      );
    } else if (pauseMode === 'target-missing') {
      bannerHost.appendChild(
        el('div', { className: 'kite-tour-banner' }, [
          el('strong', { text: ui.targetMissingTitle }),
          el('span', { text: ui.targetMissingBody }),
          el('div', { className: 'kite-tour-banner-actions' }, [
            el('button', {
              className: 'kite-tour-btn sm primary',
              type: 'button',
              text: ui.retry,
              onClick: () => onRetryStep?.(),
            }),
            el('button', {
              className: 'kite-tour-btn sm',
              type: 'button',
              text: ui.skipStep,
              onClick: () => onSkipStep?.(),
            }),
          ]),
        ])
      );
    } else if (busy) {
      bannerHost.appendChild(
        el('div', { className: 'kite-tour-banner' }, [
          el('strong', { text: ui.running }),
          el('div', { className: 'kite-tour-banner-actions' }, [
            el('button', {
              className: 'kite-tour-btn sm danger',
              type: 'button',
              text: ui.cancelAction,
              onClick: () => onCancelCompute?.(),
            }),
          ]),
        ])
      );
    }

    clearChildren(challengeHost);
    if (challengeText && !busy && !pauseMode) {
      const chActions = [];
      if (typeof onChallengeAction === 'function' && vm.hasChallengeAction) {
        chActions.push(
          el('button', {
            className: 'kite-tour-btn sm',
            type: 'button',
            text: ui.watchCursor,
            onClick: () => onChallengeAction(),
          })
        );
      }
      if (nextScenarioId) {
        chActions.push(
          el('button', {
            className: 'kite-tour-btn sm primary',
            type: 'button',
            text: vm.nextScenarioLabel || ui.startNextTour,
            onClick: () => onStartScenario?.(nextScenarioId),
          })
        );
      }
      challengeHost.appendChild(
        el('div', { className: 'kite-tour-challenge' }, [
          el('strong', { text: `${ui.optionalChallengeTag}: ` }),
          el('span', { text: challengeText }),
          chActions.length ? el('div', { className: 'kite-tour-challenge-actions' }, chActions) : null,
        ])
      );
    }

    btnBack.textContent = ui.back;
    btnBack.disabled = !canBack || busy;
    btnReplay.textContent = ui.replay;
    btnReplay.disabled = busy;
    btnControl.textContent = state === 'EXPLORING' || state === 'PAUSED' ? ui.resume : ui.takeControl;
    btnControl.disabled = busy;
    btnNext.textContent = isLastStep ? ui.finish : ui.next;
    // Non-negotiable invariant: Next is NEVER blocked unless an active async job is executing.
    btnNext.disabled = Boolean(busy);
  }

  function showPreflight(disposition, strings) {
    return new Promise((resolve) => {
      const ui = strings.ui;
      const backdrop = el('div', {
        className: 'kite-tour-preflight-backdrop',
        attrs: { role: 'dialog', 'aria-modal': 'true', 'data-testid': 'tutorial-preflight-dialog' },
      });
      const finish = (choice) => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        resolve(choice);
      };
      if (disposition.busy) {
        backdrop.appendChild(
          el('div', { className: 'kite-tour-preflight-dialog' }, [
            el('h3', { text: ui.preflightBusyTitle }),
            el('p', { text: ui.preflightBusyBody }),
            el('div', { className: 'kite-tour-preflight-actions' }, [
              el('button', {
                className: 'kite-tour-btn primary',
                type: 'button',
                text: ui.preflightCancel,
                onClick: () => finish('cancel'),
              }),
            ]),
          ])
        );
      } else {
        const list = el(
          'ul',
          { className: 'kite-tour-preflight-list' },
          (disposition.reasons || []).map((r) => el('li', { text: r }))
        );
        backdrop.appendChild(
          el('div', { className: 'kite-tour-preflight-dialog' }, [
            el('h3', { text: ui.preflightTitle }),
            el('p', { text: ui.preflightBody }),
            el('p', { text: ui.preflightReasonsLabel }),
            list,
            el('div', { className: 'kite-tour-preflight-actions' }, [
              el('button', {
                className: 'kite-tour-btn',
                type: 'button',
                text: ui.preflightCancel,
                onClick: () => finish('cancel'),
              }),
              el('button', {
                className: 'kite-tour-btn',
                type: 'button',
                text: ui.preflightSaveFirst,
                onClick: () => finish('save'),
              }),
              el('button', {
                className: 'kite-tour-btn primary',
                type: 'button',
                text: ui.preflightDiscardStart,
                onClick: () => finish('discard'),
              }),
            ]),
          ])
        );
      }
      mountRoot.appendChild(backdrop);
    });
  }

  return {
    mount,
    unmount,
    moveToRect,
    pulseClick,
    hidePointer,
    render,
    showPreflight,
    getCardElement() {
      return card;
    },
  };
}
