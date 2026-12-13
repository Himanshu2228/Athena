import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, Download, ShieldCheck, WifiOff } from 'lucide-react';
import { IdePreview } from '@/components/IdePreview';
import { EagleHeroBackdrop } from '@/components/home/EagleHeroBackdrop';
import { scrollToSectionId } from '@/utils/scroll';

export const HeroSection: React.FC = () => {
  return (
    <section id="ide-workbench" className="hero-section">
      <EagleHeroBackdrop />
      <div className="hero-radial-glow" aria-hidden="true" />

      <div className="container hero-inner">
        <div className="hero-header">
          <div className="hero-stagger-1">
            <span className="badge badge-gold">
              ATHENA.IDE · OFFLINE-FIRST AI DEVELOPMENT ENVIRONMENT
            </span>
          </div>

          <h2 className="hero-title hero-stagger-2">
            Intelligence Meets <span className="hero-title-accent">Creation.</span>
          </h2>

          <p className="hero-subtitle hero-stagger-3">
            An offline, AI-powered, customizable development ecosystem with multitasking workflows,
            educational frameworks, and empirical evaluation.
          </p>

          <p className="hero-tagline hero-stagger-4">
            “Athena believes, the only limitation there is... is your imagination...not tokens.”
          </p>

          <div className="hero-actions hero-stagger-5">
            <Link to="/download" className="btn btn-primary btn-lg btn-responsive-full">
              <Download size={18} />
              Download ATHENA.IDE
            </Link>
            <a
              href="#philosophy"
              className="btn btn-secondary btn-lg btn-responsive-full"
              onClick={(e) => {
                e.preventDefault();
                scrollToSectionId('philosophy', 'smooth');
              }}
            >
              Explore ATHENA
              <ArrowDown size={17} />
            </a>
          </div>

          <div className="hero-proof-strip hero-stagger-6">
            <span>
              <WifiOff size={13} color="var(--accent-emerald)" aria-hidden="true" />
              <span>
                Local Ollama (<code>127.0.0.1:11434</code>)
              </span>
            </span>
            <span className="hero-proof-sep" aria-hidden="true">·</span>
            <span>
              <ShieldCheck size={13} color="var(--accent-gold)" aria-hidden="true" />
              <span>Workspace Sandboxed · Zero Telemetry</span>
            </span>
          </div>
        </div>

        <div className="hero-stage-wrap">
          <IdePreview />
        </div>
      </div>
    </section>
  );
};
