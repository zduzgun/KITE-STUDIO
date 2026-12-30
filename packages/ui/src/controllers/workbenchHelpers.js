// SPDX-License-Identifier: Apache-2.0
// Pure workbench helpers, constants, and toolbar accessibility utilities.
import {
  DEFAULT_WELCOME_SCENE_ID,
  WELCOME_SCENES,
  WELCOME_SCENE_STORAGE_KEY,
  getWelcomeSceneById,
} from '../welcomeScenes.js';

function readStoredWelcomeSceneId() {
  try {
    const val = typeof localStorage !== 'undefined' ? localStorage.getItem(WELCOME_SCENE_STORAGE_KEY) : null;
    return getWelcomeSceneById(val || DEFAULT_WELCOME_SCENE_ID).id;
  } catch {
    return DEFAULT_WELCOME_SCENE_ID;
  }
}

function writeStoredWelcomeSceneId(sceneId) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WELCOME_SCENE_STORAGE_KEY, String(sceneId || DEFAULT_WELCOME_SCENE_ID));
    }
  } catch {
    // Ignore storage restriction errors in headless tests or restricted webviews
  }
}

function formatBytesMiB(bytes) {
  if (!bytes) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function transportBadgeLabel(kind) {
  if (kind === 'tauri-ipc') return { text: 'Tauri IPC', cls: 'ok' };
  if (kind === 'ws-daemon') return { text: 'WS Daemon', cls: 'accent' };
  if (kind === 'wasm-local') return { text: 'Web App · Rust WASM', cls: 'ok' };
  if (kind === 'vite-static') return { text: 'Web Edition · Client-Side', cls: 'accent' };
  return { text: 'Vite Dev', cls: 'warn' };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerTextDownload(filename, mimeType, text) {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }
  const blob = new Blob([String(text ?? '')], { type: mimeType || 'text/plain;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body?.appendChild?.(a);
  a.click();
  a.remove?.();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function normalizeInteractionKind(kind) {
  const raw = String(kind || '').toLowerCase().replace(/[^a-z]/g, '');
  if (raw.includes('hydrogen') || raw === 'hbond') {
    return { key: 'HydrogenBond', label: 'H-Bond', cls: 'hbond' };
  }
  if (raw.includes('halogen')) {
    return { key: 'HalogenBond', label: 'Halogen', cls: 'halogen' };
  }
  if (raw.includes('hydrophobic')) {
    return { key: 'Hydrophobic', label: 'Hydroph.', cls: 'hydrophobic' };
  }
  if (raw.includes('salt')) {
    return { key: 'SaltBridge', label: 'Salt Br.', cls: 'salt' };
  }
  if (raw.includes('metal')) {
    return { key: 'MetalCoordination', label: 'Metal', cls: 'metal' };
  }
  if (raw.includes('pistack') || raw === 'pipi') {
    return { key: 'PiStacking', label: 'π-Stack', cls: 'pi' };
  }
  return { key: String(kind || 'Other'), label: String(kind || 'Other'), cls: 'hydrophobic' };
}

function formatSourceEngineBadge(sourceEngine) {
  const raw = String(sourceEngine || '').trim();
  const upper = raw.toUpperCase();
  if (upper === 'KITE3' || upper.startsWith('KITE3')) return 'K3';
  if (upper === 'QVINA2' || upper.startsWith('QVINA')) return 'QV';
  if (upper.startsWith('GNINA')) return 'GN';
  if (upper === 'KITE_GA' || upper === 'KITE-GA' || upper.includes('GA')) return 'GA';
  if (upper === 'VINARDO' || upper.startsWith('VINARDO')) return 'VR';
  if (upper === 'VINA' || upper.startsWith('VINA')) return 'VN';
  if (upper.includes('ENSEMBLE')) return 'ENS';
  if (upper === 'EXTERNAL-KITE' || upper.startsWith('EXTERNAL')) return 'EXT';
  return raw ? raw.slice(0, 3).toUpperCase() : '—';
}

const TARGET_SELECTED_LIBRARY_BATCH = '__selected_library_batch__';

function dockIdleRunLabel(pipeline) {
  switch (pipeline) {
    case 'dock_native':
      return 'Run KITE Native Search';
    case 'gnina_original':
      return 'Run GNINA v1.3.3 Original';
    case 'vina':
      return 'Run AutoDock Vina';
    case 'qvina2':
      return 'Run QuickVina 2';
    case 'qvina_w':
      return 'Run QuickVina-W';
    case 'smina':
      return 'Run smina';
    case 'gnina_standalone':
      return 'Run GNINA v1.3';
    case 'autodock_gpu':
      return 'Run AutoDock-GPU';
    default:
      return 'Run KITE Apex Docking';
  }
}

function dockBusyRunLabel(pipeline) {
  switch (pipeline) {
    case 'dock_native':
      return 'Running KITE Native...';
    case 'gnina_original':
      return 'Running GNINA v1.3.3...';
    case 'vina':
      return 'Running AutoDock Vina...';
    case 'qvina2':
      return 'Running QuickVina 2...';
    case 'qvina_w':
      return 'Running QuickVina-W...';
    case 'smina':
      return 'Running smina...';
    case 'gnina_standalone':
      return 'Running GNINA v1.3...';
    case 'autodock_gpu':
      return 'Running AutoDock-GPU...';
    default:
      return 'Running KITE Apex CLI...';
  }
}

function dockInitialStageLabel(pipeline) {
  switch (pipeline) {
    case 'dock_native':
      return 'Starting KITE Native Search...';
    case 'gnina_original':
      return 'Starting GNINA v1.3.3 Original...';
    case 'vina':
      return 'Starting AutoDock Vina...';
    case 'qvina2':
      return 'Starting QuickVina 2...';
    case 'qvina_w':
      return 'Starting QuickVina-W...';
    case 'smina':
      return 'Starting smina...';
    case 'gnina_standalone':
      return 'Starting GNINA v1.3...';
    case 'autodock_gpu':
      return 'Starting AutoDock-GPU...';
    default:
      return 'Starting KITE Apex CLI...';
  }
}

function parseResidueList(rawText) {
  return String(rawText ?? '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const WORKBENCH_MOUNT_CLEANUPS = new WeakMap();

/**
 * KS-99: Horizontally reveal a focused topbar control inside `.kite-toolbar-controls`
 * without scrolling the document, other panels, or moving focus.
 * Leaves `toolbar.scrollLeft` untouched when there is no horizontal overflow or when
 * the target control (plus its focus-ring margin) is already completely visible.
 */
export function ensureToolbarControlVisible(toolbar, target, options = {}) {
  if (!toolbar || !target || target === toolbar) {
    return { scrolled: false, reason: 'invalid_target', delta: 0, scrollLeft: Number(toolbar?.scrollLeft ?? 0) };
  }
  if (typeof toolbar.contains === 'function' && !toolbar.contains(target)) {
    return { scrolled: false, reason: 'outside_toolbar', delta: 0, scrollLeft: Number(toolbar.scrollLeft ?? 0) };
  }

  const currentScroll = Number(toolbar.scrollLeft ?? 0);
  const scrollWidth = Number(toolbar.scrollWidth ?? 0);
  const clientWidth = Number(toolbar.clientWidth ?? 0);
  const maxScrollLeft = Math.max(0, scrollWidth - clientWidth);
  if (!Number.isFinite(maxScrollLeft) || maxScrollLeft <= 0.5) {
    return { scrolled: false, reason: 'no_overflow', delta: 0, scrollLeft: currentScroll };
  }

  const toolbarRect = typeof toolbar.getBoundingClientRect === 'function' ? toolbar.getBoundingClientRect() : null;
  const targetRect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : null;
  if (
    !toolbarRect ||
    !targetRect ||
    !Number.isFinite(toolbarRect.left) ||
    !Number.isFinite(toolbarRect.right) ||
    !Number.isFinite(targetRect.left) ||
    !Number.isFinite(targetRect.right) ||
    toolbarRect.width <= 0 ||
    targetRect.width <= 0
  ) {
    return { scrolled: false, reason: 'no_layout', delta: 0, scrollLeft: currentScroll };
  }

  const ownerWin =
    options.win ||
    toolbar.ownerDocument?.defaultView ||
    (typeof window !== 'undefined' ? window : null);
  const winWidth = Number.isFinite(options.viewportWidth)
    ? options.viewportWidth
    : Number.isFinite(ownerWin?.innerWidth) && ownerWin.innerWidth > 0
      ? ownerWin.innerWidth
      : toolbarRect.right;

  const visLeft = Math.max(toolbarRect.left, 0);
  const visRight = Math.min(toolbarRect.right, winWidth);
  const visWidth = visRight - visLeft;
  if (!Number.isFinite(visWidth) || visWidth <= 0) {
    return { scrolled: false, reason: 'hidden_toolbar', delta: 0, scrollLeft: currentScroll };
  }

  const requestedPad = Number.isFinite(options.edgePadding) ? Math.max(0, options.edgePadding) : 3;
  const pad =
    targetRect.width + requestedPad * 2 <= visWidth
      ? requestedPad
      : Math.max(0, (visWidth - targetRect.width) / 2);
  const leftBound = visLeft + pad;
  const rightBound = visRight - pad;

  let delta = 0;
  if (targetRect.width >= visWidth) {
    if (Math.abs(targetRect.left - visLeft) > 0.5) {
      delta = targetRect.left - visLeft;
    }
  } else if (targetRect.left < leftBound - 0.5) {
    delta = targetRect.left - leftBound;
  } else if (targetRect.right > rightBound + 0.5) {
    delta = targetRect.right - rightBound;
  }

  if (delta === 0) {
    return { scrolled: false, reason: 'already_visible', delta: 0, scrollLeft: currentScroll };
  }

  const rawNext = currentScroll + delta;
  const nextScrollLeft = Math.max(
    0,
    Math.min(maxScrollLeft, delta > 0 ? Math.ceil(rawNext) : Math.floor(rawNext))
  );
  if (Math.abs(nextScrollLeft - currentScroll) <= 0.5) {
    return { scrolled: false, reason: 'at_scroll_bound', delta: 0, scrollLeft: currentScroll };
  }

  toolbar.scrollLeft = nextScrollLeft;
  return {
    scrolled: true,
    reason: delta > 0 ? 'revealed_right' : 'revealed_left',
    delta: nextScrollLeft - currentScroll,
    scrollLeft: nextScrollLeft,
  };
}

/**
 * KS-99: Bind focusin + resize visibility maintenance strictly to `.kite-toolbar-controls`
 * with deterministic cleanup on dispose, remount, or DOM detachment.
 */
export function bindToolbarFocusVisibility(toolbar, options = {}) {
  if (!toolbar || typeof toolbar.addEventListener !== 'function') {
    return () => {};
  }
  const doc = options.doc || toolbar.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = options.win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
  const ResizeObserverCtor =
    options.ResizeObserverCtor !== undefined
      ? options.ResizeObserverCtor
      : typeof ResizeObserver === 'function'
        ? ResizeObserver
        : null;
  const requestFrame =
    options.requestFrame !== undefined
      ? options.requestFrame
      : typeof win?.requestAnimationFrame === 'function'
        ? (cb) => win.requestAnimationFrame(cb)
        : null;
  const cancelFrame =
    options.cancelFrame !== undefined
      ? options.cancelFrame
      : typeof win?.cancelAnimationFrame === 'function'
        ? (id) => win.cancelAnimationFrame(id)
        : null;
  const edgePadding = Number.isFinite(options.edgePadding) ? options.edgePadding : 3;

  let disposed = false;
  let pendingRafId = null;
  let resizeObserver = null;

  const cancelPendingRaf = () => {
    if (pendingRafId !== null && typeof cancelFrame === 'function') {
      cancelFrame(pendingRafId);
    }
    pendingRafId = null;
  };

  const revealTarget = (explicitTarget = null) => {
    if (disposed) return null;
    if (toolbar.isConnected === false) {
      dispose();
      return null;
    }
    const candidate =
      explicitTarget && explicitTarget !== toolbar
        ? explicitTarget
        : doc?.activeElement && doc.activeElement !== toolbar
          ? doc.activeElement
          : null;
    if (!candidate) return null;
    if (typeof toolbar.contains === 'function' && !toolbar.contains(candidate)) return null;
    return ensureToolbarControlVisible(toolbar, candidate, { win, edgePadding });
  };

  const onFocusIn = (evt) => {
    if (disposed) return;
    const target = evt?.target;
    if (!target || target === toolbar) return;
    if (typeof toolbar.contains === 'function' && !toolbar.contains(target)) return;
    revealTarget(target);
    if (typeof requestFrame === 'function') {
      cancelPendingRaf();
      pendingRafId = requestFrame(() => {
        pendingRafId = null;
        if (disposed || toolbar.isConnected === false) return;
        if (doc?.activeElement === target) {
          revealTarget(target);
        }
      });
    }
  };

  const onResize = () => {
    if (disposed) return;
    if (toolbar.isConnected === false) {
      dispose();
      return;
    }
    revealTarget(null);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelPendingRaf();
    toolbar.removeEventListener?.('focusin', onFocusIn);
    win?.removeEventListener?.('resize', onResize);
    if (resizeObserver) {
      try {
        resizeObserver.disconnect?.();
      } catch {
        // Ignore observer disconnect failures in teardown
      }
      resizeObserver = null;
    }
  };

  toolbar.addEventListener('focusin', onFocusIn);
  win?.addEventListener?.('resize', onResize);
  if (typeof ResizeObserverCtor === 'function') {
    try {
      resizeObserver = new ResizeObserverCtor(() => onResize());
      resizeObserver.observe(toolbar);
    } catch {
      resizeObserver = null;
    }
  }

  return dispose;
}

const COMPONENT_COLOR_MODE_LABELS = Object.freeze({
  cpk: 'CPK Elements',
  chain: 'Chain Palette',
  uniform: 'Uniform Color',
  sasa: 'SASA Exposure',
  electrostatic: 'Electrostatic (ESP)',
  lipophilicity: 'Hydrophobic / Hydrophilic (MLP)',
  plddt: 'AlphaFold pLDDT / B',
});

export { readStoredWelcomeSceneId, writeStoredWelcomeSceneId, formatBytesMiB, transportBadgeLabel, escapeHtml, triggerTextDownload, normalizeInteractionKind, formatSourceEngineBadge, TARGET_SELECTED_LIBRARY_BATCH, dockIdleRunLabel, dockBusyRunLabel, dockInitialStageLabel, parseResidueList, WORKBENCH_MOUNT_CLEANUPS, COMPONENT_COLOR_MODE_LABELS };
