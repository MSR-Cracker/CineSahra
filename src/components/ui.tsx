import { Check, GearSix, Globe, Translate } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LOCALES, LOCALE_NAMES, t, type Locale } from '../lib/i18n';

export function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${visible ? 'is-visible' : ''} ${className}`}>
      {children}
    </div>
  );
}

/** Mandatory tagline reveal: words light up one by one on scroll. */
export function TaglineReveal({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [active, setActive] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? Number.MAX_SAFE_INTEGER
      : 0,
  );
  const words = text.split(' ');
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const trigger = window.innerHeight * 0.78;
      const progress = Math.min(1, Math.max(0, (trigger - rect.top) / (rect.height + window.innerHeight * 0.35)));
      setActive(Math.floor(progress * words.length));
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <p ref={ref} className="heading-3 max-w-[680px] mx-auto text-center">
      {words.map((word, i) => (
        <span key={i} className={`tagline-word ${i < active ? 'is-on' : ''}`}>
          {word}
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </p>
  );
}

export interface SettingsMenuProps {
  locale: Locale;
  onLocale: (locale: Locale) => void;
  displayName?: string;
  onSaveName?: (name: string) => void;
  autoTranslate?: boolean;
  onAutoTranslate?: (value: boolean) => void;
}

/** Gear button opening a settings popover: language, display name,
 *  and the automatic translation switch. Replaces the old wide
 *  language select that overflowed small screens. */
export function SettingsMenu({ locale, onLocale, displayName, onSaveName, autoTranslate, onAutoTranslate }: SettingsMenuProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(displayName ?? '');
  const [lastDisplayName, setLastDisplayName] = useState(displayName ?? '');
  if ((displayName ?? '') !== lastDisplayName) {
    setLastDisplayName(displayName ?? '');
    setName(displayName ?? '');
  }
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        className="icon-btn"
        aria-label={t(locale, 'settings')}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <GearSix size={20} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t(locale, 'settings')}
          className="fixed left-1/2 top-20 z-50 w-[min(20rem,calc(100vw-2rem))] -translate-x-1/2 rounded-3xl border border-line bg-surface p-4 shadow-2xl shadow-black/60"
        >
          <p className="caption-3 inline-flex items-center gap-2 text-muted">
            <Globe size={16} aria-hidden />
            {t(locale, 'language')}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1">
            {LOCALES.map((code) => (
              <button
                key={code}
                type="button"
                role="menuitemradio"
                aria-checked={locale === code}
                onClick={() => onLocale(code)}
                className={`flex items-center justify-between rounded-xl px-3 py-2 caption-4 transition duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  locale === code ? 'bg-accent text-accent-ink' : 'text-ink hover:bg-surface-3'
                }`}
              >
                {LOCALE_NAMES[code]}
                {locale === code && <Check size={14} aria-hidden />}
              </button>
            ))}
          </div>

          {onSaveName && (
            <div className="mt-4 border-t border-line pt-4">
              <label className="caption-3 block text-muted" htmlFor="settings-name">
                {t(locale, 'yourName')}
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="settings-name"
                  value={name}
                  onChange={(e) => setName(e.target.value.slice(0, 40))}
                  className="field min-w-0 px-3 py-2"
                />
                <button
                  type="button"
                  className="btn-small shrink-0"
                  disabled={!name.trim() || name.trim() === (displayName ?? '')}
                  onClick={() => onSaveName(name.trim())}
                >
                  {t(locale, 'save')}
                </button>
              </div>
            </div>
          )}

          {onAutoTranslate && (
            <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 border-t border-line pt-4">
              <span className="caption-3 inline-flex items-center gap-2 text-ink">
                <Translate size={16} className="text-accent" aria-hidden />
                {t(locale, 'autoTranslate')}
              </span>
              <input
                type="checkbox"
                checked={autoTranslate ?? true}
                onChange={(e) => onAutoTranslate(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[#2296ff]"
                aria-label={t(locale, 'autoTranslateHint')}
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}

export function Logo({ locale, onHome }: { locale: Locale; onHome?: () => void }) {
  const inner = (
    <>
      <img src="/logo.webp" alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-xl object-cover" />
      <span className="title-2 whitespace-nowrap">{t(locale, 'brand')}</span>
    </>
  );
  if (!onHome) return <span className="inline-flex min-w-0 items-center gap-2">{inner}</span>;
  return (
    <button
      type="button"
      onClick={onHome}
      className="inline-flex min-w-0 items-center gap-2 rounded-full transition duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:opacity-85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {inner}
    </button>
  );
}

export function ErrorBox({ message, onRetry, locale }: { message: string; onRetry?: () => void; locale: Locale }) {
  return (
    <div role="alert" className="card p-6 text-center">
      <p className="body-3 text-danger">{message}</p>
      {onRetry && (
        <button type="button" className="btn-ghost mt-4" onClick={onRetry}>
          {t(locale, 'retry')}
        </button>
      )}
    </div>
  );
}

export function RoomSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton h-48 p-6">
          <div className="h-4 w-2/3 rounded-full bg-surface-3" />
          <div className="mt-3 h-4 w-1/3 rounded-full bg-surface-3" />
          <div className="mt-8 h-8 w-24 rounded-full bg-surface-3" />
        </div>
      ))}
    </div>
  );
}
