import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowUpRight, Download, Menu, X } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { useScrollSpy } from '@/hooks/useMotion';
import { scrollToSectionId, scrollToTop } from '@/utils/scroll';
import './Navbar.css';

const GITHUB_URL = 'https://github.com/Chandan11op/ATHENA.IDE';

const NAV_ITEMS = [
  { label: 'Home', to: '/', sectionId: 'hero' },
  { label: 'Philosophy', to: '/#philosophy', sectionId: 'philosophy' },
  { label: 'Pillars', to: '/#pillars', sectionId: 'pillars' },
  { label: 'Showcase', to: '/#showcase', sectionId: 'showcase' },
  { label: 'Download', to: '/download' },
  { label: 'Docs', to: '/docs' },
  { label: 'Releases', to: '/releases' },
  { label: 'About', to: '/about' },
];

export const Navbar: React.FC<{ hidden?: boolean }> = ({ hidden = false }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  const homeSectionIds = useMemo(
    () => [
      'hero',
      'ide-workbench',
      'philosophy',
      'pillars',
      'showcase',
      'remote',
      'education',
      'survey',
      'audiences',
      'download-cta',
    ],
    []
  );
  const isHome = location.pathname === '/';
  const activeSection = useScrollSpy(homeSectionIds, isHome);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.hash, location.key]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const handleItemClick = (item: (typeof NAV_ITEMS)[number]) => {
    setMobileOpen(false);
    if (item.to.startsWith('/#') && isHome && item.sectionId) {
      window.requestAnimationFrame(() => scrollToSectionId(item.sectionId!, 'smooth'));
      return;
    }
    if (item.to === '/' && isHome) {
      window.requestAnimationFrame(() => scrollToTop('smooth'));
      return;
    }
    if (!item.to.startsWith('/#') && location.pathname === item.to) {
      window.requestAnimationFrame(() => scrollToTop('smooth'));
    }
  };

  const isNavItemActive = (item: (typeof NAV_ITEMS)[number]) => {
    if (isHome) {
      if (location.hash && item.sectionId && `#${item.sectionId}` === location.hash) {
        return true;
      }
      if (location.hash === '#features' && item.sectionId === 'pillars') {
        return true;
      }
      if (item.sectionId) {
        return activeSection === item.sectionId;
      }
      return false;
    }
    return location.pathname === item.to || (item.to !== '/' && location.pathname.startsWith(`${item.to}/`));
  };

  return (
    <header
      className={`site-header eagle-animated ${scrolled ? 'is-scrolled' : ''} ${hidden ? 'is-intro-hidden' : ''}`}
      aria-hidden={hidden}
    >
      <div className="site-header-gold-line" aria-hidden="true" />
      <div className="container site-header-inner">
        <Link
          to="/"
          aria-label="ATHENA.IDE Home"
          className="site-brand-link"
          onClick={() => {
            setMobileOpen(false);
            if (isHome) window.requestAnimationFrame(() => scrollToTop('smooth'));
          }}
        >
          <BrandMark />
        </Link>

        <nav className="nav-links" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const active = isNavItemActive(item);
            if (item.to.startsWith('/#')) {
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className={`nav-link ${active ? 'active' : ''}`}
                  onClick={() => handleItemClick(item)}
                >
                  {item.label}
                </Link>
              );
            }
            return (
              <NavLink
                key={item.label}
                to={item.to}
                end={item.to === '/'}
                className={() => `nav-link ${active ? 'active' : ''}`}
                onClick={() => handleItemClick(item)}
              >
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="nav-actions">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="icon-btn desktop-only"
            aria-label="View ATHENA.IDE on GitHub"
            title="GitHub Repository"
          >
            <ArrowUpRight size={16} />
          </a>

          <Link
            to="/download"
            className="btn btn-primary btn-sm desktop-only"
            onClick={() => {
              if (location.pathname === '/download') {
                window.requestAnimationFrame(() => scrollToTop('smooth'));
              }
            }}
          >
            <Download size={14} />
            Download
          </Link>

          <button
            type="button"
            className="icon-btn mobile-menu-toggle"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-navigation-drawer"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div
          id="mobile-navigation-drawer"
          className="mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <nav className="mobile-drawer-list" aria-label="Mobile navigation links">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.label}
                to={item.to}
                className={`mobile-drawer-link ${isNavItemActive(item) ? 'active' : ''}`}
                onClick={() => handleItemClick(item)}
              >
                <span>{item.label}</span>
                <span className="mobile-drawer-chevron" aria-hidden="true">→</span>
              </Link>
            ))}
          </nav>

          <div className="mobile-drawer-actions">
            <Link
              to="/download"
              className="btn btn-primary btn-lg"
              onClick={() => setMobileOpen(false)}
            >
              <Download size={17} />
              Download ATHENA.IDE
            </Link>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-lg"
            >
              <ArrowUpRight size={17} />
              GitHub Repository
            </a>
          </div>
        </div>
      )}
    </header>
  );
};
