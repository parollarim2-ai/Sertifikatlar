import React, { useEffect, useRef } from 'react';

type EntityKind = 'orb' | 'crystal' | 'bubble';

interface PhysicsEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hue: number;
  lightness: number;
  alpha: number;
  phase: number;
  angle: number;
  spin: number;
  kind: EntityKind;
  depthLayer: number;
  trail: { x: number; y: number }[];
}

interface RippleWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

interface Jellyfish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  hue: number;
  phase: number;
  speed: number;
  depthZone: number;
  tentacleCount: number;
}

interface PelagicFish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  length: number;
  hue: number;
  phase: number;
  speed: number;
  depthZone: number;
  isManta: boolean;
}

interface KelpStalk {
  xRatio: number;
  height: number;
  segments: number;
  phase: number;
  hue: number;
  thickness: number;
  hasLeaves: boolean;
}

interface CoralCluster {
  xRatio: number;
  scale: number;
  hue: number;
  branches: number;
  phase: number;
  isVent: boolean;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp01((x - edge0) / Math.max(edge1 - edge0, 0.0001));
  return t * t * (3 - 2 * t);
};

export const OceanPhysicsOverlay: React.FC<{ active: boolean; isDark?: boolean }> = ({
  active,
  isDark = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const turbRef = useRef<SVGFETurbulenceElement>(null);
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let animId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1.5, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const pointer = {
      x: width * 0.5,
      y: height * 0.42,
      vx: 0,
      vy: 0,
      speed: 0,
      active: false,
    };

    const readScrollDepth = (): number => {
      const doc = document.documentElement;
      const body = document.body;
      const maxScroll = Math.max(
        doc.scrollHeight - window.innerHeight,
        body ? body.scrollHeight - window.innerHeight : 0,
        0
      );
      if (maxScroll < 16) return 0.16;
      const sy = window.scrollY || doc.scrollTop || 0;
      return clamp01(sy / maxScroll);
    };

    let targetDepth = readScrollDepth();
    let smoothDepth = targetDepth;
    let prevScrollDepth = targetDepth;
    let diveVelocity = 0;
    let darkMix = isDarkRef.current ? 1 : 0;

    const ripples: RippleWave[] = [];
    const spawnRipple = (x: number, y: number, maxRadius = 290) => {
      ripples.push({ x, y, radius: 10, maxRadius, alpha: 0.78 });
      if (ripples.length > 10) ripples.shift();
    };

    const handleScroll = () => {
      targetDepth = readScrollDepth();
    };

    const handlePointerMove = (e: PointerEvent) => {
      pointer.vx = e.clientX - pointer.x;
      pointer.vy = e.clientY - pointer.y;
      pointer.speed = Math.min(Math.hypot(pointer.vx, pointer.vy), 52);
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        const tx = e.touches[0].clientX;
        const ty = e.touches[0].clientY;
        pointer.vx = tx - pointer.x;
        pointer.vy = ty - pointer.y;
        pointer.speed = Math.min(Math.hypot(pointer.vx, pointer.vy), 52);
        pointer.x = tx;
        pointer.y = ty;
        pointer.active = true;
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      spawnRipple(e.clientX, e.clientY, 360);
      // Hydrodynamic shockwave pushes particles, bubbles & marine life outward
      for (let i = 0; i < entities.length; i++) {
        const p = entities[i];
        const dx = p.x - e.clientX;
        const dy = p.y - e.clientY;
        const dist = Math.hypot(dx, dy);
        if (dist < 280 && dist > 1) {
          const push = (1 - dist / 280) * 7.2;
          p.vx += (dx / dist) * push;
          p.vy += (dy / dist) * push;
        }
      }
      for (let i = 0; i < fishes.length; i++) {
        const f = fishes[i];
        const dx = f.x - e.clientX;
        const dy = f.y - e.clientY;
        const dist = Math.hypot(dx, dy);
        if (dist < 280 && dist > 1) {
          const dart = (1 - dist / 280) * 4.2;
          f.vx += (dx / dist) * dart;
          f.vy += (dy / dist) * dart;
        }
      }
    };

    const handleThemeBurst = (ev: Event) => {
      const custom = ev as CustomEvent<{ x?: number; y?: number }>;
      const bx = custom.detail?.x ?? width * 0.5;
      const by = custom.detail?.y ?? 42;
      spawnRipple(bx, by, Math.min(Math.max(width, height) * 0.68, 660));
      spawnRipple(bx, by, 350);
      for (let i = 0; i < entities.length; i++) {
        const p = entities[i];
        const dx = p.x - bx;
        const dy = p.y - by;
        const dist = Math.hypot(dx, dy);
        if (dist < 440 && dist > 1) {
          const push = (1 - dist / 440) * 9.5;
          p.vx += (dx / dist) * push;
          p.vy += (dy / dist) * push;
        }
      }
    };

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('b1m-theme-burst', handleThemeBurst);

    // ------------------------------------------------------------------
    // Bathymetric Ecosystem Setup
    // ------------------------------------------------------------------
    const ENTITY_COUNT = 240;
    const entities: PhysicsEntity[] = Array.from({ length: ENTITY_COUNT }, (_, i) => {
      const kind: EntityKind = i % 4 === 0 ? 'bubble' : i % 6 === 0 ? 'crystal' : 'orb';
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: 0.35 + Math.random() * 0.9,
        vy: kind === 'bubble' ? -(0.4 + Math.random() * 1.1) : (Math.random() - 0.5) * 0.7,
        radius:
          kind === 'bubble'
            ? 1.8 + (i % 5) * 0.95
            : kind === 'crystal'
            ? 2.8 + (i % 4) * 0.9
            : 1.6 + (i % 5) * 0.75,
        hue: kind === 'bubble' ? 190 + (i % 18) : 186 + ((i * 19) % 82),
        lightness: kind === 'bubble' ? 76 : 52 + (i % 4) * 5,
        alpha: kind === 'bubble' ? 0.58 : 0.42 + (i % 4) * 0.1,
        phase: Math.random() * Math.PI * 2,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.05,
        kind,
        depthLayer: 0.4 + (i % 5) * 0.18,
        trail: [],
      };
    });

    const jellyfishes: Jellyfish[] = Array.from({ length: 5 }, (_, i) => ({
      x: width * (0.14 + i * 0.19),
      y: height * (0.28 + (i % 3) * 0.22),
      vx: (i % 2 === 0 ? 1 : -1) * (0.18 + (i % 3) * 0.08),
      vy: -0.22 - (i % 3) * 0.06,
      size: 20 + (i % 3) * 8,
      hue: i % 2 === 0 ? 192 : 262,
      phase: i * 1.37,
      speed: 0.36 + (i % 3) * 0.1,
      depthZone: 0.18 + i * 0.16,
      tentacleCount: 7,
    }));

    const fishes: PelagicFish[] = Array.from({ length: 11 }, (_, i) => {
      const isManta = i < 2;
      const dir = i % 2 === 0 ? 1 : -1;
      return {
        x: Math.random() * width,
        y: height * (0.18 + (i / 11) * 0.68),
        vx: dir * (isManta ? 0.95 : 1.15 + (i % 4) * 0.28),
        vy: (Math.random() - 0.5) * 0.25,
        heading: dir > 0 ? 0 : Math.PI,
        length: isManta ? 44 + i * 10 : 18 + (i % 4) * 5.5,
        hue: isManta ? 204 : 190 + (i % 5) * 11,
        phase: i * 0.88,
        speed: isManta ? 0.92 : 1.25 + (i % 3) * 0.3,
        depthZone: isManta ? 0.35 + i * 0.35 : 0.08 + (i / 11) * 0.85,
        isManta,
      };
    });

    const kelps: KelpStalk[] = Array.from({ length: 18 }, (_, i) => ({
      xRatio: 0.03 + (i / 17) * 0.94 + Math.sin(i * 2.3) * 0.015,
      height: 85 + (i % 5) * 34,
      segments: 9,
      phase: i * 0.92,
      hue: i % 3 === 0 ? 172 : 158 + (i % 4) * 8,
      thickness: 3.2 + (i % 3) * 1.1,
      hasLeaves: i % 2 === 0 || i % 3 === 0,
    }));

    const corals: CoralCluster[] = Array.from({ length: 11 }, (_, i) => ({
      xRatio: 0.05 + (i / 10) * 0.9,
      scale: 0.78 + (i % 4) * 0.24,
      hue: i % 3 === 0 ? 186 : i % 3 === 1 ? 328 : 265,
      branches: 4 + (i % 3),
      phase: i * 1.15,
      isVent: i === 2 || i === 5 || i === 8,
    }));

    // Draw articulated pulsing Jellyfish using Bezier dome & sinusoidal trailing tentacles
    const drawJellyfish = (jf: Jellyfish, visAlpha: number, t: number, night: number) => {
      if (visAlpha <= 0.02) return;
      const pulse = Math.sin(t * 2.3 + jf.phase);
      const bellW = jf.size * (1.0 - pulse * 0.14);
      const bellH = jf.size * (0.76 + pulse * 0.12);
      const tilt = clamp01(jf.vx * 0.28 + 0.5) - 0.5;
      const hue = lerp(jf.hue, jf.hue === 192 ? 182 : 272, night);
      const bioBoost = 1 + night * 0.65;

      ctx.save();
      ctx.translate(jf.x, jf.y);
      ctx.rotate(tilt * 0.45);
      ctx.globalAlpha = visAlpha;

      // Ambient bioluminescent aura
      const auraR = bellW * (1.85 + night * 0.75);
      const aura = ctx.createRadialGradient(0, -bellH * 0.15, bellW * 0.15, 0, 0, auraR);
      aura.addColorStop(0, `hsla(${hue}, 96%, ${lerp(64, 72, night)}%, ${(0.22 * bioBoost).toFixed(3)})`);
      aura.addColorStop(0.55, `hsla(${hue + 18}, 92%, 58%, ${(0.09 * bioBoost).toFixed(3)})`);
      aura.addColorStop(1, `hsla(${hue}, 90%, 50%, 0)`);
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();

      // Trailing sinusoidal tentacles + frilled oral arms (behind dome)
      for (let k = 0; k < jf.tentacleCount; k++) {
        const frac = k / (jf.tentacleCount - 1) - 0.5;
        const startX = frac * bellW * 1.32;
        const startY = bellH * 0.18;
        const len = jf.size * (2.2 + (k % 3) * 0.65);
        const isOralArm = k >= 2 && k <= 4;

        ctx.beginPath();
        ctx.moveTo(startX, startY);
        const segs = 6;
        for (let s = 1; s <= segs; s++) {
          const st = s / segs;
          const wave =
            Math.sin(t * 3.1 - st * 4.2 + jf.phase + k * 0.7) * (4.5 + st * 9.5) +
            (pointer.active
              ? Math.max(0, 1 - Math.hypot(jf.x - pointer.x, jf.y - pointer.y) / 240) *
                (jf.x > pointer.x ? 1 : -1) *
                st *
                14
              : 0);
          ctx.lineTo(startX + wave - jf.vx * st * 8, startY + st * len);
        }
        ctx.strokeStyle = isOralArm
          ? `hsla(${hue + 22}, 96%, ${lerp(70, 78, night)}%, ${lerp(0.32, 0.56, night).toFixed(3)})`
          : `hsla(${hue}, 94%, ${lerp(66, 76, night)}%, ${lerp(0.24, 0.44, night).toFixed(3)})`;
        ctx.lineWidth = isOralArm ? 2.1 : 1.05;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // Sculpted translucent bell dome (cubic Bezier profile + scalloped underside)
      const bellGrad = ctx.createRadialGradient(0, -bellH * 0.42, bellW * 0.1, 0, -bellH * 0.1, bellW * 1.15);
      bellGrad.addColorStop(0, `hsla(${hue - 8}, 100%, 88%, ${lerp(0.42, 0.62, night).toFixed(3)})`);
      bellGrad.addColorStop(0.55, `hsla(${hue}, 95%, 64%, ${lerp(0.26, 0.42, night).toFixed(3)})`);
      bellGrad.addColorStop(1, `hsla(${hue + 18}, 92%, 48%, 0.12)`);

      ctx.fillStyle = bellGrad;
      ctx.beginPath();
      ctx.moveTo(-bellW, bellH * 0.22);
      ctx.bezierCurveTo(-bellW * 1.05, -bellH * 1.02, bellW * 1.05, -bellH * 1.02, bellW, bellH * 0.22);
      ctx.quadraticCurveTo(bellW * 0.5, bellH * 0.36, 0, bellH * 0.22);
      ctx.quadraticCurveTo(-bellW * 0.5, bellH * 0.36, -bellW, bellH * 0.22);
      ctx.closePath();
      ctx.fill();

      // Inner glowing organ lobes
      for (let l = -1; l <= 1; l += 2) {
        ctx.fillStyle = `hsla(${hue + 28}, 98%, 76%, ${lerp(0.34, 0.62, night).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(l * bellW * 0.22, -bellH * 0.18, bellW * 0.15, bellH * 0.24, l * 0.25, 0, Math.PI * 2);
        ctx.fill();
      }

      // Specular bell rim highlight
      ctx.strokeStyle = `hsla(${hue - 10}, 100%, 84%, ${lerp(0.45, 0.78, night).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-bellW, bellH * 0.22);
      ctx.bezierCurveTo(-bellW * 1.05, -bellH * 1.02, bellW * 1.05, -bellH * 1.02, bellW, bellH * 0.22);
      ctx.stroke();

      ctx.restore();
    };

    // Draw articulated sculpted Manta Ray or Pelagic Fish
    const drawMarineSwimmer = (fish: PelagicFish, visAlpha: number, t: number, night: number) => {
      if (visAlpha <= 0.02) return;
      ctx.save();
      ctx.translate(fish.x, fish.y);
      ctx.rotate(fish.heading);
      ctx.globalAlpha = visAlpha;

      const L = fish.length;
      if (fish.isManta) {
        const wingBeat = Math.sin(t * 2.1 + fish.phase) * L * 0.28;
        const mGrad = ctx.createLinearGradient(-L * 0.6, 0, L * 0.6, 0);
        mGrad.addColorStop(0, `hsla(${fish.hue + 22}, 75%, ${lerp(28, 34, night)}%, 0.42)`);
        mGrad.addColorStop(0.55, `hsla(${fish.hue}, 82%, ${lerp(36, 48, night)}%, 0.56)`);
        mGrad.addColorStop(1, `hsla(${fish.hue - 10}, 92%, ${lerp(56, 68, night)}%, 0.64)`);

        ctx.fillStyle = mGrad;
        ctx.beginPath();
        ctx.moveTo(L * 0.52, 0);
        // Sweeping upper pectoral wing
        ctx.bezierCurveTo(L * 0.34, -L * 0.36, -L * 0.04, -L * 0.96 + wingBeat, -L * 0.38, -L * 0.78 + wingBeat * 1.15);
        ctx.bezierCurveTo(-L * 0.22, -L * 0.34, -L * 0.38, -L * 0.14, -L * 0.55, 0);
        // Sweeping lower pectoral wing
        ctx.bezierCurveTo(-L * 0.38, L * 0.14, -L * 0.22, L * 0.34, -L * 0.38, L * 0.78 - wingBeat * 1.15);
        ctx.bezierCurveTo(-L * 0.04, L * 0.96 - wingBeat, L * 0.34, L * 0.36, L * 0.52, 0);
        ctx.closePath();
        ctx.fill();

        // Whip tail trailing smoothly
        ctx.strokeStyle = `hsla(${fish.hue}, 90%, ${lerp(52, 70, night)}%, 0.48)`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-L * 0.52, 0);
        ctx.quadraticCurveTo(-L * 0.95, Math.sin(t * 2.8 + fish.phase) * 7, -L * 1.32, Math.cos(t * 2.2 + fish.phase) * 9);
        ctx.stroke();

        // Bioluminescent wing rim
        ctx.strokeStyle = `hsla(${fish.hue - 12}, 96%, 76%, ${lerp(0.24, 0.52, night).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      } else {
        // Multi-segment undulating reef fish
        const tailWag = Math.sin(t * 7.2 + fish.phase) * (L * 0.18);
        const bodyWag = Math.sin(t * 7.2 + fish.phase - 1.1) * (L * 0.07);
        const h = L * 0.27;

        const fGrad = ctx.createLinearGradient(-L * 0.6, 0, L * 0.55, 0);
        fGrad.addColorStop(0, `hsla(${fish.hue + 24}, 88%, ${lerp(42, 58, night)}%, 0.42)`);
        fGrad.addColorStop(0.65, `hsla(${fish.hue}, 92%, ${lerp(48, 66, night)}%, 0.62)`);
        fGrad.addColorStop(1, `hsla(${fish.hue - 14}, 96%, ${lerp(66, 78, night)}%, 0.72)`);

        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.moveTo(L * 0.52, 0);
        // Dorsal curve to tail peduncle
        ctx.bezierCurveTo(L * 0.24, -h + bodyWag * 0.4, -L * 0.14, -h * 0.85 + bodyWag, -L * 0.46, tailWag * 0.55 - L * 0.04);
        // Forked crescent caudal fin
        ctx.quadraticCurveTo(-L * 0.72, tailWag - L * 0.21, -L * 0.78, tailWag - L * 0.24);
        ctx.quadraticCurveTo(-L * 0.62, tailWag, -L * 0.78, tailWag + L * 0.24);
        ctx.quadraticCurveTo(-L * 0.72, tailWag + L * 0.21, -L * 0.46, tailWag * 0.55 + L * 0.04);
        // Ventral curve back to snout
        ctx.bezierCurveTo(-L * 0.14, h * 0.85 + bodyWag, L * 0.24, h + bodyWag * 0.4, L * 0.52, 0);
        ctx.closePath();
        ctx.fill();

        // Subtle iridescent lateral shimmer stripe
        ctx.strokeStyle = `hsla(${fish.hue - 18}, 100%, 82%, ${lerp(0.28, 0.56, night).toFixed(3)})`;
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.moveTo(L * 0.28, -h * 0.12);
        ctx.quadraticCurveTo(-L * 0.1, bodyWag * 0.6, -L * 0.38, tailWag * 0.4);
        ctx.stroke();
      }

      ctx.restore();
    };

    let time = 0;

    const renderFrame = () => {
      time += 0.017;
      pointer.speed *= 0.9;

      // Smooth bathymetric depth & theme transitions
      targetDepth = readScrollDepth();
      const depthDelta = targetDepth - prevScrollDepth;
      prevScrollDepth = targetDepth;
      diveVelocity = diveVelocity * 0.84 + depthDelta * 62;
      smoothDepth += (targetDepth - smoothDepth) * 0.085;

      const targetDark = isDarkRef.current ? 1 : 0;
      darkMix += (targetDark - darkMix) * 0.055;

      if (turbRef.current) {
        const fx = 0.011 + Math.sin(time * 0.75) * 0.0035;
        const fy = 0.015 + Math.cos(time * 0.65) * 0.0035;
        turbRef.current.setAttribute('baseFrequency', `${fx.toFixed(4)} ${fy.toFixed(4)}`);
      }

      ctx.clearRect(0, 0, width, height);

      // ------------------------------------------------------------------
      // 1. Bathymetric Water Column Depth Wash (Surface Aqua -> Abyssal Indigo)
      // ------------------------------------------------------------------
      const topR = Math.round(lerp(lerp(56, 8, smoothDepth), lerp(14, 3, smoothDepth), darkMix));
      const topG = Math.round(lerp(lerp(189, 64, smoothDepth), lerp(72, 18, smoothDepth), darkMix));
      const topB = Math.round(lerp(lerp(248, 145, smoothDepth), lerp(128, 48, smoothDepth), darkMix));
      const botR = Math.round(lerp(lerp(14, 4, smoothDepth), lerp(4, 2, smoothDepth), darkMix));
      const botG = Math.round(lerp(lerp(116, 30, smoothDepth), lerp(28, 8, smoothDepth), darkMix));
      const botB = Math.round(lerp(lerp(210, 88, smoothDepth), lerp(68, 26, smoothDepth), darkMix));

      const waterGrad = ctx.createLinearGradient(0, 0, 0, height);
      waterGrad.addColorStop(0, `rgba(${topR}, ${topG}, ${topB}, ${lerp(0.08, 0.28, darkMix * 0.5 + smoothDepth * 0.5).toFixed(3)})`);
      waterGrad.addColorStop(0.55, `rgba(${botR}, ${botG}, ${botB}, ${lerp(0.09, 0.34, darkMix * 0.4 + smoothDepth * 0.6).toFixed(3)})`);
      waterGrad.addColorStop(1, `rgba(${botR}, ${botG}, ${Math.max(12, botB - 10)}, ${lerp(0.14, 0.44, darkMix * 0.35 + smoothDepth * 0.65).toFixed(3)})`);
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, 0, width, height);

      // ------------------------------------------------------------------
      // 2. Ocean Surface Meniscus & Snell's Window (visible near top scroll)
      // ------------------------------------------------------------------
      const surfaceVis = 1 - smoothstep(0.08, 0.48, smoothDepth);
      if (surfaceVis > 0.02) {
        const baseSurfY = height * 0.085 - smoothDepth * height * 0.52;
        ctx.save();
        ctx.globalAlpha = surfaceVis;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(width, 0);
        const surfPts: { x: number; y: number }[] = [];
        for (let x = width; x >= 0; x -= 18) {
          const px = Math.max(0, x);
          const ptrWake =
            Math.max(0, 1 - Math.abs(px - pointer.x) / 220) *
            Math.max(0, 1 - Math.abs(baseSurfY - pointer.y) / 160) *
            14;
          const sy =
            baseSurfY +
            Math.sin(px * 0.008 + time * 1.35) * 8 +
            Math.cos(px * 0.017 - time * 1.1) * 4.5 +
            Math.sin(px * 0.03 - time * 2.2) * (1.8 + ptrWake * 0.3);
          surfPts.unshift({ x: px, y: sy });
          ctx.lineTo(px, sy);
        }
        ctx.closePath();

        const skyBelow = ctx.createLinearGradient(0, 0, 0, baseSurfY + 45);
        skyBelow.addColorStop(
          0,
          `rgba(${Math.round(lerp(186, 30, darkMix))}, ${Math.round(lerp(230, 64, darkMix))}, ${Math.round(lerp(253, 128, darkMix))}, 0.26)`
        );
        skyBelow.addColorStop(
          1,
          `rgba(${Math.round(lerp(56, 14, darkMix))}, ${Math.round(lerp(189, 116, darkMix))}, ${Math.round(lerp(248, 168, darkMix))}, 0.04)`
        );
        ctx.fillStyle = skyBelow;
        ctx.fill();

        // Shimmering Snell's surface underside crest
        ctx.beginPath();
        for (let i = 0; i < surfPts.length; i++) {
          if (i === 0) ctx.moveTo(surfPts[i].x, surfPts[i].y);
          else ctx.lineTo(surfPts[i].x, surfPts[i].y);
        }
        ctx.strokeStyle = `rgba(${Math.round(lerp(224, 125, darkMix))}, ${Math.round(lerp(242, 211, darkMix))}, 254, 0.55)`;
        ctx.lineWidth = 2.0;
        ctx.stroke();
        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 3. Volumetric Underwater Sunbeams / Moonlight Shafts (attenuate w/ depth)
      // ------------------------------------------------------------------
      const shaftIntensity = lerp(1.0, 0.28, smoothstep(0.15, 0.92, smoothDepth));
      for (let b = 0; b < 6; b++) {
        const bx = width * (0.08 + b * 0.175) + Math.sin(time * 0.36 + b * 1.25) * 65 - smoothDepth * 40;
        const beamW = 82 + (b % 3) * 42;
        const beamGrad = ctx.createLinearGradient(bx - 50, 0, bx + 180, height * 0.92);
        const beamR = Math.round(lerp(56, 34, darkMix));
        const beamG = Math.round(lerp(189, 211, darkMix));
        const beamB = Math.round(lerp(248, 238, darkMix));
        const a0 = lerp(0.14, 0.11, darkMix) * shaftIntensity;
        const a1 = lerp(0.055, 0.045, darkMix) * shaftIntensity;

        beamGrad.addColorStop(0, `rgba(${beamR}, ${beamG}, ${beamB}, ${a0.toFixed(3)})`);
        beamGrad.addColorStop(0.55, `rgba(${Math.round(lerp(99, 56, darkMix))}, ${Math.round(lerp(165, 189, darkMix))}, 248, ${a1.toFixed(3)})`);
        beamGrad.addColorStop(1, 'rgba(3, 11, 23, 0)');

        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(bx - beamW * 0.38, 0);
        ctx.lineTo(bx + beamW * 0.38, 0);
        ctx.lineTo(bx + beamW * 1.45 + 130, height);
        ctx.lineTo(bx - beamW * 0.2 + 75, height);
        ctx.closePath();
        ctx.fill();
      }

      // ------------------------------------------------------------------
      // 4. Parallax Dive Ocean Currents + Luminous Wave Crests
      // ------------------------------------------------------------------
      const xStep = width > 1200 ? 18 : 14;
      for (let layer = 0; layer < 8; layer++) {
        const layerParallax = 60 + layer * 42;
        // As scrollDepth increases, water strata glide smoothly upward so user dives downward!
        const rawY = height * (0.14 + layer * 0.115) - smoothDepth * layerParallax;
        const wrapSpan = height * 1.15;
        const baseY = (((rawY % wrapSpan) + wrapSpan) % wrapSpan) - height * 0.06;
        const amp = 20 + layer * 5.8;
        const freq = 0.0034 + layer * 0.00052;
        const flowSpeed = time * (0.82 + layer * 0.13);

        ctx.beginPath();
        const wavePts: { x: number; y: number }[] = [];

        for (let x = 0; x <= width + xStep; x += xStep) {
          const px = Math.min(x, width);
          const dxPtr = px - pointer.x;
          const dyPtr = baseY - pointer.y;
          const ptrDist = Math.hypot(dxPtr, dyPtr);
          const wakeBoost = Math.max(0, 1 - ptrDist / 300) * (22 + pointer.speed * 0.65);

          let rippleOffset = 0;
          for (let r = 0; r < ripples.length; r++) {
            const rp = ripples[r];
            const rd = Math.hypot(px - rp.x, baseY - rp.y);
            const band = Math.exp(-Math.pow((rd - rp.radius) / 36, 2));
            rippleOffset += band * Math.sin((rd - rp.radius) * 0.12) * 18 * rp.alpha;
          }

          const y =
            baseY +
            Math.sin(px * freq + flowSpeed) * amp +
            Math.cos(px * freq * 1.85 - flowSpeed * 0.82) * (amp * 0.42) +
            Math.sin(px * freq * 3.1 + flowSpeed * 1.28) * (amp * 0.15) +
            Math.sin(ptrDist * 0.032 - time * 4.8) * wakeBoost +
            rippleOffset;

          wavePts.push({ x: px, y });
          if (x === 0) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }

        ctx.lineTo(width, height);
        ctx.lineTo(0, height);
        ctx.closePath();

        const h1 = 192 + layer * 7;
        const h2 = 222 + layer * 6;
        const fillLum1 = lerp(52, 34, darkMix * 0.7 + smoothDepth * 0.3);
        const fillLum2 = lerp(56, 26, darkMix * 0.7 + smoothDepth * 0.3);
        const layerAlpha = lerp(0.068, 0.092, darkMix) * (1 - smoothDepth * 0.25);

        const grad = ctx.createLinearGradient(0, baseY - amp, width, baseY + amp + 180);
        grad.addColorStop(0, `hsla(${h1}, 92%, ${fillLum1}%, ${(layerAlpha + layer * 0.007).toFixed(3)})`);
        grad.addColorStop(0.55, `hsla(${h2}, 86%, ${fillLum2}%, ${(layerAlpha * 0.82).toFixed(3)})`);
        grad.addColorStop(1, `hsla(${h2 + 16}, 88%, 22%, 0.015)`);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        for (let k = 0; k < wavePts.length; k++) {
          if (k === 0) ctx.moveTo(wavePts[k].x, wavePts[k].y);
          else ctx.lineTo(wavePts[k].x, wavePts[k].y);
        }
        ctx.strokeStyle = `hsla(${h1 - 6}, 96%, ${lerp(62, 66, darkMix)}%, ${(lerp(0.16, 0.26, darkMix) + (layer % 3) * 0.04).toFixed(3)})`;
        ctx.lineWidth = layer % 2 === 0 ? 1.45 : 1.0;
        ctx.stroke();
      }

      // ------------------------------------------------------------------
      // 5. Pelagic Fish School, Manta Rays & Pulsing Jellyfish
      // ------------------------------------------------------------------
      for (let i = 0; i < fishes.length; i++) {
        const f = fishes[i];
        // Gentle schooling & pointer avoidance
        const dxPtr = f.x - pointer.x;
        const dyPtr = f.y - pointer.y;
        const ptrDist = Math.hypot(dxPtr, dyPtr);
        if (ptrDist < 170 && ptrDist > 1) {
          const flee = (1 - ptrDist / 170) * (f.isManta ? 0.09 : 0.22);
          f.vx += (dxPtr / ptrDist) * flee;
          f.vy += (dyPtr / ptrDist) * flee;
        }

        const dirSign = f.vx >= 0 ? 1 : -1;
        const cruise = f.isManta ? 0.92 : 1.35 + (i % 3) * 0.24;
        f.vx += (dirSign * cruise - f.vx) * 0.03;
        f.vy += (Math.sin(time * 0.8 + f.phase) * 0.22 - f.vy) * 0.04;

        f.x += f.vx;
        // Vertical parallax responds smoothly to dive velocity
        f.y += f.vy - diveVelocity * (f.isManta ? 16 : 22);
        f.heading = Math.atan2(f.vy, f.vx);

        const pad = f.length * 1.8;
        if (f.x > width + pad) f.x = -pad;
        else if (f.x < -pad) f.x = width + pad;
        if (f.y < height * 0.1) f.y = height * 0.1 + 4;
        if (f.y > height * 0.88) f.y = height * 0.88 - 4;

        const zoneDist = Math.abs(smoothDepth - f.depthZone);
        const fishVis = f.isManta
          ? (1 - smoothstep(0.15, 0.65, zoneDist)) * 0.82
          : (1 - smoothstep(0.2, 0.72, zoneDist)) * 0.76;
        drawMarineSwimmer(f, fishVis, time, darkMix);
      }

      for (let i = 0; i < jellyfishes.length; i++) {
        const jf = jellyfishes[i];
        const pulseThrust = Math.max(0, Math.sin(time * 2.3 + jf.phase));
        jf.vx += (Math.sin(time * 0.35 + jf.phase) * 0.28 - jf.vx) * 0.025;
        jf.vy += ((-0.16 - pulseThrust * 0.34) - jf.vy) * 0.04;

        // Gentle pointer wake push
        const dx = jf.x - pointer.x;
        const dy = jf.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < 160 && d > 1) {
          jf.vx += (dx / d) * 0.06;
          jf.vy += (dy / d) * 0.06;
        }

        jf.x += jf.vx;
        jf.y += jf.vy - diveVelocity * 24;

        if (jf.y < -jf.size * 3.5) jf.y = height + jf.size * 2;
        if (jf.y > height + jf.size * 3.5) jf.y = -jf.size * 2;
        if (jf.x < -60) jf.x = width + 60;
        if (jf.x > width + 60) jf.x = -60;

        // Jellyfish become progressively more vivid in mid-ocean & abyssal night
        const zoneWeight = 0.38 + smoothstep(0.18, 0.78, smoothDepth) * 0.56;
        drawJellyfish(jf, zoneWeight, time, darkMix);
      }

      // ------------------------------------------------------------------
      // 6. Abyssal Seafloor Terrain, Caustic Mesh, Kelp & Hydrothermal Vents (bottom scroll)
      // ------------------------------------------------------------------
      const floorFactor = smoothstep(0.42, 0.98, smoothDepth);
      if (floorFactor > 0.01) {
        const riseOffset = (1 - floorFactor) * 280;
        const baseFloorY = height * 0.84 + riseOffset;

        // 6A. Distant Volcanic Seamount Ridge
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 24; x += 24) {
          const px = Math.min(x, width);
          const ridge =
            baseFloorY -
            38 +
            Math.sin(px * 0.0042 + 0.8) * 32 +
            Math.cos(px * 0.011 - 0.5) * 16 +
            Math.sin(px * 0.024) * 6;
          ctx.lineTo(px, ridge);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fillStyle = `rgba(${Math.round(lerp(18, 5, darkMix))}, ${Math.round(lerp(66, 20, darkMix))}, ${Math.round(lerp(118, 46, darkMix))}, ${(0.52 * floorFactor).toFixed(3)})`;
        ctx.fill();

        // 6B. Mid Terraced Reef Contour
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 20; x += 20) {
          const px = Math.min(x, width);
          const midY =
            baseFloorY -
            12 +
            Math.sin(px * 0.0065 + 2.4) * 24 +
            Math.cos(px * 0.016 + 1.1) * 11;
          ctx.lineTo(px, midY);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fillStyle = `rgba(${Math.round(lerp(15, 4, darkMix))}, ${Math.round(lerp(52, 15, darkMix))}, ${Math.round(lerp(96, 36, darkMix))}, ${(0.72 * floorFactor).toFixed(3)})`;
        ctx.fill();

        // 6C. Foreground Rippled Seabed Sand + Dancing Caustic Net
        const sandPts: { x: number; y: number }[] = [];
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 16; x += 16) {
          const px = Math.min(x, width);
          const sy =
            baseFloorY +
            18 +
            Math.sin(px * 0.008 - 0.6) * 14 +
            Math.sin(px * 0.045 + 1.4) * 2.5;
          sandPts.push({ x: px, y: sy });
          ctx.lineTo(px, sy);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        const sandGrad = ctx.createLinearGradient(0, baseFloorY, 0, height);
        sandGrad.addColorStop(
          0,
          `rgba(${Math.round(lerp(24, 6, darkMix))}, ${Math.round(lerp(78, 22, darkMix))}, ${Math.round(lerp(122, 48, darkMix))}, ${(0.88 * floorFactor).toFixed(3)})`
        );
        sandGrad.addColorStop(
          1,
          `rgba(${Math.round(lerp(12, 2, darkMix))}, ${Math.round(lerp(38, 10, darkMix))}, ${Math.round(lerp(72, 26, darkMix))}, ${(0.96 * floorFactor).toFixed(3)})`
        );
        ctx.fillStyle = sandGrad;
        ctx.fill();

        // Projected Animated Seafloor Caustic Web
        ctx.save();
        ctx.globalAlpha = floorFactor * lerp(0.45, 0.34, darkMix);
        for (let c = 0; c < 10; c++) {
          const cx = ((width * (c / 9)) + Math.sin(time * 0.7 + c * 1.4) * 35) % width;
          const cy = baseFloorY + 26 + (c % 3) * 14;
          const cRad = 52 + Math.sin(time * 1.5 + c) * 16;
          const cGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, cRad);
          cGrad.addColorStop(0, `rgba(${Math.round(lerp(125, 34, darkMix))}, ${Math.round(lerp(211, 211, darkMix))}, 252, 0.45)`);
          cGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = cGrad;
          ctx.beginPath();
          ctx.ellipse(cx, cy, cRad * 1.5, cRad * 0.38, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Helper for local seabed height at xRatio
        const floorYAt = (x: number) =>
          baseFloorY + 22 + Math.sin(x * 0.008 - 0.6) * 14;

        // 6D. Branching Sea-Fan Corals & Bioluminescent Hydrothermal Vents
        ctx.save();
        ctx.globalAlpha = floorFactor;
        for (let i = 0; i < corals.length; i++) {
          const cr = corals[i];
          const cx = cr.xRatio * width;
          const cy = floorYAt(cx) + 4;

          if (cr.isVent) {
            // Volcanic hydrothermal vent chimney + glowing magma/mineral throat
            const vH = 26 * cr.scale;
            const vW = 18 * cr.scale;
            ctx.fillStyle = `rgb(${Math.round(lerp(20, 10, darkMix))}, ${Math.round(lerp(36, 18, darkMix))}, ${Math.round(lerp(58, 32, darkMix))})`;
            ctx.beginPath();
            ctx.moveTo(cx - vW, cy + 12);
            ctx.quadraticCurveTo(cx - vW * 0.55, cy - vH * 0.5, cx - vW * 0.34, cy - vH);
            ctx.lineTo(cx + vW * 0.34, cy - vH);
            ctx.quadraticCurveTo(cx + vW * 0.55, cy - vH * 0.5, cx + vW, cy + 12);
            ctx.closePath();
            ctx.fill();

            const ventGlow = ctx.createRadialGradient(cx, cy - vH, 2, cx, cy - vH, 32 * cr.scale);
            ventGlow.addColorStop(0, `rgba(${Math.round(lerp(56, 34, darkMix))}, ${Math.round(lerp(189, 211, darkMix))}, 248, ${lerp(0.45, 0.85, darkMix).toFixed(3)})`);
            ventGlow.addColorStop(1, 'rgba(14, 165, 233, 0)');
            ctx.fillStyle = ventGlow;
            ctx.beginPath();
            ctx.arc(cx, cy - vH, 32 * cr.scale, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Branching Coral Fan
            const hBase = cr.hue;
            for (let b = 0; b < cr.branches; b++) {
              const frac = b / Math.max(cr.branches - 1, 1) - 0.5;
              const sway = Math.sin(time * 1.4 + cr.phase + b) * 4;
              const tipX = cx + frac * 42 * cr.scale + sway;
              const tipY = cy - (28 + (b % 2) * 14) * cr.scale;

              ctx.strokeStyle = `hsla(${hBase}, 88%, ${lerp(52, 64, darkMix)}%, ${lerp(0.62, 0.82, darkMix).toFixed(3)})`;
              ctx.lineWidth = 3.2 * cr.scale;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(cx, cy + 4);
              ctx.quadraticCurveTo(cx + frac * 14, cy - 14 * cr.scale, tipX, tipY);
              ctx.stroke();

              // Bioluminescent polyp tip
              ctx.fillStyle = `hsla(${hBase - 12}, 98%, 76%, ${lerp(0.45, 0.9, darkMix).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(tipX, tipY, 2.6 * cr.scale, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // 6E. Multi-Jointed Swaying Giant Kelp (reacting to currents + cursor sweep!)
        for (let i = 0; i < kelps.length; i++) {
          const kp = kelps[i];
          const baseX = kp.xRatio * width;
          const baseY = floorYAt(baseX) + 8;
          const segH = kp.height / kp.segments;
          const pts: { x: number; y: number }[] = [{ x: baseX, y: baseY }];

          const ptrDist = Math.hypot(baseX - pointer.x, baseY - kp.height * 0.5 - pointer.y);
          const ptrPush =
            ptrDist < 220
              ? (1 - ptrDist / 220) * (baseX > pointer.x ? 1 : -1) * (24 + pointer.speed * 0.65)
              : 0;

          for (let s = 1; s <= kp.segments; s++) {
            const frac = s / kp.segments;
            const sway =
              Math.sin(time * 1.65 - frac * 3.1 + kp.phase) * (10 + frac * 22) +
              ptrPush * frac * frac;
            pts.push({
              x: baseX + sway,
              y: baseY - s * segH,
            });
          }

          // Stem
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let s = 1; s < pts.length; s++) {
            ctx.lineTo(pts[s].x, pts[s].y);
          }
          ctx.strokeStyle = `hsla(${kp.hue}, 78%, ${lerp(36, 48, darkMix)}%, 0.78)`;
          ctx.lineWidth = kp.thickness;
          ctx.lineCap = 'round';
          ctx.stroke();

          // Alternating teardrop kelp blades
          if (kp.hasLeaves) {
            for (let s = 2; s < pts.length; s++) {
              const p = pts[s];
              const side = s % 2 === 0 ? 1 : -1;
              const bladeLen = 14 + (1 - s / pts.length) * 12;
              const bladeAngle = side * 0.65 + Math.sin(time * 2.1 + kp.phase + s) * 0.25;
              ctx.save();
              ctx.translate(p.x, p.y);
              ctx.rotate(bladeAngle);
              ctx.fillStyle = `hsla(${kp.hue + 8}, 86%, ${lerp(44, 58, darkMix)}%, ${lerp(0.55, 0.76, darkMix).toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(0, 0);
              ctx.quadraticCurveTo(side * bladeLen * 0.55, -5.5, side * bladeLen, 0);
              ctx.quadraticCurveTo(side * bladeLen * 0.55, 5.5, 0, 0);
              ctx.fill();
              ctx.restore();
            }
          }
        }
        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 7. Expanding Ocean Click Splash Ripples
      // ------------------------------------------------------------------
      for (let r = ripples.length - 1; r >= 0; r--) {
        const rp = ripples[r];
        rp.radius += 5.5;
        rp.alpha *= 0.962;
        if (rp.alpha < 0.02 || rp.radius > rp.maxRadius) {
          ripples.splice(r, 1);
          continue;
        }
        ctx.save();
        ctx.strokeStyle = `rgba(${Math.round(lerp(14, 34, darkMix))}, ${Math.round(lerp(165, 211, darkMix))}, ${Math.round(lerp(233, 238, darkMix))}, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${(rp.alpha * 0.65).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius * 0.78, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 8. Hydrodynamic Pointer Caustic Glow
      // ------------------------------------------------------------------
      const glowRadius = 260 + pointer.speed * 2.5;
      const glowGrad = ctx.createRadialGradient(pointer.x, pointer.y, 6, pointer.x, pointer.y, glowRadius);
      glowGrad.addColorStop(0, `rgba(${Math.round(lerp(14, 34, darkMix))}, ${Math.round(lerp(165, 211, darkMix))}, 238, ${lerp(0.22, 0.30, darkMix).toFixed(3)})`);
      glowGrad.addColorStop(0.45, `rgba(56, 189, 248, ${lerp(0.11, 0.14, darkMix).toFixed(3)})`);
      glowGrad.addColorStop(0.78, 'rgba(99, 102, 241, 0.06)');
      glowGrad.addColorStop(1, 'rgba(3, 11, 23, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // ------------------------------------------------------------------
      // 9. Flying Physics Entities (Bubbles, Crystals, Plankton Orbs + Trails)
      // ------------------------------------------------------------------
      for (let i = 0; i < entities.length; i++) {
        const p = entities[i];
        const streamAngle =
          Math.sin(p.x * 0.0038 + time * 0.95) * 0.85 +
          Math.cos(p.y * 0.0052 - time * 0.75) * 0.75;

        p.vx += Math.cos(streamAngle) * 0.044 + 0.02;
        p.vy += Math.sin(streamAngle) * 0.038 + (p.kind === 'bubble' ? -0.055 : 0);

        const dx = pointer.x - p.x;
        const dy = pointer.y - p.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < 105000 && distSq > 16) {
          const dist = Math.sqrt(distSq);
          const force = (1 - dist / 324) * (0.34 + pointer.speed * 0.008);
          p.vx += (dx / dist) * force * 0.55 - (dy / dist) * force * 0.62;
          p.vy += (dy / dist) * force * 0.55 + (dx / dist) * force * 0.62;
        }

        p.vx *= 0.962;
        p.vy *= 0.962;
        p.x += p.vx;
        p.y += p.vy - diveVelocity * 28 * p.depthLayer;
        p.angle += p.spin + Math.hypot(p.vx, p.vy) * 0.015;

        if (p.x < -25) {
          p.x = width + 25;
          p.trail.length = 0;
        } else if (p.x > width + 25) {
          p.x = -25;
          p.trail.length = 0;
        }
        if (p.y < -25) {
          p.y = height + 25;
          p.trail.length = 0;
        } else if (p.y > height + 25) {
          p.y = -25;
          p.trail.length = 0;
        }

        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 8) p.trail.shift();

        if (p.kind !== 'bubble' && p.trail.length > 1) {
          ctx.beginPath();
          ctx.moveTo(p.trail[0].x, p.trail[0].y);
          for (let t = 1; t < p.trail.length; t++) {
            ctx.lineTo(p.trail[t].x, p.trail[t].y);
          }
          ctx.strokeStyle = `hsla(${p.hue}, 92%, ${p.lightness}%, ${(p.alpha * 0.36).toFixed(3)})`;
          ctx.lineWidth = p.kind === 'crystal' ? 1.4 : p.radius * 0.68;
          ctx.stroke();
        }

        const pulse = Math.sin(time * 3.2 + p.phase) * 0.4;
        if (p.kind === 'bubble') {
          const r = Math.max(1.2, p.radius + pulse * 0.25);
          ctx.strokeStyle = `rgba(186, 230, 253, ${(p.alpha * lerp(0.75, 0.9, darkMix)).toFixed(2)})`;
          ctx.lineWidth = 0.95;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.stroke();
          // Tiny specular bubble glint
          ctx.fillStyle = `rgba(255, 255, 255, ${(p.alpha * 0.85).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p.x - r * 0.32, p.y - r * 0.32, Math.max(0.55, r * 0.28), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'crystal') {
          const r = p.radius + pulse * 0.55;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = `hsla(${p.hue}, 94%, ${p.lightness + 6}%, ${p.alpha})`;
          ctx.strokeStyle = `rgba(255, 255, 255, ${(p.alpha * 0.82).toFixed(2)})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(0, -r * 1.45);
          ctx.lineTo(r * 0.82, 0);
          ctx.lineTo(0, r * 1.45);
          ctx.lineTo(-r * 0.82, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else {
          const r = Math.max(0.8, p.radius + pulse * 0.45);
          const orbAlpha = p.alpha * lerp(1, 1.32, darkMix * 0.6 + smoothDepth * 0.4);
          ctx.fillStyle = `hsla(${p.hue}, 95%, ${lerp(p.lightness, 70, darkMix)}%, ${Math.min(1, orbAlpha).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();

          if (p.radius > 2.4) {
            ctx.fillStyle = `hsla(${p.hue - 10}, 100%, 74%, ${(orbAlpha * 0.32).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // ------------------------------------------------------------------
      // 10. Luminous Spatial Hydro-Mesh Links
      // ------------------------------------------------------------------
      const maxLinkSq = 94 * 94;
      ctx.lineWidth = 0.85;
      for (let i = 0; i < entities.length; i++) {
        const a = entities[i];
        if (a.kind === 'bubble') continue;

        const pdx = a.x - pointer.x;
        const pdy = a.y - pointer.y;
        const pdSq = pdx * pdx + pdy * pdy;
        if (pdSq < 20000) {
          const ps = 1 - Math.sqrt(pdSq) / 141;
          ctx.strokeStyle = `rgba(${Math.round(lerp(14, 34, darkMix))}, ${Math.round(lerp(165, 211, darkMix))}, 238, ${(ps * 0.34).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(pointer.x, pointer.y);
          ctx.stroke();
        }

        let linksForA = 0;
        for (let j = i + 1; j < entities.length; j++) {
          const b = entities[j];
          if (b.kind === 'bubble') continue;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < maxLinkSq) {
            const strength = 1 - Math.sqrt(dSq) / 94;
            ctx.strokeStyle = `rgba(${Math.round(lerp(37, 56, darkMix))}, ${Math.round(lerp(99, 189, darkMix))}, 248, ${(strength * 0.20).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            linksForA++;
            if (linksForA >= 3) break;
          }
        }
      }

      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('b1m-theme-burst', handleThemeBurst);
    };
  }, [active]);

  if (!active) return null;

  return (
    <>
      <svg
        aria-hidden="true"
        style={{ position: 'fixed', width: 0, height: 0, pointerEvents: 'none' }}
      >
        <defs>
          <filter id="ultra-liquid-refract" x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence
              ref={turbRef}
              type="fractalNoise"
              baseFrequency="0.011 0.015"
              numOctaves="3"
              seed="7"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="16"
              xChannelSelector="R"
              yChannelSelector="G"
              result="displaced"
            />
            <feGaussianBlur in="displaced" stdDeviation="0.35" />
          </filter>
        </defs>
      </svg>

      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-0"
      />
    </>
  );
};
