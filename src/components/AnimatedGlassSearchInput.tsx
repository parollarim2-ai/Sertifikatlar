import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X } from 'lucide-react';

interface AnimatedGlassSearchInputProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  enableKeyPop?: boolean;
}

interface KeyPopState {
  id: number;
  char: string;
  isSpace: boolean;
  clientX: number;
}

export const AnimatedGlassSearchInput: React.FC<AnimatedGlassSearchInputProps> = ({
  value,
  onChange,
  placeholder = "O'quvchini ismi, pasporti yoki emaili orqali qidirish...",
  className = '',
  enableKeyPop = false,
}) => {
  const [activeKeyPop, setActiveKeyPop] = useState<KeyPopState | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const popTimerRef = useRef<NodeJS.Timeout | null>(null);
  const keyCounterRef = useRef(0);

  const triggerKeyPopup = useCallback((char: string) => {
    if (!enableKeyPop || !char) return;

    if (popTimerRef.current) {
      clearTimeout(popTimerRef.current);
    }

    const input = inputRef.current;
    let charOffsetLeft = 40;

    if (input) {
      const selectionPos = input.selectionStart || input.value.length;
      const approxCharWidth = 8.5;
      charOffsetLeft = Math.min(
        Math.max(38, 42 + selectionPos * approxCharWidth),
        input.offsetWidth - 36
      );
    }

    const nextId = ++keyCounterRef.current;
    setActiveKeyPop({
      id: nextId,
      char: char.toUpperCase(),
      isSpace: char === ' ',
      clientX: charOffsetLeft,
    });

    popTimerRef.current = setTimeout(() => {
      setActiveKeyPop(null);
    }, 450);
  }, [enableKeyPop]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!enableKeyPop) return;
    if (e.key === 'Backspace') {
      triggerKeyPopup('⌫');
    } else if (e.key === ' ') {
      triggerKeyPopup('␣');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      triggerKeyPopup(e.key);
    }
  };

  const handleKeyUp = () => {
    if (!enableKeyPop) return;
    if (popTimerRef.current) {
      clearTimeout(popTimerRef.current);
    }
    popTimerRef.current = setTimeout(() => {
      setActiveKeyPop(null);
    }, 180);
  };

  useEffect(() => {
    if (!enableKeyPop) {
      setActiveKeyPop(null);
    }
    return () => {
      if (popTimerRef.current) clearTimeout(popTimerRef.current);
    };
  }, [enableKeyPop]);

  return (
    <div ref={containerRef} className={`relative flex-1 ${className}`}>
      {enableKeyPop && activeKeyPop && (
        <div
          key={activeKeyPop.id}
          style={{ left: `${activeKeyPop.clientX}px` }}
          className="absolute -top-14 -translate-x-1/2 pointer-events-none z-30 transition-transform duration-75 ease-out select-none"
        >
          <div className="relative px-3.5 py-2 min-w-[38px] h-[46px] rounded-2xl flex flex-col items-center justify-center bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border border-white/90 dark:border-sky-500/40 shadow-[0_8px_24px_-4px_rgba(37,99,235,0.35),0_2px_6px_rgba(0,0,0,0.08),inset_0_1px_1px_#ffffff] text-blue-900 dark:text-sky-300 font-black animate-samsung-pop">
            <span className="text-xl sm:text-2xl font-mono leading-none tracking-tight">
              {activeKeyPop.char}
            </span>
            <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white/85 dark:bg-slate-900/90 border-r border-b border-white/90 dark:border-sky-500/40 rotate-45 rounded-xs" />
          </div>
        </div>
      )}

      <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-3 pointer-events-none" />

      <input
        ref={inputRef}
        type="text"
        placeholder={placeholder}
        value={value}
        onKeyDown={enableKeyPop ? handleKeyDown : undefined}
        onKeyUp={enableKeyPop ? handleKeyUp : undefined}
        onChange={e => onChange(e.target.value)}
        className="w-full pl-10 pr-9 py-2 bg-slate-50 dark:bg-slate-950/75 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-xs sm:text-sm font-medium focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-700 dark:focus:border-sky-500 transition-colors shadow-2xs"
      />

      {value && (
        <button
          type="button"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          className="absolute right-2.5 top-2.5 p-0.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
          title="Tozalash"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
