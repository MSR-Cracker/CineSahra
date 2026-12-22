import { Globe } from '@phosphor-icons/react';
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

export function LanguageSwitcher({
  locale,
  onChange,
}: {
  locale: Locale;
  onChange: (locale: Locale) => void;
}) {
  return (
    <label className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-2 caption-4 text-muted transition duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-3 focus-within:ring-2 focus-within:ring-accent">
      <Globe size={16} aria-hidden />
      <span className="sr-only">{t(locale, 'language')}</span>
      <select
        value={locale}
        onChange={(e) => onChange(e.target.value as Locale)}
        className="bg-transparent text-ink caption-4 focus:outline-none cursor-pointer"
        aria-label={t(locale, 'language')}
      >
        {LOCALES.map((code) => (
          <option key={code} value={code} className="bg-surface text-ink">
            {LOCALE_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Logo({ locale, onHome }: { locale: Locale; onHome?: () => void }) {
  const inner = (
    <>
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-ink" aria-hidden>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path d="M8 5.5v13l11-6.5z" />
        </svg>
      </span>
      <span className="title-2">{t(locale, 'brand')}</span>
    </>
  );
  if (!onHome) return <span className="inline-flex items-center gap-2">{inner}</span>;
  return (
    <button
      type="button"
      onClick={onHome}
      className="inline-flex items-center gap-2 rounded-full transition duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:opacity-85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
