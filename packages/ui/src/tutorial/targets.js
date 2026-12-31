// SPDX-License-Identifier: Apache-2.0
// Semantic target resolution, collapsed <details> disclosure, nested inspector scroll-settle,
// and ResizeObserver/scroll viewport geometry tracking for Guided Tutorials.

export function findTourTarget(root, targetId) {
  if (!root || !targetId) return null;
  const escaped = String(targetId).replace(/["\\]/g, '\\$&');
  return root.querySelector(`[data-tour-id="${escaped}"]`);
}

function isScrollableOverflow(val) {
  return val === 'auto' || val === 'scroll' || val === 'overlay';
}

/**
 * Opens any collapsed ancestor <details>, collapsed MD inspector cards (`data-md-card-collapsed="1"`),
 * hidden Storyboard subdock tabs, and explicit reveal selectors so hidden targets become measurable
 * before cursor animation.
 */
export function revealTargetAncestors(root, el, extraRevealSelectors = []) {
  for (const sel of extraRevealSelectors || []) {
    try {
      const node = root.querySelector(sel);
      if (node && node.tagName === 'DETAILS' && !node.open) {
        node.open = true;
      }
    } catch {
      // Ignore malformed optional selectors cleanly.
    }
  }
  let cur = el || null;
  while (cur && cur !== root) {
    if (cur.tagName === 'DETAILS' && !cur.open) {
      cur.open = true;
    }
    if (cur.dataset?.mdCardCollapsed === '1') {
      cur.dataset.mdCardCollapsed = '0';
      const toggleBtn = cur.querySelector?.('#btn-md-movie-toggle, [aria-expanded="false"]');
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', 'true');
        if (toggleBtn.id === 'btn-md-movie-toggle') {
          toggleBtn.textContent = 'Hide';
        }
      }
    }
    if (cur.id === 'md-storyboard-host' && cur.style?.display === 'none') {
      const sbTabBtn = root.querySelector?.('[data-md-chart="storyboard"]');
      if (sbTabBtn && typeof sbTabBtn.click === 'function') {
        sbTabBtn.click();
      } else {
        cur.style.display = '';
      }
    }
    cur = cur.parentElement;
  }
}

export function isElementMeasurable(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  if (el.hidden) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

/**
 * Scrolls nested scrollable containers (such as `.kite-inspector` or inner atom tables) so `el`
 * sits visibly inside the viewport, then waits for layout/scroll stabilization.
 */
export async function scrollTargetIntoViewSettled(el, { signal } = {}) {
  if (!el) return null;
  if (typeof el.scrollIntoView === 'function') {
    try {
      el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
    } catch {
      try {
        el.scrollIntoView();
      } catch {
        // Ignore in minimal mock DOMs.
      }
    }
  }

  // Also ensure any nested overflow container centers the element if needed
  let cur = el.parentElement;
  while (cur && cur !== globalThis.document?.body) {
    if (typeof globalThis.getComputedStyle === 'function') {
      const st = globalThis.getComputedStyle(cur);
      if (isScrollableOverflow(st.overflowY) && cur.scrollHeight > cur.clientHeight + 2) {
        const er = el.getBoundingClientRect();
        const cr = cur.getBoundingClientRect();
        if (er.top < cr.top + 16 || er.bottom > cr.bottom - 16) {
          const delta = er.top - cr.top - (cr.height - er.height) / 2;
          cur.scrollTop += delta;
        }
      }
    }
    cur = cur.parentElement;
  }

  // Wait 2 animation frames for layout reflow to settle
  await new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => {
        if (signal?.aborted) return resolve();
        globalThis.requestAnimationFrame(() => resolve());
      });
    } else {
      setTimeout(resolve, 10);
    }
  });

  return typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
}

/**
 * Waits until a semantic `data-tour-id` element exists and is measurable (or aborts / times out).
 */
export async function waitForTourTarget(
  root,
  targetId,
  { reveal = [], timeoutMs = 4000, signal } = {}
) {
  const deadline = Date.now() + timeoutMs;
  while (!signal?.aborted) {
    const el = findTourTarget(root, targetId);
    if (el) {
      revealTargetAncestors(root, el, reveal);
      if (isElementMeasurable(el)) {
        const rect = await scrollTargetIntoViewSettled(el, { signal });
        return { el, rect };
      }
    }
    if (Date.now() >= deadline) {
      return { el: findTourTarget(root, targetId), rect: null };
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  return { el: null, rect: null };
}

/**
 * Tracks a resolved DOM element across scroll, window resize, visualViewport resize, and element
 * resize events, invoking `onRect(rect)` with up-to-date viewport coordinates.
 */
export function observeTargetRect(el, onRect) {
  if (!el || typeof onRect !== 'function') return () => {};
  let rafId = 0;
  const emit = () => {
    if (rafId) return;
    const run = () => {
      rafId = 0;
      if (!isElementMeasurable(el)) return;
      onRect(el.getBoundingClientRect());
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      rafId = globalThis.requestAnimationFrame(run);
    } else {
      run();
    }
  };

  let ro = null;
  const inspectorContainer = el.closest?.('.kite-inspector, .kite-card, .kite-panel') || el.parentElement;
  if (typeof globalThis.ResizeObserver === 'function') {
    ro = new globalThis.ResizeObserver(emit);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    if (inspectorContainer && inspectorContainer !== el && inspectorContainer !== el.parentElement) {
      ro.observe(inspectorContainer);
    }
  }
  let mo = null;
  if (typeof globalThis.MutationObserver === 'function' && inspectorContainer) {
    mo = new globalThis.MutationObserver(emit);
    mo.observe(inspectorContainer, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'hidden', 'class', 'open', 'data-md-card-collapsed'],
    });
  }
  const win = globalThis.window;
  win?.addEventListener?.('resize', emit, { passive: true });
  win?.addEventListener?.('scroll', emit, { passive: true, capture: true });
  win?.visualViewport?.addEventListener?.('resize', emit, { passive: true });
  win?.visualViewport?.addEventListener?.('scroll', emit, { passive: true });

  return () => {
    if (rafId && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(rafId);
    }
    ro?.disconnect?.();
    mo?.disconnect?.();
    win?.removeEventListener?.('resize', emit);
    win?.removeEventListener?.('scroll', emit, { capture: true });
    win?.visualViewport?.removeEventListener?.('resize', emit);
    win?.visualViewport?.removeEventListener?.('scroll', emit);
  };
}
