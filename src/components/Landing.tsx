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
import { LanguageSwitcher, Logo, Reveal, TaglineReveal } from './ui';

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

      <header className="fixed inset-x-0 top-4 z-40 flex justify-center px-4">
        <nav
          aria-label="CineSahra"
          className="flex items-center gap-2 sm:gap-4 rounded-full border border-line bg-surface/80 px-4 py-2 backdrop-blur-md"
        >
          <Logo locale={locale} />
          <a href="#features" className="hidden md:inline caption-1 text-muted transition duration-300 hover:text-ink">
            {t(locale, 'navFeatures')}
          </a>
          <a href="#how" className="hidden md:inline caption-1 text-muted transition duration-300 hover:text-ink">
            {t(locale, 'navHow')}
          </a>
          <a href="#faq" className="hidden md:inline caption-1 text-muted transition duration-300 hover:text-ink">
            {t(locale, 'navFaq')}
          </a>
          <LanguageSwitcher locale={locale} onChange={onLocale} />
          <button type="button" onClick={onEnter} className="btn-small">
            {t(locale, 'navEnter')}
          </button>
        </nav>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden px-4 pt-32 pb-16 sm:pt-40">
          <Canvas3D className="absolute inset-0 h-full w-full" />
          <div className="relative mx-auto max-w-5xl text-center">
            <span className="chip">
              <span className="h-2 w-2 rounded-full bg-accent" aria-hidden />
              {t(locale, 'heroBadge')}
            </span>
            <h1 className="heading-1 hero-gradient mx-auto mt-6 max-w-[680px]">
              {t(locale, 'heroTitleA')}
              <br />
              {t(locale, 'heroTitleB')}
              <br />
              {t(locale, 'heroTitleC')}
            </h1>
            <p className="body-2 mx-auto mt-6 max-w-[680px] text-muted">{t(locale, 'heroSub')}</p>
            <div className="mt-8 flex flex-col items-center gap-4">
              <button type="button" onClick={onEnter} className="btn-primary">
                <Play size={20} weight="fill" aria-hidden />
                {t(locale, 'heroCta')}
              </button>
              <p className="caption-2 text-muted">{t(locale, 'heroProof')}</p>
            </div>

            {/* Room preview mock, built from the design tokens */}
            <Reveal className="mx-auto mt-16 max-w-3xl text-start">
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-line px-6 py-4">
                  <span className="title-3 inline-flex items-center gap-2">
                    <FilmSlate size={20} className="text-accent" aria-hidden />
                    {t(locale, 'heroMockRoom')}
                  </span>
                  <span className="chip text-ok">
                    <ArrowsClockwise size={14} aria-hidden />
                    {t(locale, 'heroMockSync')}
                  </span>
                </div>
                <div className="relative flex aspect-video items-center justify-center bg-surface-2">
                  <Canvas3D className="absolute inset-0 h-full w-full opacity-70" />
                  <span className="relative inline-flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-ink">
                    <Play size={28} weight="fill" aria-hidden />
                  </span>
                </div>
                <div className="space-y-3 px-6 py-4">
                  <p className="body-6">
                    <span className="body-4 text-accent">Sara · EN</span>{' '}
                    <span className="text-ink">{t(locale, 'heroMockChat1')}</span>
                  </p>
                  <p className="body-6">
                    <span className="body-4 text-accent">Omar · AR</span>{' '}
                    <span className="text-ink">{t(locale, 'heroMockChat2')}</span>{' '}
                    <span className="chip ms-2">
                      <Translate size={12} aria-hidden />
                      {t(locale, 'heroMockTranslated')}
                    </span>
                  </p>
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
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <Reveal key={title}>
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
