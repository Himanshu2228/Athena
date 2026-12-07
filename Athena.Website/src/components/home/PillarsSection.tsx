import React, { useState } from 'react';
import {
  Cpu,
  GraduationCap,
  Lock,
  Palette,
  Server,
  Sliders,
  Users,
  WifiOff,
} from 'lucide-react';
import { Reveal } from '@/components/architectural/Reveal';

export const PillarsSection: React.FC = () => {
  const [selectedModel, setSelectedModel] = useState<'1.5b' | '7b'>('1.5b');
  const [airGapped, setAirGapped] = useState(true);
  const [customTheme, setCustomTheme] = useState<'dark' | 'light'>('dark');

  return (
    <section id="pillars" className="section section-banded">
      <span id="features" style={{ position: 'relative', top: '-90px' }} aria-hidden="true" />
      <div className="container">
        <Reveal>
          <div className="section-header">
            <span className="section-eyebrow">The Six Pillars</span>
            <h2 className="section-title">
              Six architectural foundations for modern local software engineering
            </h2>
            <p className="section-subtitle">
              Each pillar pairs purposeful UI engineering with honest availability labels—clearly
              distinguishing implemented v0.2.0 desktop capabilities from planned platform expansion.
            </p>
          </div>
        </Reveal>

        <div className="pillars-bento">
          {/* 1. LOCAL AI (Wide featured card) */}
          <Reveal delayMs={0} className="pillar-span-2">
            <article className="card pillar-card pillar-local-ai">
              <div className="pillar-head">
                <div className="pillar-icon-wrap green">
                  <Cpu size={20} aria-hidden="true" />
                </div>
                <span className="badge badge-success">Implemented · Requires Local Ollama</span>
              </div>

              <div className="pillar-split">
                <div>
                  <span className="pillar-index">01 / LOCAL AI</span>
                  <h3 className="pillar-title">Private Local Model Inference</h3>
                  <p className="pillar-desc">
                    Run compatible open coding models locally via Ollama. Generate, refactor,
                    explain, and debug code with RAM-aware model sizing and strict exclusion of{' '}
                    <code>.env</code> and key files from prompts.
                  </p>
                </div>

                <div className="pillar-widget" aria-label="Interactive Local AI model demonstration">
                  <div className="widget-bar">
                    <span>Endpoint: 127.0.0.1:11434</span>
                    <span className="status-dot-green">Loopback Ready</span>
                  </div>
                  <div className="widget-pill-row">
                    <button
                      type="button"
                      className={`widget-pill ${selectedModel === '1.5b' ? 'active' : ''}`}
                      onClick={() => setSelectedModel('1.5b')}
                    >
                      qwen2.5-coder:1.5b (~1.0 GB)
                    </button>
                    <button
                      type="button"
                      className={`widget-pill ${selectedModel === '7b' ? 'active' : ''}`}
                      onClick={() => setSelectedModel('7b')}
                    >
                      qwen2.5-coder:7b (~4.7 GB)
                    </button>
                  </div>
                  <div className="widget-readout">
                    {selectedModel === '1.5b'
                      ? 'Recommended 4–8 GB RAM · Low-latency completion & beginner explanations.'
                      : 'Recommended 16 GB RAM · Deeper multi-file reasoning & refactoring diffs.'}
                  </div>
                </div>
              </div>
            </article>
          </Reveal>

          {/* 2. OFFLINE DEVELOPMENT */}
          <Reveal delayMs={70}>
            <article className="card pillar-card pillar-offline">
              <div className="pillar-head">
                <div className="pillar-icon-wrap gold">
                  <WifiOff size={20} aria-hidden="true" />
                </div>
                <span className="badge badge-success">Implemented</span>
              </div>

              <span className="pillar-index">02 / OFFLINE DEVELOPMENT</span>
              <h3 className="pillar-title">Unbroken Continuity Offline</h3>
              <p className="pillar-desc">
                Monaco editing workers, Explorer CRUD, integrated terminal shells, local HTML static
                preview (<code>127.0.0.1</code>), local Git, and checkpoints keep working with zero
                connectivity.
              </p>

              <div className="pillar-widget">
                <div className="widget-bar">
                  <span>Network Adapter</span>
                  <button
                    type="button"
                    className={`widget-pill ${airGapped ? 'active' : ''}`}
                    onClick={() => setAirGapped((v) => !v)}
                  >
                    {airGapped ? 'Offline Verified' : 'Simulating Check'}
                  </button>
                </div>
                <div className="widget-readout">
                  {airGapped
                    ? 'Editor · Terminal · Localhost Preview · Snapshots active (0 cloud requests).'
                    : 'Only manual GitHub/npm/Ollama pull triggers network activity.'}
                </div>
              </div>
            </article>
          </Reveal>

          {/* 3. CUSTOMISATION */}
          <Reveal delayMs={120}>
            <article className="card pillar-card pillar-custom">
              <div className="pillar-head">
                <div className="pillar-icon-wrap green">
                  <Sliders size={20} aria-hidden="true" />
                </div>
                <span className="badge badge-success">Implemented</span>
              </div>

              <span className="pillar-index">03 / CUSTOMISATION</span>
              <h3 className="pillar-title">Tailored Workbench Ergonomics</h3>
              <p className="pillar-desc">
                Personalise Dark+ or Light+ workbench palettes, font size &amp; family, panel
                visibility, Command Palette shortcuts (<code>Ctrl+Shift+P</code>), and model
                preferences in <code>athena.data/settings</code>.
              </p>

              <div className="pillar-widget">
                <div className="widget-bar">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Palette size={12} /> Theme Tokens
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className={`widget-pill ${customTheme === 'dark' ? 'active' : ''}`}
                      onClick={() => setCustomTheme('dark')}
                    >
                      Obsidian Gold
                    </button>
                    <button
                      type="button"
                      className={`widget-pill ${customTheme === 'light' ? 'active' : ''}`}
                      onClick={() => setCustomTheme('light')}
                    >
                      Emerald Night
                    </button>
                  </div>
                </div>
                <div
                  className="widget-readout"
                  style={{
                    background: customTheme === 'light' ? '#09120c' : '#050606',
                    color: customTheme === 'light' ? '#dcfce7' : '#f2c94c',
                    borderColor: customTheme === 'light' ? 'rgba(34,197,94,0.34)' : 'var(--border-gold)',
                  }}
                >
                  fontSize: 13px · sidebar: 260px · repairCap: 3
                </div>
              </div>
            </article>
          </Reveal>

          {/* 4. EDUCATION MODE */}
          <Reveal delayMs={160}>
            <article className="card pillar-card pillar-education">
              <div className="pillar-head">
                <div className="pillar-icon-wrap gold">
                  <GraduationCap size={20} aria-hidden="true" />
                </div>
                <span className="badge badge-gold">Modes Live · Paths Planned</span>
              </div>

              <span className="pillar-index">04 / EDUCATION MODE</span>
              <h3 className="pillar-title">From Assisted Prompting to Mastery</h3>
              <p className="pillar-desc">
                Switch between Beginner and Developer modes and inspect diff explanations today;
                structured skill assessments, guided curriculum tracks, and mastery reviews are
                planned next.
              </p>

              <div className="pillar-widget">
                <div className="edu-stage-pills">
                  <span className="badge badge-success">Beginner Mode</span>
                  <span className="badge badge-planned">Skill Paths (Planned)</span>
                </div>
                <div className="widget-readout">
                  “Explain why this state update preserves immutability before applying diff.”
                </div>
              </div>
            </article>
          </Reveal>

          {/* 5. COLLABORATIVE DEVELOPMENT */}
          <Reveal delayMs={200}>
            <article className="card pillar-card pillar-collab">
              <div className="pillar-head">
                <div className="pillar-icon-wrap silver">
                  <Users size={20} aria-hidden="true" />
                </div>
                <span className="badge badge-planned">Planned · Roadmap</span>
              </div>

              <span className="pillar-index">05 / COLLABORATIVE DEVELOPMENT</span>
              <h3 className="pillar-title">Shared Workspaces &amp; Access Control</h3>
              <p className="pillar-desc">
                Future roadmap architecture for authorised multi-contributor workspaces, role-based
                review permissions, and collaborative sessions—complementing today’s local Git and
                optional encrypted GitHub PAT workflows.
              </p>

              <div className="pillar-widget">
                <div className="widget-bar">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Lock size={11} /> Conceptual Access Policy
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>Roadmap</span>
                </div>
                <div className="widget-readout">
                  Owner (Write + Merge) · Reviewer (Approve Diff) · Student (Guided Branch)
                </div>
              </div>
            </article>
          </Reveal>

          {/* 6. CUSTOM SERVER INTEGRATION */}
          <Reveal delayMs={240} className="pillar-span-2">
            <article className="card pillar-card pillar-server">
              <div className="pillar-head">
                <div className="pillar-icon-wrap green">
                  <Server size={20} aria-hidden="true" />
                </div>
                <span className="badge badge-gold">Custom Ollama URL Live · Org Server Planned</span>
              </div>

              <div className="pillar-split">
                <div>
                  <span className="pillar-index">06 / CUSTOM SERVER INTEGRATION</span>
                  <h3 className="pillar-title">Private Infrastructure &amp; Controlled Endpoints</h3>
                  <p className="pillar-desc">
                    Point ATHENA.IDE to a custom Ollama endpoint in settings today; planned
                    university and enterprise server integration adds institutional auth, centralised
                    model governance, and controlled workspace access.
                  </p>
                </div>

                <div className="pillar-widget">
                  <div className="server-topology">
                    <div className="server-node">Desktop Client</div>
                    <span className="server-arrow" aria-hidden="true">→</span>
                    <div className="server-node highlight">Private Endpoint / Auth Gate</div>
                    <span className="server-arrow" aria-hidden="true">→</span>
                    <div className="server-node">Isolated Compute</div>
                  </div>
                </div>
              </div>
            </article>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
