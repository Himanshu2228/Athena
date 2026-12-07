import React, { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { IntroProvider, useIntroContext } from '@/context/IntroContext';
import { useTheme } from '@/hooks/useTheme';
import { scrollToSectionId, scrollToTop } from '@/utils/scroll';

const SiteShell: React.FC = () => {
  useTheme();
  const location = useLocation();
  const { introBlocking, siteEntered, setIntroBlocking, setSiteEntered } = useIntroContext();

  const isPureHomeTop = location.pathname === '/' && !location.hash;

  useEffect(() => {
    if (!isPureHomeTop) {
      setIntroBlocking(false);
      setSiteEntered(true);
    }
  }, [isPureHomeTop, setIntroBlocking, setSiteEntered]);

  useEffect(() => {
    if (location.hash) {
      setIntroBlocking(false);
      setSiteEntered(true);
      const targetId = location.hash.replace(/^#/, '');
      const frame = window.requestAnimationFrame(() => {
        if (!scrollToSectionId(targetId, 'smooth')) {
          window.setTimeout(() => scrollToSectionId(targetId, 'smooth'), 80);
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }

    scrollToTop('auto');
    return undefined;
  }, [location.pathname, location.hash, location.key, setIntroBlocking, setSiteEntered]);

  const hideChrome = isPureHomeTop && introBlocking && !siteEntered;

  useEffect(() => {
    if (!hideChrome) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [hideChrome]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <Navbar hidden={hideChrome} />
      <main id="main-content" style={{ flex: 1 }}>
        <Outlet />
      </main>
      {!hideChrome && <Footer />}
    </div>
  );
};

export const SiteLayout: React.FC = () => {
  return (
    <IntroProvider>
      <SiteShell />
    </IntroProvider>
  );
};
