import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import Landing from './components/Landing';
const Lobby = lazy(() => import('./components/Lobby'));
const Room = lazy(() => import('./components/Room'));
import { detectLocale, localeDir, t, type Locale } from './lib/i18n';
import { updateProfile, ensureSession } from './lib/backend';

type Route = { name: 'landing' } | { name: 'app' } | { name: 'room'; code: string } | { name: 'notfound' };

function parseRoute(pathname: string): Route {
  if (pathname === '/' || pathname === '') return { name: 'landing' };
  if (pathname === '/app') return { name: 'app' };
  const match = pathname.match(/^\/room\/([A-Za-z0-9]{6})\/?$/);
  if (match) return { name: 'room', code: match[1].toUpperCase() };
  return { name: 'notfound' };
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  const [locale, setLocale] = useState<Locale>(() => detectLocale());

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = localeDir(locale);
    localStorage.setItem('cinesahra.locale', locale);
  }, [locale]);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState(null, '', path);
    setRoute(parseRoute(path));
    window.scrollTo({ top: 0 });
  }, []);

  const changeLocale = useCallback(
    (next: Locale) => {
      setLocale(next);
      void ensureSession()
        .then((user) => updateProfile(user.uid, { locale: next }))
        .catch(() => undefined);
    },
    [],
  );

  if (route.name === 'landing') {
    return <Landing locale={locale} onLocale={changeLocale} onEnter={() => navigate('/app')} />;
  }
  if (route.name === 'app') {
    return (
      <Suspense fallback={<div className="min-h-screen bg-base" />}>
        <Lobby
        locale={locale}
        onLocale={changeLocale}
        onHome={() => navigate('/')}
          onOpenRoom={(code) => navigate(`/room/${code}`)}
        />
      </Suspense>
    );
  }
  if (route.name === 'room') {
    return (
      <Suspense fallback={<div className="min-h-screen bg-base" />}>
        <Room
        code={route.code}
        locale={locale}
        onLocale={changeLocale}
        onHome={() => navigate('/')}
          onLeave={() => navigate('/app')}
        />
      </Suspense>
    );
  }
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-base px-4 text-center">
      <p className="heading-1 text-accent">404</p>
      <h1 className="heading-4 mt-4">{t(locale, 'notFoundTitle')}</h1>
      <p className="body-3 mt-2 text-muted">{t(locale, 'notFoundBody')}</p>
      <button type="button" className="btn-primary mt-8" onClick={() => navigate('/')}>
        {t(locale, 'backHome')}
      </button>
    </main>
  );
}
