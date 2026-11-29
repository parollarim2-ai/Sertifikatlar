import { flushSync } from 'react-dom';
import { GraphicsTier } from '../types';

export type ThemeMode = 'light' | 'dark';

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

  return { clientX: Math.round(vw * 0.5), clientY: 42 };
};

const CANVAS_ID = 'b1m-celestial-morph';
let activeRaf = 0;

interface MorphStar {
  x: number;
  y: number;
  r: number;
  twinklePhase: number;
  twinkleSpeed: number;
  hue: number;
  threshold: number;
}

interface MorphMeteor {
  startX: number;
  startY: number;
  vx: number;
  vy: number;
  delay: number;
  duration: number;
  len: number;
  hue: number;
}

interface MorphMote {
  angle: number;
  distFactor: number;
  speed: number;
  size: number;
  phase: number;
  hue: number;
}

const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

const removeMorphCanvas = () => {
  if (activeRaf) {
    cancelAnimationFrame(activeRaf);
    activeRaf = 0;
  }
  const existing = document.getElementById(CANVAS_ID);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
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
  const dir: 'to-dark' | 'to-light' = nextTheme === 'dark' ? 'to-dark' : 'to-light';

  // Notify canvas engines (OceanPhysicsOverlay / UltraWorldOverlay) for synchronized ripple burst
  try {
    window.dispatchEvent(
      new CustomEvent('b1m-theme-burst', {
        detail: { x: clientX, y: clientY, nextTheme, dir },
      })
    );
  } catch {}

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

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (prefersReducedMotion) {
    removeMorphCanvas();
    applyRootThemeSync();
    return;
  }

  // Clean up any in-flight morph canvas before starting a new celestial simulation
  removeMorphCanvas();

  const isLite = activeTier === 'lite';
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = isLite ? 1 : Math.min(window.devicePixelRatio || 1.5, 2);

  const canvas = document.createElement('canvas');
  canvas.id = CANVAS_ID;
  canvas.className = 'theme-fx-gpu';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = [
    'position:fixed',
    'inset:0',
    'width:100vw',
    'height:100vh',
    'pointer-events:none',
    'z-index:2147483000',
    'display:block',
  ].join(';');
  canvas.width = Math.max(1, Math.floor(vw * dpr));
  canvas.height = Math.max(1, Math.floor(vh * dpr));

  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) {
    applyRootThemeSync();
    return;
  }

  document.body.appendChild(canvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const durationMs =
    dir === 'to-dark'
      ? isLite
        ? 1050
        : activeTier === 'ultra'
        ? 1450
        : 1320
      : isLite
      ? 1000
      : activeTier === 'ultra'
      ? 1400
      : 1280;

  const maxRadius = Math.hypot(Math.max(clientX, vw - clientX), Math.max(clientY, vh - clientY)) * 1.12;
  const flipPoint = 0.44;
  let themeFlipped = false;

  // Deterministic seeded starfield, meteors & motes
  let seed = dir === 'to-dark' ? 42913 : 91837;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const starCount = isLite ? 48 : activeTier === 'medium' ? 110 : 165;
  const stars: MorphStar[] = Array.from({ length: starCount }, () => {
    const sx = rand() * vw;
    const sy = rand() * vh;
    const distNorm = Math.hypot(sx - clientX, sy - clientY) / maxRadius;
    return {
      x: sx,
      y: sy,
      r: isLite ? 0.9 + rand() * 1.3 : 0.8 + rand() * 2.1,
      twinklePhase: rand() * Math.PI * 2,
      twinkleSpeed: 4 + rand() * 8,
      hue: 192 + rand() * 68,
      threshold: clamp01(distNorm * 0.72),
    };
  });

  const meteorCount = isLite ? 3 : 8;
  const meteors: MorphMeteor[] = Array.from({ length: meteorCount }, (_, i) => ({
    startX: vw * (0.15 + rand() * 0.8),
    startY: vh * (0.04 + rand() * 0.36),
    vx: -(420 + rand() * 380),
    vy: 200 + rand() * 220,
    delay: 0.24 + (i / meteorCount) * 0.36,
    duration: 0.26 + rand() * 0.14,
    len: 75 + rand() * 90,
    hue: 190 + rand() * 55,
  }));

  const moteCount = isLite ? 28 : 76;
  const motes: MorphMote[] = Array.from({ length: moteCount }, () => ({
    angle: rand() * Math.PI * 2,
    distFactor: 0.08 + rand() * 0.95,
    speed: 0.6 + rand() * 0.9,
    size: 1.2 + rand() * 2.8,
    phase: rand() * Math.PI * 2,
    hue: dir === 'to-dark' ? 195 + rand() * 65 : 34 + rand() * 165,
  }));

  // Celestial orb anchor: sits near click origin or glides gracefully toward upper sky arc
  const skyTargetX = clamp01(clientX / vw) * vw * 0.72 + vw * 0.14;
  const skyTargetY = Math.min(Math.max(clientY, vh * 0.14), vh * 0.42);
  const startTime = performance.now();

  const drawDiffractionFlare = (
    cx: number,
    cy: number,
    radius: number,
    alpha: number,
    rot: number,
    primaryRgb: string,
    secondaryRgb: string
  ) => {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    // Anamorphic horizontal & vertical star-spikes
    const spikeLen = radius * 3.8;
    const hGrad = ctx.createLinearGradient(-spikeLen, 0, spikeLen, 0);
    hGrad.addColorStop(0, `rgba(${secondaryRgb}, 0)`);
    hGrad.addColorStop(0.35, `rgba(${secondaryRgb}, ${(alpha * 0.45).toFixed(3)})`);
    hGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`);
    hGrad.addColorStop(0.65, `rgba(${secondaryRgb}, ${(alpha * 0.45).toFixed(3)})`);
    hGrad.addColorStop(1, `rgba(${secondaryRgb}, 0)`);
    ctx.fillStyle = hGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, spikeLen, Math.max(1.5, radius * 0.09), 0, 0, Math.PI * 2);
    ctx.fill();

    const vGrad = ctx.createLinearGradient(0, -spikeLen * 0.75, 0, spikeLen * 0.75);
    vGrad.addColorStop(0, `rgba(${primaryRgb}, 0)`);
    vGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(alpha * 0.85).toFixed(3)})`);
    vGrad.addColorStop(1, `rgba(${primaryRgb}, 0)`);
    ctx.fillStyle = vGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(1.5, radius * 0.07), spikeLen * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();

    // Diagonal secondary cross-flare
    if (!isLite) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = `rgba(${primaryRgb}, ${(alpha * 0.25).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, spikeLen * 0.52, Math.max(1.1, radius * 0.045), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(1.1, radius * 0.045), spikeLen * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const renderToDark = (p: number) => {
    // 1. Expanding Atmospheric Twilight-to-Midnight Terminator Sphere
    // Phase A (0 -> 0.46): wavefront sweeps across entire screen, darkening sky behind Rayleigh sunset arc
    // Phase B (0.46 -> 1.0): dark night veil dissolves cleanly to reveal dark mode UI underneath
    const sweepP = easeOutQuart(clamp01(p / 0.52));
    const revealFade = p < 0.45 ? 1 : 1 - easeInOutCubic(clamp01((p - 0.45) / 0.55));
    const waveR = Math.max(12, sweepP * maxRadius);

    // Outer twilight atmospheric halo & warm dusk -> indigo -> obsidian sky gradient
    const veilAlpha = (p < 0.46 ? Math.min(1, 0.72 + sweepP * 0.28) : revealFade) * 0.96;
    if (veilAlpha > 0.005) {
      const grad = ctx.createRadialGradient(
        clientX,
        clientY,
        Math.max(0, waveR * 0.12),
        clientX,
        clientY,
        waveR
      );
      grad.addColorStop(0, `rgba(2, 6, 23, ${(veilAlpha * 0.94).toFixed(3)})`);
      grad.addColorStop(0.58, `rgba(15, 23, 58, ${(veilAlpha * 0.90).toFixed(3)})`);
      grad.addColorStop(0.79, `rgba(67, 56, 202, ${(veilAlpha * 0.68).toFixed(3)})`);
      grad.addColorStop(0.90, `rgba(225, 29, 72, ${(veilAlpha * 0.46).toFixed(3)})`);
      grad.addColorStop(0.96, `rgba(251, 191, 36, ${(veilAlpha * 0.36).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(251, 191, 36, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(clientX, clientY, waveR, 0, Math.PI * 2);
      ctx.fill();

      // If sweep has already reached screen edges before flip completes, ensure full viewport cosmic cover
      if (p >= 0.36 && p <= 0.62) {
        const blanket =
          p < 0.46
            ? easeInOutCubic((p - 0.36) / 0.10) * 0.45
            : (1 - easeInOutCubic((p - 0.46) / 0.16)) * 0.45;
        ctx.fillStyle = `rgba(3, 7, 22, ${blanket.toFixed(3)})`;
        ctx.fillRect(0, 0, vw, vh);
      }
    }

    // 2. Crisp Terminator Shockwave Arcs
    if (sweepP < 0.99) {
      const ringAlpha = (1 - sweepP * 0.85) * 0.92;
      ctx.save();
      ctx.strokeStyle = `rgba(125, 211, 252, ${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = isLite ? 2.2 : 3.2;
      ctx.beginPath();
      ctx.arc(clientX, clientY, waveR * 0.96, 0, Math.PI * 2);
      ctx.stroke();

      if (!isLite) {
        ctx.strokeStyle = `rgba(251, 191, 36, ${(ringAlpha * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([18, 12, 6, 12]);
        ctx.beginPath();
        ctx.arc(clientX, clientY, waveR * 0.92, p * 1.4, p * 1.4 + Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Twinkling Constellation Stars appearing in the encroaching night shadow
    const starGlobalAlpha = p < 0.2 ? p / 0.2 : 1 - easeInOutCubic(clamp01((p - 0.52) / 0.48));
    if (starGlobalAlpha > 0.02) {
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (sweepP < s.threshold) continue;
        const localFade = clamp01((sweepP - s.threshold) / 0.18);
        const twinkle = 0.45 + 0.55 * Math.sin(p * s.twinkleSpeed * Math.PI + s.twinklePhase);
        const a = starGlobalAlpha * localFade * twinkle;
        if (a <= 0.02) continue;

        ctx.fillStyle = `hsla(${s.hue}, 92%, 86%, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();

        if (!isLite && s.r > 2.0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${(a * 0.7).toFixed(3)})`;
          ctx.fillRect(s.x - s.r * 2.2, s.y - 0.45, s.r * 4.4, 0.9);
          ctx.fillRect(s.x - 0.45, s.y - s.r * 2.2, 0.9, s.r * 4.4);
        }
      }
    }

    // 4. Total Solar Eclipse & Diamond-Ring Corona Event
    const orbProgress = easeInOutCubic(clamp01(p / 0.85));
    const orbX = clientX + (skyTargetX - clientX) * orbProgress * 0.45;
    const orbY = clientY + (skyTargetY - clientY) * orbProgress * 0.45;
    const orbRadius = isLite ? 34 : 46;
    const orbFade = p < 0.12 ? p / 0.12 : 1 - easeInOutCubic(clamp01((p - 0.58) / 0.42));

    if (orbFade > 0.02) {
      // Totality peak around p = 0.42
      const totality = Math.exp(-Math.pow((p - 0.42) * 5.2, 2));

      // Outer coronal glow
      const coronaR = orbRadius * (2.6 + totality * 1.9);
      const coronaGrad = ctx.createRadialGradient(orbX, orbY, orbRadius * 0.7, orbX, orbY, coronaR);
      coronaGrad.addColorStop(0, `rgba(224, 242, 254, ${(orbFade * (0.45 + totality * 0.45)).toFixed(3)})`);
      coronaGrad.addColorStop(0.28, `rgba(56, 189, 248, ${(orbFade * (0.35 + totality * 0.4)).toFixed(3)})`);
      coronaGrad.addColorStop(0.62, `rgba(129, 140, 248, ${(orbFade * 0.22).toFixed(3)})`);
      coronaGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = coronaGrad;
      ctx.beginPath();
      ctx.arc(orbX, orbY, coronaR, 0, Math.PI * 2);
      ctx.fill();

      // Sun disc behind the Moon
      ctx.fillStyle = `rgba(254, 243, 199, ${(orbFade * 0.95).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 0.96, 0, Math.PI * 2);
      ctx.fill();

      // Advancing Moon Shadow gliding over Sun disc -> settles at concentric totality around p = 0.44
      const moonOffset = (1 - clamp01(p / 0.44)) * orbRadius * 2.1;
      ctx.save();
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 1.05, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = `rgba(2, 6, 23, ${(orbFade * 0.96).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(orbX - moonOffset * 0.85, orbY + moonOffset * 0.45, orbRadius * 0.98, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Razor-sharp Crescent Silver/Cyan Rim + Diamond Ring Flare
      ctx.strokeStyle = `rgba(186, 230, 253, ${(orbFade * (0.5 + totality * 0.5)).toFixed(3)})`;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius, -0.5, Math.PI * 1.45);
      ctx.stroke();

      // Diamond ring flare at upper-right limb during totality
      const diamondX = orbX + orbRadius * 0.72;
      const diamondY = orbY - orbRadius * 0.68;
      drawDiffractionFlare(
        diamondX,
        diamondY,
        orbRadius * (0.55 + totality * 0.8),
        orbFade * (0.35 + totality * 0.65),
        p * 0.6,
        '56, 189, 248',
        '192, 132, 252'
      );
    }

    // 5. Shooting Meteors streaking across the night wake
    for (let i = 0; i < meteors.length; i++) {
      const m = meteors[i];
      if (p < m.delay || p > m.delay + m.duration) continue;
      const mp = (p - m.delay) / m.duration;
      const mx = m.startX + m.vx * mp * 0.65;
      const my = m.startY + m.vy * mp * 0.65;
      const alpha = Math.sin(mp * Math.PI) * 0.95;
      const speedLen = Math.hypot(m.vx, m.vy);
      const tx = mx - (m.vx / speedLen) * m.len;
      const ty = my - (m.vy / speedLen) * m.len;

      const mGrad = ctx.createLinearGradient(tx, ty, mx, my);
      mGrad.addColorStop(0, `hsla(${m.hue}, 95%, 72%, 0)`);
      mGrad.addColorStop(0.7, `hsla(${m.hue}, 95%, 78%, ${(alpha * 0.55).toFixed(3)})`);
      mGrad.addColorStop(1, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);

      ctx.strokeStyle = mGrad;
      ctx.lineWidth = isLite ? 1.6 : 2.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(mx, my);
      ctx.stroke();
    }

    // 6. Astral Plasma Motes spiralling outward from click origin
    const moteAlphaBase = (1 - easeInOutCubic(clamp01((p - 0.35) / 0.65))) * 0.85;
    if (moteAlphaBase > 0.02) {
      for (let i = 0; i < motes.length; i++) {
        const mt = motes[i];
        const r = easeOutQuart(p) * maxRadius * 0.72 * mt.distFactor;
        const a = mt.angle + p * mt.speed * 1.4;
        const px = clientX + Math.cos(a) * r;
        const py = clientY + Math.sin(a) * r;
        const alpha = moteAlphaBase * (0.55 + 0.45 * Math.sin(p * 12 + mt.phase));
        ctx.fillStyle = `hsla(${mt.hue}, 94%, 74%, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, mt.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const renderToLight = (p: number) => {
    // 1. Solar Horizon Dawn Wavefront (Midnight -> Rose-Gold -> Warm Amber -> Azure Daylight)
    const sweepP = easeOutQuart(clamp01(p / 0.52));
    const revealFade = p < 0.45 ? 1 : 1 - easeInOutCubic(clamp01((p - 0.45) / 0.55));
    const waveR = Math.max(14, sweepP * maxRadius);
    const veilAlpha = (p < 0.46 ? Math.min(1, 0.75 + sweepP * 0.25) : revealFade) * 0.95;

    if (veilAlpha > 0.005) {
      const grad = ctx.createRadialGradient(
        clientX,
        clientY,
        Math.max(0, waveR * 0.08),
        clientX,
        clientY,
        waveR
      );
      grad.addColorStop(0, `rgba(255, 251, 235, ${(veilAlpha * 0.92).toFixed(3)})`);
      grad.addColorStop(0.32, `rgba(254, 240, 138, ${(veilAlpha * 0.82).toFixed(3)})`);
      grad.addColorStop(0.58, `rgba(56, 189, 248, ${(veilAlpha * 0.68).toFixed(3)})`);
      grad.addColorStop(0.80, `rgba(251, 146, 60, ${(veilAlpha * 0.52).toFixed(3)})`);
      grad.addColorStop(0.93, `rgba(129, 140, 248, ${(veilAlpha * 0.34).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(129, 140, 248, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(clientX, clientY, waveR, 0, Math.PI * 2);
      ctx.fill();

      if (p >= 0.36 && p <= 0.62) {
        const blanket =
          p < 0.46
            ? easeInOutCubic((p - 0.36) / 0.10) * 0.42
            : (1 - easeInOutCubic((p - 0.46) / 0.16)) * 0.42;
        ctx.fillStyle = `rgba(248, 250, 252, ${blanket.toFixed(3)})`;
        ctx.fillRect(0, 0, vw, vh);
      }
    }

    // 2. Prismatic Dawn Wave Ring
    if (sweepP < 0.99) {
      const ringAlpha = (1 - sweepP * 0.82) * 0.92;
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = isLite ? 2.4 : 3.4;
      ctx.beginPath();
      ctx.arc(clientX, clientY, waveR * 0.96, 0, Math.PI * 2);
      ctx.stroke();

      if (!isLite) {
        ctx.strokeStyle = `rgba(56, 189, 248, ${(ringAlpha * 0.65).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(clientX, clientY, waveR * 0.91, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Rising Radiant Sun Orb & Volumetric Crepuscular God-Rays
    const dawnPeak = Math.sin(clamp01(p / 0.88) * Math.PI);
    const orbProgress = easeOutQuart(clamp01(p / 0.85));
    const sunX = clientX + (skyTargetX - clientX) * orbProgress * 0.38;
    const sunY = clientY + (skyTargetY - clientY) * orbProgress * 0.38;
    const sunR = (isLite ? 32 : 44) * (0.7 + dawnPeak * 0.55);
    const sunFade = p < 0.10 ? p / 0.10 : 1 - easeInOutCubic(clamp01((p - 0.54) / 0.46));

    if (sunFade > 0.02) {
      // Fanning Volumetric God-Ray Sunbeams
      const rayCount = isLite ? 7 : 14;
      const rayReach = Math.max(vw, vh) * 0.85;
      ctx.save();
      ctx.translate(sunX, sunY);
      ctx.rotate(p * 0.38);
      for (let i = 0; i < rayCount; i++) {
        const angle = (i / rayCount) * Math.PI * 2;
        const spread = i % 2 === 0 ? 0.095 : 0.055;
        const rAlpha = sunFade * (i % 2 === 0 ? 0.24 : 0.13);
        const rGrad = ctx.createRadialGradient(0, 0, sunR * 0.4, 0, 0, rayReach);
        rGrad.addColorStop(0, `rgba(255, 251, 235, ${(rAlpha * 1.4).toFixed(3)})`);
        rGrad.addColorStop(0.28, `rgba(251, 191, 36, ${rAlpha.toFixed(3)})`);
        rGrad.addColorStop(0.65, `rgba(56, 189, 248, ${(rAlpha * 0.42).toFixed(3)})`);
        rGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

        ctx.fillStyle = rGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rayReach, angle - spread, angle + spread);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Sun Halo + Incandescent Core
      const haloGrad = ctx.createRadialGradient(sunX, sunY, sunR * 0.25, sunX, sunY, sunR * 3.8);
      haloGrad.addColorStop(0, `rgba(255, 255, 255, ${(sunFade * 0.98).toFixed(3)})`);
      haloGrad.addColorStop(0.25, `rgba(253, 224, 71, ${(sunFade * 0.82).toFixed(3)})`);
      haloGrad.addColorStop(0.55, `rgba(251, 146, 60, ${(sunFade * 0.42).toFixed(3)})`);
      haloGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 3.8, 0, Math.PI * 2);
      ctx.fill();

      drawDiffractionFlare(
        sunX,
        sunY,
        sunR * 1.15,
        sunFade * 0.92,
        -p * 0.45,
        '251, 191, 36',
        '56, 189, 248'
      );
    }

    // 4. Shimmering Solar Morning Motes
    const moteAlphaBase = (1 - easeInOutCubic(clamp01((p - 0.35) / 0.65))) * 0.88;
    if (moteAlphaBase > 0.02) {
      for (let i = 0; i < motes.length; i++) {
        const mt = motes[i];
        const r = easeOutQuart(p) * maxRadius * 0.72 * mt.distFactor;
        const a = mt.angle - p * mt.speed * 1.15;
        const px = clientX + Math.cos(a) * r;
        const py = clientY + Math.sin(a) * r;
        const alpha = moteAlphaBase * (0.55 + 0.45 * Math.sin(p * 11 + mt.phase));
        ctx.fillStyle = `hsla(${mt.hue}, 96%, 68%, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, mt.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const tick = (now: number) => {
    const elapsed = now - startTime;
    const progress = clamp01(elapsed / durationMs);

    if (!themeFlipped && progress >= flipPoint) {
      themeFlipped = true;
      applyRootThemeSync();
    }

    ctx.clearRect(0, 0, vw, vh);

    if (dir === 'to-dark') {
      renderToDark(progress);
    } else {
      renderToLight(progress);
    }

    if (progress < 1) {
      activeRaf = requestAnimationFrame(tick);
    } else {
      if (!themeFlipped) {
        applyRootThemeSync();
      }
      removeMorphCanvas();
    }
  };

  activeRaf = requestAnimationFrame(tick);
};
