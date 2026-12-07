import React, { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Eye,
  Monitor,
  MonitorSmartphone,
  Send,
  Shield,
  Smartphone,
  TerminalSquare,
} from 'lucide-react';
import { Reveal } from '@/components/architectural/Reveal';

interface RemoteFeature {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  availability: 'Planned' | 'Future Scope';
  mobileScreenTitle: string;
  mobileBody: string;
  mobileAction: string;
  desktopState: string;
}

const REMOTE_FEATURES: RemoteFeature[] = [
  {
    id: 'prompting',
    label: 'Remote Prompting',
    icon: Send,
    availability: 'Planned',
    mobileScreenTitle: 'New Task → Athena Desktop',
    mobileBody: '“Refactor auth guard tests in workspace/security.ts using qwen2.5-coder:7b.”',
    mobileAction: 'Dispatch via Relay',
    desktopState: 'Relay delivers prompt → Local Ollama begins local reasoning on desktop workstation.',
  },
  {
    id: 'monitoring',
    label: 'Live Task Monitoring',
    icon: TerminalSquare,
    availability: 'Planned',
    mobileScreenTitle: 'Live Stream · Task #42',
    mobileBody: 'Running vitest suite locally… Step 2/3 passing (18ms) · Zero cloud exposure.',
    mobileAction: 'Pause Task',
    desktopState: 'Desktop runner streams bounded stdout milestones cleanly back over ATHENA Connection Service.',
  },
  {
    id: 'notifications',
    label: 'Smart Notifications',
    icon: Bell,
    availability: 'Planned',
    mobileScreenTitle: 'Desktop Alert',
    mobileBody: 'Build complete on local workstation · 1 proposed diff awaiting review approval.',
    mobileAction: 'Inspect Diff',
    desktopState: 'Desktop locks file mutation cleanly until explicit approval arrives.',
  },
  {
    id: 'preview',
    label: 'Project Preview',
    icon: Eye,
    availability: 'Planned',
    mobileScreenTitle: 'Sandboxed Snapshot',
    mobileBody: 'Rendered preview frame from 127.0.0.1:4173 transmitted securely to paired mobile.',
    mobileAction: 'Open View',
    desktopState: 'Local static preview captures viewport state without exposing raw ports publicly.',
  },
  {
    id: 'approval',
    label: 'Review & Approval',
    icon: CheckCircle2,
    availability: 'Planned',
    mobileScreenTitle: 'Approve Diff · +14 / -4',
    mobileBody: 'Pre-edit snapshot #15 verified on desktop. Review diff hunk before commit.',
    mobileAction: 'Approve Patch',
    desktopState: 'Applies approved patch inside workspace boundary after mobile authorisation.',
  },
  {
    id: 'control',
    label: 'Remote Desktop Control',
    icon: MonitorSmartphone,
    availability: 'Future Scope',
    mobileScreenTitle: 'Future Extension',
    mobileBody: 'Authenticated terminal / workspace session control designed for later releases.',
    mobileAction: 'Policy Locked',
    desktopState: 'Reserved future capability requiring strict zero-trust peer authentication.',
  },
];

export const RemoteSection: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>('prompting');
  const current = REMOTE_FEATURES.find((f) => f.id === selectedId) ?? REMOTE_FEATURES[0];
  if (!current) return null;

  return (
    <section id="remote" className="section section-banded">
      <div className="container">
        <Reveal>
          <div className="section-header section-header-center">
            <span className="section-eyebrow">ATHENA.REMOTE · Roadmap Concept</span>
            <h2 className="section-title">Your Desktop. Your AI. Anywhere.</h2>
            <p className="section-subtitle">
              A conceptual mobile-to-desktop companion architecture—enabling remote prompting, live
              task supervision, and diff approval over an authenticated connection service while
              compute remains on your machine.
            </p>
            <div style={{ marginTop: 'var(--space-4)' }}>
              <span className="badge badge-planned">
                Planned Architecture Concept — Not Yet Included in v0.2.0
              </span>
            </div>
          </div>
        </Reveal>

        {/* Architecture Flow Pipeline */}
        <Reveal delayMs={60}>
          <div className="remote-pipeline" aria-label="ATHENA.REMOTE conceptual workflow">
            <div className="remote-node">
              <Smartphone size={18} color="var(--accent-emerald)" aria-hidden="true" />
              <div>
                <strong>Mobile Device</strong>
                <span>Prompt, monitor &amp; approve diffs</span>
              </div>
            </div>
            <div className="remote-connector" aria-hidden="true">→</div>
            <div className="remote-node middle">
              <Shield size={18} color="var(--accent-gold)" aria-hidden="true" />
              <div>
                <strong>ATHENA Connection Service</strong>
                <span>Authorised relay (Planned)</span>
              </div>
            </div>
            <div className="remote-connector" aria-hidden="true">→</div>
            <div className="remote-node">
              <Monitor size={18} color="var(--accent-emerald)" aria-hidden="true" />
              <div>
                <strong>Desktop ATHENA.IDE</strong>
                <span>Local Ollama &amp; workspace execution</span>
              </div>
            </div>
          </div>
        </Reveal>

        {/* Interactive Split: Feature List + Phone & Desktop Composition */}
        <div className="remote-stage">
          <Reveal delayMs={100}>
            <div className="remote-controls-grid" role="tablist" aria-label="ATHENA.REMOTE capabilities">
              {REMOTE_FEATURES.map((feat) => {
                const Icon = feat.icon;
                const active = feat.id === selectedId;
                return (
                  <button
                    key={feat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`remote-feat-btn ${active ? 'active' : ''}`}
                    onClick={() => setSelectedId(feat.id)}
                  >
                    <div className="remote-feat-btn-head">
                      <Icon size={16} aria-hidden="true" />
                      <span className="badge badge-planned" style={{ fontSize: '0.62rem' }}>
                        {feat.availability}
                      </span>
                    </div>
                    <strong className="remote-feat-title">{feat.label}</strong>
                  </button>
                );
              })}
            </div>
          </Reveal>

          <Reveal delayMs={140}>
            <div className="remote-devices-composition" aria-label="Conceptual mobile and desktop mockup">
              {/* Mobile Device Shell */}
              <div className="remote-phone-frame">
                <div className="remote-phone-notch" aria-hidden="true" />
                <div className="remote-phone-header">
                  <span>ATHENA.REMOTE</span>
                  <span className="status-dot-green">Concept</span>
                </div>
                <div className="remote-phone-card">
                  <div className="remote-phone-card-title">{current.mobileScreenTitle}</div>
                  <p className="remote-phone-card-body">{current.mobileBody}</p>
                  <div className="remote-phone-card-cta">{current.mobileAction}</div>
                </div>
                <div className="remote-phone-meta">
                  Paired Desktop: Workstation · qwen2.5-coder
                </div>
              </div>

              {/* Synced Desktop Shell */}
              <div className="remote-desktop-frame">
                <div className="remote-desktop-bar">
                  <span className="badge badge-gold">Desktop Workstation</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--accent-emerald)' }}>
                    127.0.0.1:11434
                  </span>
                </div>
                <div className="remote-desktop-body">
                  <h4>{current.label} Handler</h4>
                  <p>{current.desktopState}</p>
                  <div className="remote-desktop-audit">
                    <span>Policy: Explicit user authorisation required before file write.</span>
                  </div>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
