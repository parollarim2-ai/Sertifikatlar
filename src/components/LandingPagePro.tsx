import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  FolderArchive,
  GraduationCap,
  Layers,
  Lock,
  Moon,
  Search,
  Send,
  Sparkles,
  Sun,
} from 'lucide-react';
import { triggerThemeTransition } from '../utils/themeTransition';

interface LandingPageProProps {
  onEnterPortal: (track?: 'ai' | 'developer') => void;
  onOpenAdminLogin: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: (next: 'light' | 'dark', event?: React.MouseEvent<HTMLButtonElement>) => void;
}

type LandingTheme = 'light' | 'dark';
type DockFeatureTab = 'telegram' | 'sheets' | 'bundle' | 'search';

interface AuroraOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rgbLight: string;
  rgbDark: string;
  phase: number;
}

interface RippleWave {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

const THEME_STORAGE_KEY = 'b1m_landing_theme_v3';

const DEMO_SAMPLE_STUDENTS = [
  {
    index: 1,
    fullName: 'Aliyev Sardorbek Jamshid o‘g‘li',
    birthDate: '12.04.2009',
    series: 'I-TN',
    number: '0418290',
    date: '14.02.2026',
    link: 'https://coursera.org/verify/DEMO-01',
  },
  {
    index: 2,
    fullName: 'Karimova Madina Rustam qizi',
    birthDate: '27.08.2009',
    series: 'AD',
    number: '3920145',
    date: '16.02.2026',
    link: 'https://coursera.org/verify/DEMO-02',
  },
  {
    index: 3,
    fullName: 'Tursunova Dilnoza Bahodir qizi',
    birthDate: '05.11.2009',
    series: 'I-TN',
    number: '0783412',
    date: '19.02.2026',
    link: 'https://coursera.org/verify/DEMO-03',
  },
];

/**
 * Pro Max Liquid Aurora & Optical Caustics Backdrop (Zero Cosmos / Zero Space).
 * Engineered for smooth 60fps within strict laptop/phone CPU & RAM budgets:
 * - Pre-allocated object pools (zero GC allocation per frame)
 * - DPR capped at 1.5, pauses on hidden tab, auto-throttles if frame time spikes
 */
const ProMaxLiquidCanvas: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const pointer = {
      x: width * 0.55,
      y: height * 0.35,
      tx: width * 0.55,
      ty: height * 0.35,
    };

    const orbs: AuroraOrb[] = [
      {
        x: width * 0.2,
        y: height * 0.25,
        vx: 0.28,
        vy: 0.16,
        radius: Math.max(width, height) * 0.36,
        rgbLight: '37, 99, 235',
        rgbDark: '37, 99, 235',
        phase: 0,
      },
      {
        x: width * 0.78,
        y: height * 0.22,
        vx: -0.22,
        vy: 0.2,
        radius: Math.max(width, height) * 0.34,
        rgbLight: '14, 165, 233',
        rgbDark: '56, 189, 248',
        phase: 1.8,
      },
      {
        x: width * 0.65,
        y: height * 0.78,
        vx: -0.24,
        vy: -0.18,
        radius: Math.max(width, height) * 0.35,
        rgbLight: '99, 102, 241',
        rgbDark: '129, 140, 248',
        phase: 3.4,
      },
      {
        x: width * 0.24,
        y: height * 0.76,
        vx: 0.19,
        vy: -0.21,
        radius: Math.max(width, height) * 0.3,
        rgbLight: '56, 189, 248',
        rgbDark: '14, 165, 233',
        phase: 4.9,
      },
    ];

    const ripples: RippleWave[] = Array.from({ length: 6 }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 0,
      maxRadius: 280,
      alpha: 0,
    }));
    let rippleCursor = 0;

    const onPointerMove = (e: PointerEvent) => {
      pointer.tx = e.clientX;
      pointer.ty = e.clientY;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (prefersReduced) return;
      const r = ripples[rippleCursor];
      rippleCursor = (rippleCursor + 1) % ripples.length;
      r.active = true;
      r.x = e.clientX;
      r.y = e.clientY;
      r.radius = 12;
      r.maxRadius = 290;
      r.alpha = 0.28;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    let rafId = 0;
    let time = 0;
    let lastTs = performance.now();
    let slowFrames = 0;
    let ecoMode = false;

    const silkCurves = [
      { baseY: 0.24, amp: 46, freq: 0.003, speed: 1.05, rgb: '37, 99, 235' },
      { baseY: 0.48, amp: 54, freq: 0.0024, speed: -0.82, rgb: '56, 189, 248' },
      { baseY: 0.72, amp: 40, freq: 0.0033, speed: 0.72, rgb: '99, 102, 241' },
    ];

    const renderFrame = (now: number) => {
      if (document.visibilityState === 'hidden') {
        lastTs = now;
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const delta = now - lastTs;
      lastTs = now;

      if (delta > 32) {
        slowFrames += 1;
        if (slowFrames > 14) ecoMode = true;
      } else if (slowFrames > 0) {
        slowFrames -= 1;
      }

      time += 0.009;
      pointer.x += (pointer.tx - pointer.x) * 0.07;
      pointer.y += (pointer.ty - pointer.y) * 0.07;

      const dark = isDarkRef.current;
      ctx.clearRect(0, 0, width, height);

      // 1. Soft Ambient Aurora Mesh Orbs
      const orbCount = ecoMode ? 2 : orbs.length;
      for (let i = 0; i < orbCount; i++) {
        const o = orbs[i];
        if (!prefersReduced) {
          o.x += o.vx + Math.sin(time + o.phase) * 0.35;
          o.y += o.vy + Math.cos(time * 0.85 + o.phase) * 0.3;
          if (o.x < -width * 0.2 || o.x > width * 1.2) o.vx *= -1;
          if (o.y < -height * 0.2 || o.y > height * 1.2) o.vy *= -1;
        }
        const rgb = dark ? o.rgbDark : o.rgbLight;
        const alpha = dark ? 0.16 : 0.095;
        const grad = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.radius);
        grad.addColorStop(0, `rgba(${rgb}, ${alpha})`);
        grad.addColorStop(0.55, `rgba(${rgb}, ${(alpha * 0.4).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      // 2. Interactive Pointer Optical Lens Glow
      const lens = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 340);
      if (dark) {
        lens.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
        lens.addColorStop(0.5, 'rgba(37, 99, 235, 0.07)');
        lens.addColorStop(1, 'rgba(4, 8, 20, 0)');
      } else {
        lens.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
        lens.addColorStop(0.5, 'rgba(37, 99, 235, 0.05)');
        lens.addColorStop(1, 'rgba(244, 247, 251, 0)');
      }
      ctx.fillStyle = lens;
      ctx.fillRect(0, 0, width, height);

      // 3. Flowing Liquid-Glass Optical Ribbons responding to cursor
      const activeRibbons = ecoMode ? 2 : silkCurves.length;
      const stepX = ecoMode ? 76 : 46;
      for (let r = 0; r < activeRibbons; r++) {
        const sc = silkCurves[r];
        const yCenter = height * sc.baseY;
        ctx.beginPath();
        for (let x = -stepX; x <= width + stepX; x += stepX) {
          const dx = x - pointer.x;
          const dy = yCenter - pointer.y;
          const dist = Math.hypot(dx, dy);
          const bend = dist < 300 ? ((300 - dist) / 300) * (dy > 0 ? 30 : -30) : 0;
          const y =
            yCenter +
            Math.sin(x * sc.freq + time * sc.speed + r * 1.2) * sc.amp +
            Math.cos(x * sc.freq * 0.55 - time * 0.65) * (sc.amp * 0.42) +
            bend;
          if (x === -stepX) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(${sc.rgb}, ${dark ? 0.2 : 0.1})`;
        ctx.lineWidth = dark ? 2.4 : 2.0;
        ctx.stroke();
      }

      // 4. Water-Ripple Click Shockwaves
      for (let i = 0; i < ripples.length; i++) {
        const rp = ripples[i];
        if (!rp.active) continue;
        rp.radius += 4.6;
        rp.alpha *= 0.942;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.strokeStyle = dark
          ? `rgba(56, 189, 248, ${rp.alpha.toFixed(3)})`
          : `rgba(37, 99, 235, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        if (rp.alpha < 0.015 || rp.radius >= rp.maxRadius) {
          rp.active = false;
        }
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0"
    />
  );
};

/**
 * Scroll-triggered smooth compositor entrance (`transform` + `opacity`).
 */
const RevealBlock: React.FC<{ children: React.ReactNode; className?: string; delayMs?: number; id?: string }> = ({
  children,
  className = '',
  delayMs = 0,
  id,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            setShown(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      id={id}
      ref={ref}
      style={{
        transitionProperty: 'transform, opacity',
        transitionDuration: '560ms',
        transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
        transitionDelay: `${delayMs}ms`,
        transform: shown ? 'translateY(0px) scale(1)' : 'translateY(18px) scale(0.985)',
        opacity: shown ? 1 : 0,
      }}
      className={className}
    >
      {children}
    </div>
  );
};

/**
 * Pro Max Specular Glass Card: illuminates cursor spot directly via CSS custom props (zero re-renders).
 */
const SpotlightGlassCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const cardRef = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty('--spot-x', `${x}px`);
    el.style.setProperty('--spot-y', `${y}px`);
    el.style.setProperty('--spot-op', '1');
  };

  const handlePointerLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--spot-op', '0');
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative overflow-hidden group ${className}`}
    >
      <div
        aria-hidden="true"
        style={{
          opacity: 'var(--spot-op, 0)',
          background:
            'radial-gradient(280px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(56, 189, 248, 0.16), transparent 68%)',
        }}
        className="absolute inset-0 pointer-events-none transition-opacity duration-300"
      />
      <div className="relative z-10 h-full flex flex-col justify-between">{children}</div>
    </div>
  );
};

export const LandingPagePro: React.FC<LandingPageProProps> = ({
  onEnterPortal,
  onOpenAdminLogin,
  theme: externalTheme,
  onToggleTheme,
}) => {
  const [internalTheme, setInternalTheme] = useState<LandingTheme>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {}
    return 'light';
  });

  const theme: LandingTheme = externalTheme ?? internalTheme;

  const setTheme = (next: LandingTheme, event?: React.MouseEvent<HTMLButtonElement>) => {
    if (next === theme) return;
    if (onToggleTheme) {
      onToggleTheme(next, event);
    } else {
      triggerThemeTransition({
        nextTheme: next,
        currentTheme: theme,
        graphicsTier: 'medium',
        event,
        applyTheme: setInternalTheme,
      });
    }
  };

  useEffect(() => {
    if (externalTheme) return;
    const root = document.documentElement;
    if (internalTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, internalTheme);
    } catch {}
  }, [internalTheme, externalTheme]);

  // Scroll reading progress line
  const [scrollProgress, setScrollProgress] = useState(0);
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const doc = document.documentElement;
        const max = Math.max(1, doc.scrollHeight - window.innerHeight);
        setScrollProgress(Math.min(1, Math.max(0, window.scrollY / max)));
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Interactive 3D Certificate Card Tilt
  const [certTilt, setCertTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const [specimenTrack, setSpecimenTrack] = useState<'ai' | 'developer'>('ai');
  const [specimenAccepted, setSpecimenAccepted] = useState(false);

  // Interactive Teacher Power Dock
  const [activeTab, setActiveTab] = useState<DockFeatureTab>('telegram');
  const [copiedDemo, setCopiedDemo] = useState(false);
  const [demoQuery, setDemoQuery] = useState('');

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setCertTilt({
      rx: (0.5 - py) * 12,
      ry: (px - 0.5) * 14,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
    });
  };

  const resetCardTilt = () => {
    setCertTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
  };

  const previewOutput = (() => {
    if (activeTab === 'telegram') {
      return [
        'Sinf: Namuna guruh',
        'Tayyor sertifikatlar: 3 ta',
        '',
        ...DEMO_SAMPLE_STUDENTS.map(
          (s) => `${s.index}. ${s.fullName} — ${s.date}\n   ${s.link}`
        ),
      ].join('\n');
    }
    if (activeTab === 'sheets') {
      return DEMO_SAMPLE_STUDENTS.map((s) =>
        [
          s.index,
          "O'quvchi",
          s.fullName,
          s.birthDate,
          s.series,
          s.number,
          'ustoz@maktab.uz',
          '+998901234567',
          'Namuna maktab',
          '02.02.2026',
          s.date,
          s.link,
        ].join('\t')
      ).join('\n');
    }
    if (activeTab === 'bundle') {
      return [
        'Sinf_Sertifikatlari.pdf   — Barcha sertifikatlar bitta tayyor PDF faylda',
        'Sinf_Arxivi.zip           — Har bir o‘quvchi uchun alohida saralangan fayl',
      ].join('\n');
    }
    const filteredDemo = DEMO_SAMPLE_STUDENTS.filter((s) =>
      demoQuery.trim() ? s.fullName.toLowerCase().includes(demoQuery.trim().toLowerCase()) : true
    );
    return filteredDemo.length > 0
      ? filteredDemo.map((s) => `${s.index}. ${s.fullName}  —  ${s.date}`).join('\n')
      : 'Qidiruv bo‘yicha natija topilmadi.';
  })();

  const handleCopyDemo = async () => {
    try {
      await navigator.clipboard.writeText(previewOutput);
    } catch {}
    setCopiedDemo(true);
    setTimeout(() => setCopiedDemo(false), 2000);
  };

  const dockTabs: { id: DockFeatureTab; label: string; title: string; desc: string; icon: React.ReactNode }[] = [
    {
      id: 'telegram',
      label: 'Telegram',
      title: 'Telegram guruhga bir zumda yuboring',
      desc: 'Sinfdagi barcha tayyor sertifikatlar va havolalar bitta chiroyli xabar ko‘rinishida nusxalanadi.',
      icon: <Send className="w-4 h-4" />,
    },
    {
      id: 'sheets',
      label: 'Google Sheets',
      title: 'Jadvalga bir bosishda joylashtiring',
      desc: 'Ma’lumotlar Google Sheets ustunlariga mos tartibda tayyorlanadi — shunchaki Ctrl+V bosing.',
      icon: <FileSpreadsheet className="w-4 h-4" />,
    },
    {
      id: 'bundle',
      label: 'PDF / ZIP',
      title: 'Barchasini bitta hujjatda yuklab oling',
      desc: 'Har bir o‘quvchini alohida yuklamasdan, butun sinfni umumiy PDF yoki ZIP shaklida saqlang.',
      icon: <FolderArchive className="w-4 h-4" />,
    },
    {
      id: 'search',
      label: 'Tez qidiruv',
      title: 'Kerakli o‘quvchini soniyada toping',
      desc: 'Ism-familiya yoki holat bo‘yicha filtrlash orqali istalgan sertifikat darhol chiqib keladi.',
      icon: <Search className="w-4 h-4" />,
    },
  ];

  const currentTabMeta = dockTabs.find((t) => t.id === activeTab) || dockTabs[0];

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#040814] text-slate-900 dark:text-slate-100 font-body relative flex flex-col overflow-x-hidden transition-colors duration-300">
      {/* Pro Max Liquid Silk & Optical Caustics Backdrop */}
      <ProMaxLiquidCanvas isDark={theme === 'dark'} />

      {/* Strict 3-Zone Top Navigation Bar (Sapphire Apple Glass) */}
      <header className="sticky top-0 z-40 h-16 bg-white/80 dark:bg-[#080F20]/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/10 transition-colors duration-300">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Clean single-line brand wordmark */}
          <a
            href="#top"
            className="flex items-center gap-2.5 text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0"
          >
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shadow-sm shadow-blue-500/25 shrink-0">
              <GraduationCap className="w-4 h-4" />
            </span>
            <span className="font-display font-bold text-base sm:text-lg tracking-tight">
              Bir Million Dasturchi
            </span>
          </a>

          {/* Zone 2: 4 clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#namuna" className="hover:text-blue-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0">
              Namuna
            </a>
            <a href="#imkoniyatlar" className="hover:text-blue-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0">
              Imkoniyatlar
            </a>
            <a href="#qulaylik" className="hover:text-blue-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0">
              Qulaylik
            </a>
            <a href="#yonalishlar" className="hover:text-blue-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0">
              Yo‘nalishlar
            </a>
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onEnterPortal()}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm shadow-blue-600/25 transition-all duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Portalga kirish</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scroll progress hairline */}
        <div
          aria-hidden="true"
          style={{ transform: `scaleX(${scrollProgress})`, transformOrigin: 'left' }}
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-blue-600 via-sky-400 to-indigo-500 pointer-events-none"
        />
      </header>

      <main id="top" className="flex-1 relative z-10">
        {/* HERO SECTION: APPLE PRO LIQUID-GLASS SPLIT + 3D HOLOGRAPHIC SHOWCASE */}
        <section className="pt-8 pb-16 sm:pt-12 sm:pb-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            {/* Hero top bar: Kicker + Yorug' / Tungi Rejim Switch */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-10 pb-4 border-b border-slate-200/75 dark:border-white/10">
              <p className="text-xs font-semibold text-blue-600 dark:text-sky-400 tracking-wide">
                Ustozlar uchun sertifikatlarni qabul qilish makoni
              </p>

              <div
                role="group"
                aria-label="Mavzu rejimi"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/80 dark:bg-[#0C1528]/90 backdrop-blur-md border border-slate-200/90 dark:border-white/10 shadow-xs"
              >
                <button
                  type="button"
                  onClick={(e) => setTheme('light', e)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    theme === 'light'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Yorug‘</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => setTheme('dark', e)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    theme === 'dark'
                      ? 'bg-sky-500 text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Tungi</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              {/* Left Copy */}
              <RevealBlock className="lg:col-span-6 flex flex-col justify-center">
                <h1
                  className="font-display font-extrabold text-slate-900 dark:text-white tracking-[-0.035em] leading-[1.05] mb-5"
                  style={{ fontSize: 'clamp(2.3rem, 4.1vw, 3.7rem)', textWrap: 'balance' }}
                >
                  Ustozlar uchun yaratilgan{' '}
                  <span className="bg-gradient-to-r from-blue-600 via-sky-500 to-indigo-600 dark:from-sky-400 dark:via-blue-400 dark:to-indigo-400 bg-clip-text text-transparent">
                    Pro Max
                  </span>{' '}
                  sertifikat makoni.
                </h1>

                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
                  Tayyor sertifikatlar tartib bilan jamlanadi — siz esa hech qanday ovoragarchiliksiz sinfingizni ochib, Telegram, Google Sheets yoki PDF/ZIP ko‘rinishida bir zumda qabul qilib olasiz.
                </p>

                <div className="flex flex-wrap items-center gap-5">
                  <button
                    type="button"
                    onClick={() => onEnterPortal()}
                    className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-sm sm:text-base font-semibold inline-flex items-center gap-2.5 shadow-md shadow-blue-600/25 transition-all duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer"
                  >
                    <span>Ustoz paneliga kirish</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenAdminLogin}
                    className="px-4 py-3 rounded-xl bg-white/80 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 border border-slate-200/90 dark:border-white/10 text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 backdrop-blur-md transition-all cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                    <span>Boshqaruv kirishi</span>
                  </button>
                </div>
              </RevealBlock>

              {/* Right Interactive 3D Specimen Certificate Glass Atelier */}
              <RevealBlock delayMs={80} id="namuna" className="lg:col-span-6">
                <SpotlightGlassCard className="h-full rounded-2xl bg-white/80 dark:bg-[#0B1325]/80 backdrop-blur-2xl border border-white/90 dark:border-white/12 p-6 sm:p-7 shadow-lg shadow-blue-950/5 dark:shadow-black/40">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Interaktiv namuna sertifikat
                      </span>
                      <div className="inline-flex border border-slate-200/90 dark:border-white/10 rounded-lg p-0.5 bg-slate-100/80 dark:bg-[#060B18]/80 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setSpecimenTrack('ai');
                            setSpecimenAccepted(false);
                          }}
                          className={`px-3 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                            specimenTrack === 'ai'
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          1M Promter
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSpecimenTrack('developer');
                            setSpecimenAccepted(false);
                          }}
                          className={`px-3 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                            specimenTrack === 'developer'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          5M AI
                        </button>
                      </div>
                    </div>

                    {/* 3D Tilt Holographic Certificate Card */}
                    <div
                      onPointerMove={handleCardPointerMove}
                      onPointerLeave={resetCardTilt}
                      style={{
                        transform: `perspective(1000px) rotateX(${certTilt.rx}deg) rotateY(${certTilt.ry}deg)`,
                        transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                      className="relative rounded-2xl border border-blue-200/80 dark:border-sky-400/25 bg-gradient-to-br from-white via-sky-50/75 to-indigo-50/70 dark:from-[#121F3B] dark:via-[#0D162B] dark:to-[#111936] p-6 overflow-hidden select-none shadow-md shadow-blue-900/10 dark:shadow-black/50"
                    >
                      {/* Animated holographic foil sweep */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/80 dark:via-sky-300/20 to-transparent pointer-events-none animate-foil-sweep"
                      />
                      {/* Specular mouse glare */}
                      <div
                        aria-hidden="true"
                        style={{
                          background: `radial-gradient(240px circle at ${certTilt.gx}% ${certTilt.gy}%, rgba(56,189,248,0.22), transparent 65%)`,
                        }}
                        className="absolute inset-0 pointer-events-none"
                      />

                      <div className="relative z-10">
                        <div className="flex items-start justify-between gap-4 mb-6">
                          <div>
                            <p className="text-xs font-semibold text-blue-600 dark:text-sky-400">
                              {specimenTrack === 'ai'
                                ? 'Bir Million Promter · Namuna'
                                : 'Besh Million AI Yetakchilari · Namuna'}
                            </p>
                            <h2 className="font-display font-bold text-xl text-slate-900 dark:text-white mt-1">
                              Karimova Madina Rustam qizi
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              Namuna o‘quvchi · Sertifikat tayyor
                            </p>
                          </div>

                          <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shadow-sm shadow-blue-500/30 shrink-0 animate-gentle-float">
                            <Award className="w-5 h-5" />
                          </span>
                        </div>

                        <div className="pt-4 border-t border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 text-xs">
                          <span className="font-mono-tech text-slate-600 dark:text-slate-300">
                            Namuna ID: 2026-UZ-01
                          </span>
                          <span
                            className={`font-semibold inline-flex items-center gap-1.5 transition-transform duration-200 ${
                              specimenAccepted
                                ? 'text-emerald-600 dark:text-emerald-400 scale-105'
                                : 'text-blue-600 dark:text-sky-400'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{specimenAccepted ? 'Qabul qilindi' : 'Yuklab olishga tayyor'}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Kursorni karta ustida yuriting — 3D effektini his eting
                    </p>
                    <button
                      type="button"
                      onClick={() => setSpecimenAccepted((prev) => !prev)}
                      className="px-4 py-2 rounded-xl bg-white dark:bg-white/10 border border-slate-200 dark:border-white/15 hover:border-blue-500 dark:hover:border-sky-400 text-xs font-semibold text-slate-800 dark:text-white inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                      <span>{specimenAccepted ? 'Qayta sinash' : 'Qabul qilib ko‘rish'}</span>
                    </button>
                  </div>
                </SpotlightGlassCard>
              </RevealBlock>
            </div>
          </div>
        </section>

        {/* SECTION 1: USTOZ PANELI KUCHI — INTERAKTIV LIQUID GLASS SAHNA */}
        <section id="imkoniyatlar" className="py-12 sm:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <RevealBlock className="bg-white/80 dark:bg-[#0B1325]/80 backdrop-blur-2xl border border-white/90 dark:border-white/12 rounded-3xl p-6 sm:p-9 shadow-lg shadow-blue-950/5 dark:shadow-black/40 transition-colors duration-300">
              <div className="flex flex-wrap items-end justify-between gap-6 mb-8">
                <div>
                  <p className="text-xs font-semibold text-blue-600 dark:text-sky-400 mb-1.5">
                    Ustoz Panelining To‘liq Kuchi
                  </p>
                  <h2
                    className="font-display font-bold text-slate-900 dark:text-white tracking-[-0.02em]"
                    style={{ fontSize: 'clamp(1.6rem, 2.7vw, 2.25rem)', textWrap: 'balance' }}
                  >
                    Hech kim qiynalmaydi — hamma amal bir bosishda bajariladi
                  </h2>
                </div>

                {/* 4 Interactive Dock Switches */}
                <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100/90 dark:bg-[#060B18]/80 border border-slate-200/80 dark:border-white/10">
                  {dockTabs.map((t) => {
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-gradient-to-r from-blue-600 to-sky-500 text-white shadow-sm shadow-blue-500/25'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {t.icon}
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                {/* Left Live Interactive Playground */}
                <div className="lg:col-span-7 flex flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                      <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                        {currentTabMeta.title}
                      </h3>

                      {activeTab !== 'search' && (
                        <button
                          type="button"
                          onClick={handleCopyDemo}
                          className="px-3.5 py-1.5 rounded-lg bg-white dark:bg-white/10 border border-slate-200 dark:border-white/15 hover:border-blue-500 dark:hover:border-sky-400 text-xs font-semibold text-slate-800 dark:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          {copiedDemo ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span className="text-emerald-700 dark:text-emerald-400">Nusxalandi</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                              <span>Namunani nusxalash</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
                      {currentTabMeta.desc}
                    </p>

                    {activeTab === 'search' && (
                      <div className="relative mb-3">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={demoQuery}
                          onChange={(e) => setDemoQuery(e.target.value)}
                          placeholder="Namuna ro‘yxatdan ism yozib sinab ko‘ring..."
                          className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-white/15 rounded-xl bg-white dark:bg-[#060B18] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
                        />
                      </div>
                    )}

                    <div className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-[#0B1222] text-slate-100 p-5 overflow-x-auto shadow-inner">
                      <pre className="font-mono-tech text-xs leading-relaxed whitespace-pre text-sky-100">
                        {previewOutput}
                      </pre>
                    </div>
                  </div>
                </div>

                {/* Right: 3 Highlighted Teacher Superpowers (Zero School Secrets) */}
                <div className="lg:col-span-5 grid grid-cols-1 gap-4">
                  <SpotlightGlassCard className="rounded-2xl bg-slate-50/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 p-5">
                    <div>
                      <p className="font-display font-bold text-base text-slate-900 dark:text-white mb-1">
                        Telegram va Google Sheets tayyor holatda
                      </p>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        Har bir o‘quvchining ma’lumotlari va sertifikat havolasi adashmasdan bir zumda kerakli ko‘rinishda chiqadi.
                      </p>
                    </div>
                  </SpotlightGlassCard>

                  <SpotlightGlassCard className="rounded-2xl bg-slate-50/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 p-5">
                    <div>
                      <p className="font-display font-bold text-base text-slate-900 dark:text-white mb-1">
                        Hamma sertifikat bitta PDF yoki ZIPda
                      </p>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        Bittalab yuklab vaqt yo‘qotmaysiz — bir tugma bilan butun guruh sertifikatlarini saqlab olasiz.
                      </p>
                    </div>
                  </SpotlightGlassCard>

                  <SpotlightGlassCard className="rounded-2xl bg-slate-50/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 p-5">
                    <div>
                      <p className="font-display font-bold text-base text-slate-900 dark:text-white mb-1">
                        Telefon va kompyuterda birdek silliq
                      </p>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        Yengil va qulay interfeys tufayli istalgan ustoz birinchi kirishdayoq barchasini oson tushunadi.
                      </p>
                    </div>
                  </SpotlightGlassCard>
                </div>
              </div>
            </RevealBlock>
          </div>
        </section>

        {/* SECTION 2: NIMA UCHUN USTOZLAR QAYTA-QAYTA KIRISHNI YOQTIRADI */}
        <section id="qulaylik" className="py-10 sm:py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <RevealBlock className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <SpotlightGlassCard className="rounded-2xl bg-white/80 dark:bg-[#0B1325]/80 backdrop-blur-xl border border-white/90 dark:border-white/12 p-6 shadow-sm">
                <div>
                  <span className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200/70 dark:border-blue-400/25 text-blue-600 dark:text-sky-400 flex items-center justify-center mb-4">
                    <Layers className="w-5 h-5" />
                  </span>
                  <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white mb-2">
                    Tushunishga 3 soniya kifoya
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Murakkab menyular yo‘q: yo‘nalishni tanlaysiz, o‘z sinfingizni ochasiz va tayyor natijani olasiz.
                  </p>
                </div>
              </SpotlightGlassCard>

              <SpotlightGlassCard className="rounded-2xl bg-white/80 dark:bg-[#0B1325]/80 backdrop-blur-xl border border-white/90 dark:border-white/12 p-6 shadow-sm">
                <div>
                  <span className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/15 border border-sky-200/70 dark:border-sky-400/25 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-4">
                    <Copy className="w-5 h-5" />
                  </span>
                  <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white mb-2">
                    Nusxalash va ulashish zavqi
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Yarim soatlik jadval to‘ldirish yoki link terish ishi bitta tugmani bosishga qisqaradi.
                  </p>
                </div>
              </SpotlightGlassCard>

              <SpotlightGlassCard className="rounded-2xl bg-white/80 dark:bg-[#0B1325]/80 backdrop-blur-xl border border-white/90 dark:border-white/12 p-6 shadow-sm">
                <div>
                  <span className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-400/25 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
                    <Sparkles className="w-5 h-5" />
                  </span>
                  <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white mb-2">
                    Ko‘zni quvontiradigan dizayn
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Yorug‘ va tungi rejimlarda ham shaffof oyna uslubi bilan platformaning o‘zi kabi zamonaviy ishlaydi.
                  </p>
                </div>
              </SpotlightGlassCard>
            </RevealBlock>
          </div>
        </section>

        {/* SECTION 3: IKKI MILLIY YO'NALISHGA KIRISH */}
        <section id="yonalishlar" className="py-12 sm:py-18">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <RevealBlock className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <SpotlightGlassCard className="rounded-3xl bg-white/85 dark:bg-[#0B1325]/85 backdrop-blur-2xl border border-white/90 dark:border-white/12 p-7 sm:p-8 shadow-lg shadow-blue-950/5 dark:shadow-black/40">
                <div>
                  <p className="text-xs font-semibold text-blue-600 dark:text-sky-400 mb-2">
                    1-yo‘nalish
                  </p>
                  <h3 className="font-display font-bold text-2xl text-slate-900 dark:text-white mb-2">
                    Bir million promter
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-7">
                    Ushbu yo‘nalish bo‘yicha tayyor sertifikatlarni sinflar kesimida ko‘rish, nusxalash va yuklab olish uchun kiring.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onEnterPortal('ai')}
                  className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm shadow-blue-600/25 transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer"
                >
                  <span>1M Promter portaliga kirish</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </SpotlightGlassCard>

              <SpotlightGlassCard className="rounded-3xl bg-white/85 dark:bg-[#0B1325]/85 backdrop-blur-2xl border border-white/90 dark:border-white/12 p-7 sm:p-8 shadow-lg shadow-blue-950/5 dark:shadow-black/40">
                <div>
                  <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mb-2">
                    2-yo‘nalish
                  </p>
                  <h3 className="font-display font-bold text-2xl text-slate-900 dark:text-white mb-2">
                    Besh million AI yetakchilari
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-7">
                    Sun’iy intellekt dasturi bo‘yicha guruh va sinflarning tayyor sertifikatlarini bir joyda qabul qilib oling.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onEnterPortal('developer')}
                  className="w-full py-3.5 px-5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-200 text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer"
                >
                  <span>5M AI portaliga kirish</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </SpotlightGlassCard>
            </RevealBlock>
          </div>
        </section>
      </main>

      {/* Quiet Apple Pro Footer */}
      <footer className="relative z-10 bg-white/80 dark:bg-[#080F20]/80 backdrop-blur-xl border-t border-slate-200/80 dark:border-white/10 py-7 text-xs text-slate-600 dark:text-slate-400 transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 text-center sm:text-left">
            <span className="font-display font-bold text-slate-900 dark:text-white">
              Bir Million O‘zbek Dasturchilari
            </span>
            <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
            <span>Ustozlar uchun sertifikatlarni qulay qabul qilish portali</span>
          </div>

          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onEnterPortal()}
              className="text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-sky-400 font-medium cursor-pointer transition-colors"
            >
              Ustoz paneli
            </button>
            <button
              type="button"
              onClick={onOpenAdminLogin}
              className="text-slate-800 dark:text-slate-200 hover:text-blue-600 dark:hover:text-sky-400 font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
              <span>Boshqaruv</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
