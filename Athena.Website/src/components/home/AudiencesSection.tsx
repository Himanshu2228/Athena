import React from 'react';
import {
  BookOpenCheck,
  Building2,
  Code,
  Compass,
  GraduationCap,
  Users,
} from 'lucide-react';
import { Reveal } from '@/components/architectural/Reveal';

const AUDIENCES = [
  {
    icon: GraduationCap,
    role: 'Students',
    tag: 'Primary Research Cohort',
    summary:
      'Practice coding for labs, hackathons, and coursework even when campus internet is unavailable—without paying per-token API fees.',
    fit: 'Available in v0.2.0',
  },
  {
    icon: Compass,
    role: 'Beginner Programmers',
    tag: 'Guided Clarity',
    summary:
      'Use Beginner Mode plain-language framing, inspect step-by-step diffs before applying changes, and recover effortlessly from mistakes via checkpoints.',
    fit: 'Available in v0.2.0',
  },
  {
    icon: Code,
    role: 'Professional Developers',
    tag: 'Full Sovereignty',
    summary:
      'Switch cleanly into Developer Mode with full Monaco workers, integrated shell tabs, local Git tools, strict .env exclusions, and local Ollama models.',
    fit: 'Available in v0.2.0',
  },
  {
    icon: BookOpenCheck,
    role: 'Educators',
    tag: 'Transparent Learning',
    summary:
      'Assign reproducible local projects with inspectable code explanations today; upcoming Education Mode curriculum tracks add milestone assessments.',
    fit: 'Modes Live · Paths Planned',
  },
  {
    icon: Users,
    role: 'Development Teams',
    tag: 'Future Collaboration',
    summary:
      'Use local Git & optional encrypted GitHub workflows now, preparing for upcoming shared workspaces and role-based review approvals.',
    fit: 'Git Live · Sync Planned',
  },
  {
    icon: Building2,
    role: 'Organisations',
    tag: 'Private Infrastructure',
    summary:
      'Eliminate third-party code exfiltration via local loopback inference today, with institutional auth and custom server management on the roadmap.',
    fit: 'Endpoint Live · Server Planned',
  },
];

export const AudiencesSection: React.FC = () => {
  return (
    <section id="audiences" className="section">
      <div className="container">
        <Reveal>
          <div className="section-header section-header-center">
            <span className="section-eyebrow">Who Is ATHENA For?</span>
            <h2 className="section-title">
              Engineered for every stage of technical craft
            </h2>
            <p className="section-subtitle">
              One cohesive offline workbench—adapting from a student’s very first file to private
              engineering workflows.
            </p>
          </div>
        </Reveal>

        <div className="audiences-grid">
          {AUDIENCES.map((aud, idx) => {
            const Icon = aud.icon;
            return (
              <Reveal key={aud.role} delayMs={idx * 55}>
                <article className="card card-interactive audience-card">
                  <div className="audience-top">
                    <div className="audience-icon">
                      <Icon size={18} aria-hidden="true" />
                    </div>
                    <span className="audience-tag">{aud.tag}</span>
                  </div>
                  <h3 className="audience-title">{aud.role}</h3>
                  <p className="audience-desc">{aud.summary}</p>
                  <div className="audience-foot">
                    <span
                      className={`badge ${
                        aud.fit.startsWith('Available') ? 'badge-success' : 'badge-gold'
                      }`}
                    >
                      {aud.fit}
                    </span>
                  </div>
                </article>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
};
