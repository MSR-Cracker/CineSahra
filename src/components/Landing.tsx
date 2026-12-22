import {
  ArrowsClockwise,
  ChatCircleDots,
  DeviceMobile,
  FilmSlate,
  Globe,
  LockKey,
  Play,
  Translate,
  UsersThree,
} from '@phosphor-icons/react';
import { t, type DictKey, type Locale } from '../lib/i18n';
import Canvas3D from './Canvas3D';
import { Logo, Reveal, SettingsMenu, TaglineReveal } from './ui';

interface Props {
  locale: Locale;
  onLocale: (locale: Locale) => void;
  onEnter: () => void;
}

const FEATURES: { icon: typeof ArrowsClockwise; title: DictKey; body: DictKey }[] = [
  { icon: ArrowsClockwise, title: 'featureSyncTitle', body: 'featureSyncBody' },
  { icon: Translate, title: 'featureTranslateTitle', body: 'featureTranslateBody' },
  { icon: LockKey, title: 'featureRoomsTitle', body: 'featureRoomsBody' },
  { icon: FilmSlate, title: 'featurePlayerTitle', body: 'featurePlayerBody' },
  { icon: Globe, title: 'featureLangsTitle', body: 'featureLangsBody' },
  { icon: DeviceMobile, title: 'featurePwaTitle', body: 'featurePwaBody' },
];

const STEPS: { title: DictKey; body: DictKey }[] = [
  { title: 'how1Title', body: 'how1Body' },
  { title: 'how2Title', body: 'how2Body' },
  { title: 'how3Title', body: 'how3Body' },
];

const FAQS: { q: DictKey; a: DictKey }[] = [
  { q: 'faq1Q', a: 'faq1A' },
  { q: 'faq2Q', a: 'faq2A' },
  { q: 'faq3Q', a: 'faq3A' },
  { q: 'faq4Q', a: 'faq4A' },
  { q: 'faq5Q', a: 'faq5A' },
  { q: 'faq6Q', a: 'faq6A' },
];

export default function Landing({ locale, onLocale, onEnter }: Props) {
  return (
    <div className="min-h-screen bg-base">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:start-4 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-accent-ink button-sm"
      >
        {t(locale, 'skipToContent')}
      </a>

      <header className="fixed inset-x-0 top-3 z-40 px-3 sm:top-4 sm:px-4">
        <nav
          aria-label="CineSahra"
          className="mx-auto flex w-full max-w-5xl items-center gap-2 rounded-full border border-line bg-surface/85 py-2 pe-2 ps-3 backdrop-blur-md sm:gap-3 sm:ps-4"
        >
          <Logo locale={locale} />
          <span className="flex-1" />
          <a href="#features" className="hidden lg:inline caption-1 text-muted transition duration-300 hover:text-ink">
            {t(locale, 'navFeatures')}
          </a>
          <a href="#how" className="hidden lg:inline caption-1 text-muted transition duration-300 hover:text-ink">
            {t(locale, 'navHow')}
          </a>
          <a href="#faq" className="hidden lg:inline caption-1 text-muted transition duration-300 hover:text-ink">
            {t(locale, 'navFaq')}
          </a>
          <SettingsMenu locale={locale} onLocale={onLocale} />
          <button type="button" onClick={onEnter} className="btn-small shrink-0 whitespace-nowrap">
            {t(locale, 'navEnter')}
          </button>
        </nav>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden px-4 pt-28 pb-16 sm:pt-36">
          <Canvas3D className="absolute inset-0 h-full w-full opacity-70" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[1fr_1.15fr]">
            <div className="text-start">
              <span className="chip">
                <span className="h-2 w-2 rounded-full bg-accent" aria-hidden />
                {t(locale, 'heroBadge')}
              </span>
              <h1 className="heading-2 hero-gradient mt-6 max-w-[680px] leading-[1.25]">
                {t(locale, 'heroTitleA')}
                <br />
                {t(locale, 'heroTitleB')}
                <br />
                {t(locale, 'heroTitleC')}
              </h1>
              <p className="body-2 mt-6 max-w-[560px] text-muted">{t(locale, 'heroSub')}</p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button type="button" onClick={onEnter} className="btn-primary">
                  <Play size={20} weight="fill" aria-hidden />
                  {t(locale, 'heroCta')}
                </button>
                <div className="flex items-center gap-2">
                  <span className="flex -space-x-2" dir="ltr" aria-hidden>
                    {['S', 'O', 'R', 'L'].map((letter, i) => (
                      <span
                        key={letter}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-base caption-3 text-white ${
                          ['bg-[#1d6fd1]', 'bg-[#0e7490]', 'bg-[#2563eb]', 'bg-[#0369a1]'][i]
                        }`}
                      >
                        {letter}
                      </span>
                    ))}
                  </span>
                  <p className="caption-2 max-w-44 text-muted">{t(locale, 'heroProof')}</p>
                </div>
              </div>
            </div>

            {/* Live room preview with the real hero artwork */}
            <Reveal className="text-start">
              <div className="card overflow-hidden shadow-2xl shadow-black/50">
                <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <span className="title-4 inline-flex min-w-0 items-center gap-2">
                    <FilmSlate size={18} className="shrink-0 text-accent" aria-hidden />
                    <span className="truncate">{t(locale, 'heroMockRoom')}</span>
                  </span>
                  <span className="chip shrink-0 text-ok">
                    <ArrowsClockwise size={14} aria-hidden />
                    {t(locale, 'heroMockSync')}
                  </span>
                </div>
                <div className="relative aspect-video overflow-hidden bg-surface-2">
                  <img
                    src="/hero.webp"
                    alt={t(locale, 'heroMockRoom')}
                    className="kenburns h-full w-full object-cover"
                    fetchPriority="high"
                  />
                  <div className="absolute inset-0 bg-black/25" aria-hidden />
                  <button
                    type="button"
                    onClick={onEnter}
                    aria-label={t(locale, 'heroCta')}
                    className="absolute left-1/2 top-1/2 inline-flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-accent text-accent-ink shadow-lg shadow-black/50 transition duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-accent-strong hover:scale-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <Play size={28} weight="fill" aria-hidden />
                  </button>
                  <div className="absolute inset-x-0 bottom-0 p-4" dir="ltr">
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/25">
                      <div className="h-full w-[42%] rounded-full bg-accent" />
                    </div>
                    <div className="mt-2 flex items-center justify-between caption-4 text-white/90">
                      <span>42:17</span>
                      <span>1:41:03</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-3 px-4 py-4 sm:px-5">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1d6fd1] caption-3 text-white" aria-hidden>S</span>
                    <p className="body-6 min-w-0">
                      <span className="body-4 text-accent">Sara</span>{' '}
                      <span className="chip ms-1 px-2 py-0">EN</span>{' '}
                      <span className="text-ink">{t(locale, 'heroMockChat1')}</span>
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0e7490] caption-3 text-white" aria-hidden>O</span>
                    <p className="body-6 min-w-0">
                      <span className="body-4 text-accent">Omar</span>{' '}
                      <span className="chip ms-1 px-2 py-0">AR</span>{' '}
                      <span className="text-ink">{t(locale, 'heroMockChat2')}</span>{' '}
                      <span className="chip ms-1">
                        <Translate size={12} aria-hidden />
                        {t(locale, 'heroMockTranslated')}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="px-4 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl">
            <Reveal>
              <h2 className="heading-2 mx-auto max-w-[680px] text-center">{t(locale, 'featuresTitle')}</h2>
            </Reveal>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, body }, i) => (
                <Reveal key={title} className={i === 0 ? 'sm:col-span-2 lg:col-span-1 lg:row-span-2' : ''}>
                  <article className="card h-full p-6 transition duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:bg-surface-2">
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-3 text-accent">
                      <Icon size={24} aria-hidden />
                    </span>
                    <h3 className="heading-6 mt-4">{t(locale, title)}</h3>
                    <p className="body-6 mt-2 text-muted">{t(locale, body)}</p>
                  </article>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Tagline reveal */}
        <section className="px-4 py-16 sm:py-24">
          <TaglineReveal text={t(locale, 'tagline')} />
        </section>

        {/* How it works */}
        <section id="how" className="px-4 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl">
            <Reveal>
              <h2 className="heading-2 mx-auto max-w-[680px] text-center">{t(locale, 'howTitle')}</h2>
            </Reveal>
            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {STEPS.map((step, i) => (
                <Reveal key={step.title}>
                  <article className="card h-full p-6">
                    <span className="heading-4 text-accent">{i + 1}</span>
                    <h3 className="heading-6 mt-3">{t(locale, step.title)}</h3>
                    <p className="body-6 mt-2 text-muted">{t(locale, step.body)}</p>
                  </article>
                </Reveal>
              ))}
            </div>
            <Reveal className="mt-8 text-center">
              <p className="caption-1 inline-flex items-center gap-2 text-muted">
                <UsersThree size={18} className="text-accent" aria-hidden />
                {t(locale, 'heroProof')}
                <ChatCircleDots size={18} className="text-accent" aria-hidden />
              </p>
            </Reveal>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="px-4 py-16 sm:py-24">
          <div className="mx-auto max-w-3xl">
            <Reveal>
              <h2 className="heading-2 text-center">{t(locale, 'faqTitle')}</h2>
            </Reveal>
            <div className="mt-12 space-y-3">
              {FAQS.map(({ q, a }) => (
                <Reveal key={q}>
                  <details className="card group p-6">
                    <summary className="title-3 cursor-pointer list-none transition duration-300 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg">
                      {t(locale, q)}
                    </summary>
                    <p className="body-6 mt-3 text-muted">{t(locale, a)}</p>
                  </details>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="relative overflow-hidden px-4 py-16 sm:py-24">
          <Canvas3D className="absolute inset-0 h-full w-full opacity-60" />
          <Reveal className="relative mx-auto max-w-[680px] text-center">
            <h2 className="heading-2">{t(locale, 'finalTitle')}</h2>
            <p className="body-2 mt-4 text-muted">{t(locale, 'finalBody')}</p>
            <button type="button" onClick={onEnter} className="btn-primary mt-8">
              <Play size={20} weight="fill" aria-hidden />
              {t(locale, 'finalCta')}
            </button>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-line px-4 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <Logo locale={locale} />
          <p className="caption-2 text-muted">{t(locale, 'footerTag')}</p>
          <nav className="flex gap-4" aria-label="Legal">
            <a href="#faq" className="caption-2 text-muted transition duration-300 hover:text-ink">
              {t(locale, 'footerPrivacy')}
            </a>
            <a href="#faq" className="caption-2 text-muted transition duration-300 hover:text-ink">
              {t(locale, 'footerTerms')}
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
