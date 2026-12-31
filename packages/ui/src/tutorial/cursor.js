// SPDX-License-Identifier: Apache-2.0
// Virtual SVG pointer, spotlight ring, draggable non-modal 3-slot coach card,
// measured rect-intersection placement, collapsible step rail, and pre-flight guard dialog.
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

function intersectionArea(a, b) {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

function formatRemainingTime(sec, locale) {
  const s = Math.max(5, Math.round(Number(sec || 0)));
  if (s >= 60) {
    const mins = Math.max(1, Math.round(s / 60));
    return locale === 'tr' ? `~${mins} dk` : `~${mins} min`;
  }
  return locale === 'tr' ? `~${s} sn` : `~${s}s`;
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
  onCyclePacing,
  onJumpToStep,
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

  // Dedicated polite status live region (avoids aria-live chatter from the entire dialog container)
  const srLiveEl = el('div', {
    className: 'kite-tour-sr-live',
    attrs: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
  });

  const kickerEl = el('span', { className: 'kite-tour-kicker' });
  const stepPillEl = el('span', { className: 'kite-tour-step-pill' });
  const paceBtn = el('button', {
    className: 'kite-tour-pace-btn',
    type: 'button',
    text: '1×',
    attrs: { 'data-testid': 'tutorial-btn-pace' },
    onClick: () => onCyclePacing?.(),
  });
  const langBtn = el('button', {
    className: 'kite-tour-lang-btn',
    type: 'button',
    text: 'TR',
    attrs: { 'data-testid': 'tutorial-btn-lang' },
    onClick: () => onToggleLocale?.(),
  });
  const closeBtn = el('button', {
    className: 'kite-tour-close-btn',
    type: 'button',
    text: '×',
    attrs: { 'data-testid': 'tutorial-btn-close' },
    onClick: () => onRequestExit?.(),
  });
  const headEl = el('div', { className: 'kite-tour-card-head' }, [
    el('div', { className: 'kite-tour-card-meta' }, [kickerEl, stepPillEl]),
    el('div', { className: 'kite-tour-head-actions' }, [paceBtn, langBtn, closeBtn]),
  ]);

  const progressFill = el('div', { className: 'kite-tour-progress-fill' });
  const progressTrack = el('div', { className: 'kite-tour-progress-track' }, [progressFill]);

  const titleEl = el('h3', { className: 'kite-tour-title', id: 'kite-tour-step-title' });

  // 3-slot scannable copy host (Do / See / collapsible Why it matters)
  const doTagEl = el('span', { className: 'kite-tour-slot-tag' });
  const doTextEl = el('span', { className: 'kite-tour-slot-text' });
  const doRowEl = el('div', { className: 'kite-tour-do-row' }, [doTagEl, doTextEl]);
  const seeTextEl = el('p', { className: 'kite-tour-text' });
  const whySummaryEl = el('summary', { className: 'kite-tour-why-summary' });
  const whyBodyEl = el('p', { className: 'kite-tour-why-body' });
  const whyDetailsEl = el('details', { className: 'kite-tour-why' }, [whySummaryEl, whyBodyEl]);
  const factsDlEl = el('dl', { className: 'kite-tour-facts', attrs: { 'data-testid': 'tutorial-facts' } });

  const statusTextEl = el('span', { className: 'kite-tour-status-text' });
  const provBadgeEl = el('span', { className: 'kite-tour-prov live' });
  const statusRowEl = el('div', { className: 'kite-tour-status-row' }, [
    statusTextEl,
    el('span', { className: 'kite-tour-badges' }, [provBadgeEl]),
  ]);

  const scopeNoteEl = el('div', { className: 'kite-tour-scope-note' });
  scopeNoteEl.style.display = 'none';

  const railSummaryEl = el('summary', { className: 'kite-tour-rail-summary' });
  const railListEl = el('ol', { className: 'kite-tour-rail-list' });
  const railDetailsEl = el('details', { className: 'kite-tour-rail' }, [railSummaryEl, railListEl]);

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
    doRowEl,
    seeTextEl,
    factsDlEl,
    whyDetailsEl,
    statusRowEl,
    scopeNoteEl,
    bannerHost,
    challengeHost,
    railDetailsEl,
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
        'data-testid': 'tutorial-coach-card',
      },
    },
    [headEl, progressTrack, cardBody]
  );

  layer.appendChild(srLiveEl);
  layer.appendChild(spotlight);
  layer.appendChild(ripple);
  layer.appendChild(cursor);
  layer.appendChild(card);

  // Draggable coach card via header pointer events
  let dragState = null;
  let userDragged = false;
  let lastTargetRect = null;
  let lastAnnouncedKey = '';
  let lastStepIndexRendered = -1;

  const onPointerMove = (ev) => {
    if (!dragState) return;
    userDragged = true;
    const vw = globalThis.window?.innerWidth || 1280;
    const vh = globalThis.window?.innerHeight || 800;
    const cw = card.offsetWidth || 410;
    const ch = card.offsetHeight || 280;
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
    lastTargetRect = null;
    card.style.top = '';
    card.style.bottom = '';
    card.style.right = '';
    card.style.left = '';
  }

  function placeCardAvoidingRect(rect) {
    if (userDragged || !rect || rect.width <= 1 || rect.height <= 1) return;
    const vw = globalThis.window?.innerWidth || 1280;
    const vh = globalThis.window?.innerHeight || 800;
    const cw = Math.min(card.offsetWidth || 410, vw - 24);
    const ch = Math.min(card.offsetHeight || 300, vh - 80);
    const edge = 16;
    const topSafe = 68;
    const pad = 12;
    const avoid = {
      left: Math.max(0, rect.left - pad),
      top: Math.max(0, rect.top - pad),
      right: Math.min(vw, rect.right + pad),
      bottom: Math.min(vh, rect.bottom + pad),
    };

    const candidates = [
      {
        name: 'br',
        left: Math.max(edge, vw - cw - edge),
        top: Math.max(topSafe, vh - ch - edge),
        apply: () => {
          card.style.top = '';
          card.style.bottom = `${edge}px`;
          card.style.right = `${edge}px`;
          card.style.left = 'auto';
        },
      },
      {
        name: 'tr',
        left: Math.max(edge, vw - cw - edge),
        top: topSafe,
        apply: () => {
          card.style.top = `${topSafe}px`;
          card.style.bottom = 'auto';
          card.style.right = `${edge}px`;
          card.style.left = 'auto';
        },
      },
      {
        name: 'bl',
        left: edge,
        top: Math.max(topSafe, vh - ch - edge),
        apply: () => {
          card.style.top = '';
          card.style.bottom = `${edge}px`;
          card.style.left = `${edge}px`;
          card.style.right = 'auto';
        },
      },
      {
        name: 'tl',
        left: edge,
        top: topSafe,
        apply: () => {
          card.style.top = `${topSafe}px`;
          card.style.bottom = 'auto';
          card.style.left = `${edge}px`;
          card.style.right = 'auto';
        },
      },
    ];

    let best = candidates[0];
    let bestOverlap = Infinity;
    for (const c of candidates) {
      const box = { left: c.left, top: c.top, right: c.left + cw, bottom: c.top + ch };
      const overlap = intersectionArea(box, avoid);
      if (overlap === 0) {
        best = c;
        bestOverlap = 0;
        break;
      }
      if (overlap < bestOverlap) {
        bestOverlap = overlap;
        best = c;
      }
    }
    best.apply();
  }

  function mount() {
    resetCardPosition();
    lastAnnouncedKey = '';
    lastStepIndexRendered = -1;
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
    lastTargetRect = null;
    globalThis.window?.removeEventListener?.('pointermove', onPointerMove);
    globalThis.window?.removeEventListener?.('pointerup', onPointerUp);
    if (mounted && layer.parentNode) {
      layer.parentNode.removeChild(layer);
    }
    mounted = false;
  }

  function moveToRect(rect, { showCursor = true, pulseRing = false } = {}) {
    if (!rect || rect.width <= 1 || rect.height <= 1) {
      lastTargetRect = null;
      spotlight.classList.remove('visible');
      if (!showCursor) cursor.classList.remove('visible');
      return;
    }
    lastTargetRect = rect;
    const reduced = prefersReducedMotion();
    const pad = 5;
    spotlight.style.top = `${Math.max(2, rect.top - pad)}px`;
    spotlight.style.left = `${Math.max(2, rect.left - pad)}px`;
    spotlight.style.width = `${rect.width + pad * 2}px`;
    spotlight.style.height = `${rect.height + pad * 2}px`;
    spotlight.classList.add('visible');
    if (pulseRing && !reduced) {
      spotlight.classList.remove('pulse');
      void spotlight.offsetWidth;
      spotlight.classList.add('pulse');
    }

    // Even under prefers-reduced-motion, keep a static non-animated pointer visible (CSS disables transitions).
    if (showCursor) {
      const cx = Math.round(rect.left + Math.min(rect.width * 0.55, rect.width - 10));
      const cy = Math.round(rect.top + Math.min(rect.height * 0.55, rect.height - 8));
      lastCursorPos = { x: cx, y: cy };
      cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      cursor.classList.add('visible');
    } else {
      cursor.classList.remove('visible');
    }

    placeCardAvoidingRect(rect);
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
      pacing = 'normal',
      strings,
      scenarioTitle,
      stepIndex,
      totalSteps,
      title,
      doText,
      seeText,
      whyText,
      body,
      facts = [],
      stepSummaries = [],
      remainingEstSec = 0,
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

    const ui = strings.ui || {};
    kickerEl.textContent = `${ui.brand || 'Guided Tutorial'} · ${scenarioTitle}`;
    stepPillEl.textContent = String(ui.stepOf || 'Step {cur} / {total}')
      .replace('{cur}', String(stepIndex + 1))
      .replace('{total}', String(totalSteps));

    const paceText = pacing === 'instant' ? '⚡' : pacing === 'fast' ? '2×' : '1×';
    const paceTitle =
      pacing === 'instant'
        ? ui.paceInstant || 'Cursor speed: Instant (click to change)'
        : pacing === 'fast'
          ? ui.paceFast || 'Cursor speed: Fast 2× (click to change)'
          : ui.paceNormal || 'Cursor speed: Normal 1× (click to change)';
    paceBtn.textContent = paceText;
    paceBtn.title = paceTitle;
    paceBtn.setAttribute('aria-label', paceTitle);

    langBtn.textContent = locale === 'tr' ? 'EN' : 'TR';
    const langTip = ui.langToggleTitle || 'Switch tutorial language (EN / TR)';
    langBtn.title = langTip;
    langBtn.setAttribute('aria-label', langTip);

    const closeTip = ui.closeTitle || 'Pause or exit tutorial (Esc)';
    closeBtn.title = closeTip;
    closeBtn.setAttribute('aria-label', closeTip);

    const pct = totalSteps > 0 ? Math.round(((stepIndex + 1) / totalSteps) * 100) : 0;
    progressFill.style.width = `${pct}%`;

    titleEl.textContent = title || '';

    // Reset collapsible "Why it matters" when moving to a new step so card stays scannable
    if (stepIndex !== lastStepIndexRendered) {
      whyDetailsEl.open = false;
      lastStepIndexRendered = stepIndex;
    }

    if (doText) {
      doRowEl.style.display = '';
      doTagEl.textContent = ui.slotDo || 'DO';
      doTextEl.textContent = doText;
    } else {
      doRowEl.style.display = 'none';
      doTextEl.textContent = '';
    }

    seeTextEl.textContent = seeText || body || '';

    if (whyText) {
      whyDetailsEl.style.display = '';
      whySummaryEl.textContent = ui.slotWhy || 'Why it matters';
      whyBodyEl.textContent = whyText;
    } else {
      whyDetailsEl.style.display = 'none';
      whyBodyEl.textContent = '';
    }

    // Live computed facts strip (<dl>)
    clearChildren(factsDlEl);
    if (Array.isArray(facts) && facts.length > 0) {
      factsDlEl.style.display = '';
      for (const f of facts) {
        const pair = el('div', { className: 'kite-tour-fact-item' }, [
          el('dt', { text: f.label }),
          el('dd', { text: f.value }),
        ]);
        factsDlEl.appendChild(pair);
      }
    } else {
      factsDlEl.style.display = 'none';
    }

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
    } else if (pauseMode === 'target-missing' || pauseMode === 'step-error') {
      const isStepErr = pauseMode === 'step-error';
      bannerHost.appendChild(
        el('div', { className: 'kite-tour-banner' }, [
          el('strong', {
            text: isStepErr ? ui.stepErrorTitle || 'Step could not complete' : ui.targetMissingTitle,
          }),
          el('span', {
            text: isStepErr ? statusText || ui.targetMissingBody : ui.targetMissingBody,
          }),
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

    // Collapsible step rail with completion checkmarks & ~Xs estimate
    if (Array.isArray(stepSummaries) && stepSummaries.length > 0) {
      railDetailsEl.style.display = '';
      const remLabel = formatRemainingTime(remainingEstSec, locale);
      railSummaryEl.textContent = `${ui.stepRailLabel || 'Steps'} · ${remLabel}`;
      clearChildren(railListEl);
      for (const s of stepSummaries) {
        const mark = s.completed ? '✓' : s.current ? '●' : String(s.idx + 1);
        const canJump = (s.completed || s.current) && !busy;
        const itemBtn = el(
          'button',
          {
            className: `kite-tour-rail-btn${s.current ? ' current' : ''}${s.completed ? ' done' : ''}`,
            type: 'button',
            disabled: !canJump,
            onClick: () => {
              if (canJump && !s.current) onJumpToStep?.(s.idx);
            },
          },
          [
            el('span', { className: 'kite-tour-rail-mark', text: mark }),
            el('span', { className: 'kite-tour-rail-title', text: s.title }),
            el('span', { className: 'kite-tour-rail-est', text: `~${s.estSec}s` }),
          ]
        );
        railListEl.appendChild(el('li', { className: 'kite-tour-rail-item' }, [itemBtn]));
      }
    } else {
      railDetailsEl.style.display = 'none';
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

    // Announce meaningful transitions once via dedicated status live region
    const announceKey = `${stepIndex}:${state}:${pauseMode || ''}:${title || ''}`;
    if (announceKey !== lastAnnouncedKey && (state === 'WAITING_FOR_NEXT' || state === 'FINISHED' || pauseMode)) {
      lastAnnouncedKey = announceKey;
      srLiveEl.textContent = `${stepPillEl.textContent}: ${title || ''}. ${statusText || ''}`.trim();
    }

    if (lastTargetRect && !userDragged) {
      placeCardAvoidingRect(lastTargetRect);
    }
  }

  function showPreflight(disposition, strings) {
    return new Promise((resolve) => {
      const ui = strings.ui || {};
      const backdrop = el('div', {
        className: 'kite-tour-preflight-backdrop',
        attrs: { role: 'dialog', 'aria-modal': 'true', 'data-testid': 'tutorial-preflight-dialog' },
      });
      let settled = false;
      const onEsc = (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          finish('cancel');
        }
      };
      const finish = (choice) => {
        if (settled) return;
        settled = true;
        doc.removeEventListener?.('keydown', onEsc, true);
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        resolve(choice);
      };
      doc.addEventListener?.('keydown', onEsc, true);
      if (disposition.busy) {
        const busyList =
          Array.isArray(disposition.blockingOperations) && disposition.blockingOperations.length
            ? el(
                'ul',
                { className: 'kite-tour-preflight-list' },
                disposition.blockingOperations.map((op) => el('li', { text: op }))
              )
            : null;
        backdrop.appendChild(
          el('div', { className: 'kite-tour-preflight-dialog' }, [
            el('h3', { text: ui.preflightBusyTitle }),
            el('p', { text: ui.preflightBusyBody }),
            busyList,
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
      } else if (disposition.browserDownloadStarted) {
        backdrop.appendChild(
          el('div', { className: 'kite-tour-preflight-dialog' }, [
            el('h3', { text: ui.preflightBrowserDownloadTitle || 'Confirm .kiteproj download finished' }),
            el('p', {
              text:
                ui.preflightBrowserDownloadBody ||
                'Your browser started downloading the .kiteproj archive, but web apps cannot verify whether you saved or cancelled the browser download. Confirm that the file finished saving before clearing the workspace.',
            }),
            el('div', { className: 'kite-tour-preflight-actions' }, [
              el('button', {
                className: 'kite-tour-btn',
                type: 'button',
                text: ui.preflightCancel,
                onClick: () => finish('cancel'),
              }),
              el('button', {
                className: 'kite-tour-btn primary',
                type: 'button',
                text: ui.preflightConfirmSavedStart || 'I Saved It — Clear & Start',
                onClick: () => finish('confirmed-saved'),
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
