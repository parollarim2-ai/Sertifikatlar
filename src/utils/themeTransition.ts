import { flushSync } from 'react-dom';
import { GraphicsTier } from '../types';

export type ThemeMode = 'light' | 'dark';

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
}

type DocumentWithVT = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

export interface ThemeClickCoords {
  clientX: number;
  clientY: number;
}

export interface TriggerThemeTransitionOptions {
  nextTheme: ThemeMode;
  currentTheme?: ThemeMode;
  graphicsTier?: GraphicsTier;
  event?: ThemeClickCoords | { clientX?: number; clientY?: number; currentTarget?: EventTarget | null };
  applyTheme: (next: ThemeMode) => void;
}

let lastPointerCoords: ThemeClickCoords | null = null;
let pointerTrackerAttached = false;

const ensurePointerTracker = () => {
  if (pointerTrackerAttached || typeof window === 'undefined') return;
  pointerTrackerAttached = true;
  window.addEventListener(
    'pointerdown',
    (ev) => {
      if (typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
        lastPointerCoords = { clientX: ev.clientX, clientY: ev.clientY };
      }
    },
    { passive: true, capture: true }
  );
};

if (typeof window !== 'undefined') {
  ensurePointerTracker();
}

export const resolveThemeClickOrigin = (
  event?: ThemeClickCoords | { clientX?: number; clientY?: number; currentTarget?: EventTarget | null }
): ThemeClickCoords => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  if (event) {
    if (
      typeof event.clientX === 'number' &&
      typeof event.clientY === 'number' &&
      (event.clientX > 0 || event.clientY > 0)
    ) {
      return { clientX: event.clientX, clientY: event.clientY };
    }
    if ('currentTarget' in event && event.currentTarget && event.currentTarget instanceof Element) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return {
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        };
      }
    }
  }

  if (lastPointerCoords) {
    return lastPointerCoords;
  }

  return { clientX: Math.round(vw * 0.5), clientY: 36 };
};

let activeTransition: ViewTransitionLike | null = null;
let cleanupTimer: number | null = null;
let fallbackTimer: number | null = null;

const STAGE_IDS = {
  wave: 'b1m-vt-wave-ring',
  burst: 'b1m-vt-origin-burst',
  beam: 'b1m-vt-prism-beam',
  fallback: 'b1m-vt-fallback-stage',
} as const;

const removeStageNodes = () => {
  Object.values(STAGE_IDS).forEach((id) => {
    const el = document.getElementById(id);
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  });
};

const buildWaveRingSvg = (dir: 'to-dark' | 'to-light', tier: GraphicsTier): string => {
  const isDark = dir === 'to-dark';
  const isLite = tier === 'lite';

  if (isDark) {
    const accentA = isLite ? '#10b981' : tier === 'high' ? '#22d3ee' : '#38bdf8';
    const accentB = isLite ? '#38bdf8' : '#818cf8';
    return `
      <svg viewBox="0 0 320 320" width="320" height="320" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%;overflow:visible;">
        <defs>
          <linearGradient id="b1m-wave-dark-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${accentA}" stop-opacity="0.95" />
            <stop offset="50%" stop-color="#e0f2fe" stop-opacity="0.98" />
            <stop offset="100%" stop-color="${accentB}" stop-opacity="0.95" />
          </linearGradient>
        </defs>
        ${
          isLite
            ? ''
            : `<circle cx="160" cy="160" r="151" stroke="${accentA}" stroke-width="10" stroke-opacity="0.22" />`
        }
        <circle cx="160" cy="160" r="151" stroke="url(#b1m-wave-dark-grad)" stroke-width="${isLite ? '2.6' : '3.2'}" />
        <circle cx="160" cy="160" r="139" stroke="${accentB}" stroke-width="1.35" stroke-opacity="0.68" stroke-dasharray="22 12 6 12" />
        <circle cx="160" cy="160" r="127" stroke="#f8fafc" stroke-width="0.9" stroke-opacity="0.4" stroke-dasharray="4 16" />
      </svg>
    `;
  }

  // Solar Prism Dawn (to-light)
  const gold = '#fbbf24';
  const coral = '#fb923c';
  const sky = '#38bdf8';
  return `
    <svg viewBox="0 0 320 320" width="320" height="320" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%;overflow:visible;">
      <defs>
        <linearGradient id="b1m-wave-light-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${gold}" stop-opacity="0.98" />
          <stop offset="45%" stop-color="#ffffff" stop-opacity="1" />
          <stop offset="100%" stop-color="${sky}" stop-opacity="0.95" />
        </linearGradient>
      </defs>
      ${
        isLite
          ? ''
          : `<circle cx="160" cy="160" r="151" stroke="${gold}" stroke-width="10" stroke-opacity="0.26" />`
      }
      <circle cx="160" cy="160" r="151" stroke="url(#b1m-wave-light-grad)" stroke-width="${isLite ? '2.6' : '3.4'}" />
      <circle cx="160" cy="160" r="138" stroke="${coral}" stroke-width="1.4" stroke-opacity="0.72" stroke-dasharray="18 10 8 10" />
      <circle cx="160" cy="160" r="126" stroke="${sky}" stroke-width="1" stroke-opacity="0.45" stroke-dasharray="5 14" />
    </svg>
  `;
};

const buildOriginBurstSvg = (dir: 'to-dark' | 'to-light', tier: GraphicsTier): string => {
  const isDark = dir === 'to-dark';
  const ticks = Array.from({ length: 16 }, (_, idx) => {
    const angle = (idx * 360) / 16;
    const isMajor = idx % 4 === 0;
    const r1 = isMajor ? 56 : 62;
    const r2 = isMajor ? 82 : 74;
    const rad = (angle * Math.PI) / 180;
    const x1 = (110 + Math.cos(rad) * r1).toFixed(2);
    const y1 = (110 + Math.sin(rad) * r1).toFixed(2);
    const x2 = (110 + Math.cos(rad) * r2).toFixed(2);
    const y2 = (110 + Math.sin(rad) * r2).toFixed(2);
    const stroke = isDark
      ? isMajor
        ? tier === 'lite'
          ? '#34d399'
          : '#38bdf8'
        : '#818cf8'
      : isMajor
      ? '#f59e0b'
      : '#38bdf8';
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${isMajor ? '2.2' : '1.3'}" stroke-linecap="round" stroke-opacity="${isMajor ? '0.95' : '0.65'}" />`;
  }).join('');

  if (isDark) {
    const coreColor = tier === 'lite' ? '#10b981' : '#38bdf8';
    return `
      <svg viewBox="0 0 220 220" width="220" height="220" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%;">
        <circle cx="110" cy="110" r="92" stroke="${coreColor}" stroke-width="1.5" stroke-opacity="0.55" stroke-dasharray="14 8" />
        <circle cx="110" cy="110" r="68" stroke="#818cf8" stroke-width="1.2" stroke-opacity="0.45" />
        ${ticks}
        <path d="M126 76C106.5 76 91 91.5 91 111C91 130.5 106.5 146 126 146C111.5 144.5 101 130 101 111C101 92 111.5 77.5 126 76Z" fill="#e0f2fe" />
        <path d="M110 86L113.5 106.5L134 110L113.5 113.5L110 134L106.5 113.5L86 110L106.5 106.5L110 86Z" fill="${coreColor}" fill-opacity="0.88" />
      </svg>
    `;
  }

  return `
    <svg viewBox="0 0 220 220" width="220" height="220" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%;">
      <circle cx="110" cy="110" r="92" stroke="#fbbf24" stroke-width="1.6" stroke-opacity="0.65" stroke-dasharray="16 8" />
      <circle cx="110" cy="110" r="68" stroke="#38bdf8" stroke-width="1.2" stroke-opacity="0.5" />
      ${ticks}
      <path d="M110 74L116 102L144 96L118 110L144 124L116 118L110 146L104 118L76 124L102 110L76 96L104 102L110 74Z" fill="#fbbf24" fill-opacity="0.95" />
      <circle cx="110" cy="110" r="14" fill="#ffffff" />
      <circle cx="110" cy="110" r="22" stroke="#fb923c" stroke-width="1.5" stroke-opacity="0.7" />
    </svg>
  `;
};

const getDurationForTier = (tier: GraphicsTier, dir: 'to-dark' | 'to-light'): number => {
  if (dir === 'to-dark') {
    switch (tier) {
      case 'lite':
        return 560;
      case 'medium':
        return 680;
      case 'high':
        return 760;
      case 'ultra':
        return 840;
    }
  }
  switch (tier) {
    case 'lite':
      return 540;
    case 'medium':
      return 650;
    case 'high':
      return 740;
    case 'ultra':
      return 820;
  }
};

const mountVisualStage = (
  dir: 'to-dark' | 'to-light',
  tier: GraphicsTier,
  useViewTransitionNames: boolean
) => {
  removeStageNodes();

  const wave = document.createElement('div');
  wave.id = STAGE_IDS.wave;
  wave.className = 'theme-fx-gpu b1m-vt-wave-node';
  if (useViewTransitionNames) {
    wave.style.viewTransitionName = 'theme-wave-ring';
  }
  wave.innerHTML = buildWaveRingSvg(dir, tier);
  document.body.appendChild(wave);

  const burst = document.createElement('div');
  burst.id = STAGE_IDS.burst;
  burst.className = 'theme-fx-gpu b1m-vt-burst-node';
  if (useViewTransitionNames) {
    burst.style.viewTransitionName = 'theme-origin-burst';
  }
  burst.innerHTML = buildOriginBurstSvg(dir, tier);
  document.body.appendChild(burst);

  if (tier !== 'lite') {
    const beam = document.createElement('div');
    beam.id = STAGE_IDS.beam;
    beam.className = `theme-fx-gpu b1m-vt-beam-node ${dir === 'to-dark' ? 'is-dark' : 'is-light'}`;
    if (useViewTransitionNames) {
      beam.style.viewTransitionName = 'theme-prism-beam';
    }
    document.body.appendChild(beam);
  }
};

export const triggerThemeTransition = ({
  nextTheme,
  currentTheme,
  graphicsTier,
  event,
  applyTheme,
}: TriggerThemeTransitionOptions) => {
  if (currentTheme && nextTheme === currentTheme) return;

  const root = document.documentElement;
  const activeTier: GraphicsTier =
    graphicsTier ||
    ((root.dataset.graphics as GraphicsTier | undefined) ?? 'medium');

  const { clientX, clientY } = resolveThemeClickOrigin(event);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxRadius = Math.hypot(Math.max(clientX, vw - clientX), Math.max(clientY, vh - clientY));
  const offsetX = clientX - vw / 2;
  const offsetY = clientY - vh / 2;
  const ringScale = Math.max(2, (maxRadius * 2) / 320);

  const dir: 'to-dark' | 'to-light' = nextTheme === 'dark' ? 'to-dark' : 'to-light';
  const durationMs = getDurationForTier(activeTier, dir);

  // Notify canvas engines (OceanPhysicsOverlay / UltraWorldOverlay) for synchronized ripple burst
  try {
    window.dispatchEvent(
      new CustomEvent('b1m-theme-burst', {
        detail: { x: clientX, y: clientY, nextTheme, dir },
      })
    );
  } catch {}

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const applyRootThemeSync = () => {
    if (nextTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('b1m_app_theme', nextTheme);
    } catch {}
    flushSync(() => {
      applyTheme(nextTheme);
    });
  };

  if (prefersReducedMotion) {
    applyRootThemeSync();
    return;
  }

  // Cancel any in-flight transition cleanly so rapid clicks never glitch
  if (cleanupTimer !== null) {
    window.clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  if (fallbackTimer !== null) {
    window.clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  if (activeTransition?.skipTransition) {
    try {
      activeTransition.skipTransition();
    } catch {}
    activeTransition = null;
  }

  root.style.setProperty('--vt-x', `${Math.round(clientX)}px`);
  root.style.setProperty('--vt-y', `${Math.round(clientY)}px`);
  root.style.setProperty('--vt-r', `${Math.ceil(maxRadius)}px`);
  root.style.setProperty('--vt-offset-x', `${offsetX.toFixed(1)}px`);
  root.style.setProperty('--vt-offset-y', `${offsetY.toFixed(1)}px`);
  root.style.setProperty('--vt-ring-scale', `${ringScale.toFixed(3)}`);
  root.style.setProperty('--vt-duration', `${durationMs}ms`);
  root.dataset.vtDir = dir;
  root.dataset.vtTier = activeTier;

  const docWithVT = document as DocumentWithVT;

  if (typeof docWithVT.startViewTransition === 'function') {
    root.classList.add('theme-animating');
    try {
      const vt = docWithVT.startViewTransition(() => {
        applyRootThemeSync();
        mountVisualStage(dir, activeTier, true);
      });
      activeTransition = vt;

      // Once snapshots are captured into GPU memory, remove live stage DOM nodes immediately
      // so zero residual frame flash can occur when ::view-transition unmounts.
      vt.ready
        .then(() => {
          removeStageNodes();
        })
        .catch(() => {
          removeStageNodes();
        });

      vt.finished
        .catch(() => {})
        .finally(() => {
          if (activeTransition === vt) {
            activeTransition = null;
          }
          removeStageNodes();
          root.classList.remove('theme-animating');
          delete root.dataset.vtDir;
          delete root.dataset.vtTier;
        });

      // Safety failsafe timer in case browser stalls finished promise
      cleanupTimer = window.setTimeout(() => {
        removeStageNodes();
        root.classList.remove('theme-animating');
        delete root.dataset.vtDir;
        delete root.dataset.vtTier;
      }, durationMs + 350);

      return;
    } catch {
      removeStageNodes();
      root.classList.remove('theme-animating');
    }
  }

  // Fallback GPU-composited wave curtain if View Transitions API is unavailable
  applyRootThemeSync();
  const stage = document.createElement('div');
  stage.id = STAGE_IDS.fallback;
  stage.className = `theme-fx-gpu b1m-vt-fallback-stage ${dir}`;
  stage.innerHTML = `
    <div class="theme-fx-gpu b1m-vt-fallback-wave">${buildWaveRingSvg(dir, activeTier)}</div>
    <div class="theme-fx-gpu b1m-vt-fallback-burst">${buildOriginBurstSvg(dir, tierSafe(activeTier))}</div>
  `;
  document.body.appendChild(stage);

  fallbackTimer = window.setTimeout(() => {
    removeStageNodes();
    delete root.dataset.vtDir;
    delete root.dataset.vtTier;
  }, durationMs + 80);
};

const tierSafe = (tier: GraphicsTier): GraphicsTier => tier;
