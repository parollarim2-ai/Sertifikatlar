import React from 'react';
import { GraphicsTier } from '../types';
import { X, Zap, Gauge, Waves, Sparkles, Check, AlertTriangle, Sun, Moon } from 'lucide-react';

interface GraphicsSettingsModalProps {
  isOpen: boolean;
  currentTier: GraphicsTier;
  appTheme?: 'light' | 'dark';
  onToggleTheme?: (next: 'light' | 'dark', event?: React.MouseEvent<HTMLButtonElement>) => void;
  onSelectTier: (tier: GraphicsTier) => void;
  onClose: () => void;
}

const DARK_TIER_LABELS: Record<GraphicsTier, { name: string; desc: string }> = {
  lite: {
    name: 'Matte OLED Tungi',
    desc: 'Mutlaqo tiniq qora-kulrang fon, 0% blur va maksimal batareya tejamkorligi.',
  },
  medium: {
    name: 'Apple Obsidian Pro',
    desc: 'Chuqur shifer-ko‘k palitra, tiniq chiziqli kartochkalar va yuqori o‘qilish qulayligi.',
  },
  high: {
    name: 'Tungi Fizik Okean',
    desc: 'Chuqur dengiz tubi, nur sochuvchi biolyuminessent to‘lqinlar va shaffof muz-shisha.',
  },
  ultra: {
    name: 'Ultra 3D Kosmik Tun',
    desc: '3D Aurora va 8 000 yulduzlar ustidagi qora olmosli optik prizma shisha.',
  },
};

const TIERS: {
  id: GraphicsTier;
  title: string;
  badge: string;
  description: string;
  details: string[];
  accentClass: string;
  activeBg: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'lite',
    title: 'Yengil (Maksimal Tezlik)',
    badge: 'Kam RAM / Kuchsiz noutbuk',
    description: "Barcha og'ir GPU blur, soya va fon effektlari o'chiriladi — faqat mavzu almashish animatsiyasi qotishsiz 60fps ishlaydi.",
    details: [
      '0% GPU blur va minimal RAM sarfi',
      'Qidiruv va jadval darhol kechikishsiz ishlaydi',
      'Yengil rejimda ham silliq Tungi/Yorug‘ animatsiya',
    ],
    accentClass: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-700/60',
    activeBg: 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/40 ring-2 ring-emerald-500/25',
    icon: <Zap className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
  },
  {
    id: 'medium',
    title: "O'rtacha (Tavsiya Etiladi)",
    badge: 'Standart',
    description: "Toza va chiroyli Apple uslubidagi interfeys: GPU blur va doimiy fon effektlarisiz tez ishlaydi.",
    details: [
      'Barcha qurilmalarda qotishsiz va kam RAM sarfi',
      'GPU xiralashtirishsiz tiniq kartochka va tugmalar',
      'Kundalik tezkor ish uchun eng maqbul muvozanat',
    ],
    accentClass: 'text-blue-700 dark:text-sky-300 bg-blue-50 dark:bg-sky-950/70 border-blue-200 dark:border-sky-700/60',
    activeBg: 'border-blue-600 dark:border-sky-500 bg-blue-50/40 dark:bg-sky-950/40 ring-2 ring-blue-600/25',
    icon: <Gauge className="w-5 h-5 text-blue-600 dark:text-sky-400" />,
  },
  {
    id: 'high',
    title: 'Yuqori (Fizik Okean)',
    badge: 'Yarim Ultra · Silliq 60fps',
    description: "Kuchaytirilgan fizik dvigatel: 9 qatlamli dengiz to‘lqin oqimlari, 260 ta uchuvchi kristall va nurlar, shaffof suyuq shisha.",
    details: [
      '9 qatlamli kuchaytirilgan dengiz oqimi, yorug‘lik nurlari va klik to‘lqinlari',
      '260 ta aylanuvchi kristall va zarrachalar — kursor girdobi bilan',
      "WebGL2 og'irligisiz Ultra kayfiyatini beradi (o'rta noutbuk va telefonlarga mos)",
    ],
    accentClass: 'text-sky-700 dark:text-cyan-300 bg-sky-50 dark:bg-cyan-950/70 border-sky-200 dark:border-cyan-700/60',
    activeBg: 'border-sky-600 dark:border-cyan-500 bg-sky-50/50 dark:bg-cyan-950/40 ring-2 ring-sky-600/25',
    icon: <Waves className="w-5 h-5 text-sky-600 dark:text-cyan-400" />,
  },
  {
    id: 'ultra',
    title: 'Ultra 3D WebGL2 Grafika',
    badge: 'Ekstremal GPU Kuchi (10x)',
    description: "To'liq Three.js WebGL2 3D dvigatel: 7-oktavli GLSL Raymarched Aurora, 8 000 ta GPU zarrachalar quyuni, 3D Kristall Giroskop va UnrealBloom.",
    details: [
      '7-oktavli FBM Volumetric Aurora + Voronoi kaustik GLSL shader',
      '8 000 ta GPU Curl-Noise zarrachalari va 64 ta 3D nur sochuvchi kristallar',
      'UnrealBloom, xromatik aberratsiya, chuqur optik shisha va prizmatik chegara',
    ],
    accentClass: 'text-purple-700 dark:text-violet-300 bg-purple-50 dark:bg-violet-950/70 border-purple-200 dark:border-violet-700/60',
    activeBg: 'border-purple-600 dark:border-violet-500 bg-purple-50/50 dark:bg-violet-950/40 ring-2 ring-purple-600/25',
    icon: <Sparkles className="w-5 h-5 text-purple-600 dark:text-violet-400" />,
  },
];

export const GraphicsSettingsModal: React.FC<GraphicsSettingsModalProps> = ({
  isOpen,
  currentTier,
  appTheme = 'light',
  onToggleTheme,
  onSelectTier,
  onClose,
}) => {
  if (!isOpen) return null;

  const darkMeta = DARK_TIER_LABELS[currentTier];

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 dark:bg-black/75 backdrop-blur-xs animate-fade-in">
      <div className="relative w-full max-w-xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex-shrink-0">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Grafika va Ko‘rinish Rejimi
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Har bir grafika darajasi o‘zining alohida Tungi (Dark Mode) uslubiga ega
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-white rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto flex-1">
          {onToggleTheme && (
            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  {appTheme === 'dark' ? (
                    <Moon className="w-3.5 h-3.5 text-sky-400" />
                  ) : (
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                  )}
                  <span>
                    {appTheme === 'dark' ? `Faol Tungi Rejim: ${darkMeta.name}` : "Yorug‘ (Kunduzgi) Rejim"}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  {appTheme === 'dark'
                    ? darkMeta.desc
                    : "Tungi rejimga o‘tsangiz, tanlangan grafikaga mos maxsus Dark Mode yoqiladi."}
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex-shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={(e) => onToggleTheme('light', e)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    appTheme === 'light'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Yorug‘</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => onToggleTheme('dark', e)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    appTheme === 'dark'
                      ? 'bg-sky-500 text-slate-950 shadow-xs font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Tungi</span>
                </button>
              </div>
            </div>
          )}

          {TIERS.map(tier => {
            const isSelected = currentTier === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                onClick={() => onSelectTier(tier.id)}
                className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? tier.activeBg
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/60 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${tier.accentClass}`}>
                      {tier.icon}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">{tier.title}</span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${tier.accentClass}`}>
                          {tier.badge}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {tier.description}
                      </p>
                      <ul className="pt-1 space-y-0.5">
                        {tier.details.map(d => (
                          <li key={d} className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <span className="w-1 h-1 rounded-full bg-slate-400 dark:bg-slate-500 flex-shrink-0" />
                            <span>{d}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 border ${
                    isSelected
                      ? 'bg-slate-900 dark:bg-sky-500 border-slate-900 dark:border-sky-400 text-white dark:text-slate-950'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                  }`}>
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                  </div>
                </div>
              </button>
            );
          })}

          {currentTier === 'high' && (
            <div className="p-3 rounded-xl bg-sky-50 dark:bg-cyan-950/60 border border-sky-200 dark:border-cyan-700/60 text-xs text-sky-900 dark:text-cyan-200 flex items-start gap-2">
              <Waves className="w-4 h-4 text-sky-600 dark:text-cyan-400 flex-shrink-0 mt-0.5" />
              <span>
                <strong>Yuqori (Fizik Okean) faol:</strong> 9 qatlamli dengiz to‘lqin oqimlari, kursor girdobi va 260 ta uchuvchi kristall zarrachalar 3D WebGL2 og‘irligisiz silliq ishlamoqda.
              </span>
            </div>
          )}

          {currentTier === 'ultra' && (
            <div className="p-3 rounded-xl bg-purple-50 dark:bg-violet-950/60 border border-purple-200 dark:border-violet-700/60 text-xs text-purple-900 dark:text-violet-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-purple-600 dark:text-violet-400 flex-shrink-0 mt-0.5" />
              <span>
                <strong>Ultra 3D WebGL2 rejim faol:</strong> Real vaqtli GPU raymarching, 8 000 zarracha va UnrealBloom videokartani to‘liq ishga tushiradi. Oddiy qurilmada noutbuk qizisa «Yuqori» yoki «O‘rtacha» rejimga o‘ting.
              </span>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Tanlov faqat shu qurilma uchun saqlanadi
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-sky-500 hover:bg-slate-800 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-bold cursor-pointer transition-colors"
          >
            Tayyor
          </button>
        </div>
      </div>
    </div>
  );
};
