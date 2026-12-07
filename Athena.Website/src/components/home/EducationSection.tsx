import React, { useState } from 'react';
import { Reveal } from '@/components/architectural/Reveal';

const JOURNEY_STEPS = [
  {
    step: '01',
    title: 'Assess your skill level',
    status: 'Planned',
    detail:
      'Gauge foundational fluency so prompts, terminology, and scaffolding start where you actually are—never overwhelming beginners or slowing down experienced engineers.',
  },
  {
    step: '02',
    title: 'Choose your interest',
    status: 'Planned',
    detail:
      'Pick practical domains—interactive web apps, JavaScript logic, TypeScript components, or Python scripting—inside real project folders.',
  },
  {
    step: '03',
    title: 'Generate a learning path',
    status: 'Planned',
    detail:
      'Break a multi-part goal into ordered milestones stored locally in athena.data so progress never requires a cloud account.',
  },
  {
    step: '04',
    title: 'Build real projects',
    status: 'Beginner Mode Live',
    detail:
      'Edit real files inside Monaco Editor, run your local project inside ATHENA’s terminal and preview pane, and ask Athena AI to explain rather than obscure.',
  },
  {
    step: '05',
    title: 'Review and improve code',
    status: 'Implemented Today',
    detail:
      'Inspect every AI diff line-by-line, verify runtime errors in Problems and Console panels, and rely on checkpoint snapshots if an experiment breaks.',
  },
  {
    step: '06',
    title: 'Develop independently',
    status: 'Goal',
    detail:
      'Transition from Beginner Mode to full Developer Mode as you internalise structure, debugging instincts, and Git workflows.',
  },
];

export const EducationSection: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const activeStep = JOURNEY_STEPS[activeIndex] ?? JOURNEY_STEPS[0];
  if (!activeStep) return null;

  return (
    <section id="education" className="section">
      <div className="container">
        <Reveal>
          <div className="section-header">
            <span className="section-eyebrow">Education &amp; Learning</span>
            <h2 className="section-title">
              Don’t Just Generate Code.{' '}
              <span className="text-emerald">Understand It.</span>
            </h2>
            <p className="section-subtitle">
              Beginner &amp; Developer mode toggling, checkpoint diffs, and Explain File prompts work
              today in v0.2.0. Structured skill assessments and personalised learning paths expand
              that foundation into a progressive curriculum.
            </p>
          </div>
        </Reveal>

        <div className="edu-journey-layout">
          <Reveal delayMs={60}>
            <div className="edu-steps-grid" role="tablist" aria-label="ATHENA learning journey steps">
              {JOURNEY_STEPS.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={item.step}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`edu-step-card ${isSelected ? 'active' : ''}`}
                    onClick={() => setActiveIndex(idx)}
                  >
                    <div className="edu-step-top">
                      <span className="edu-step-num">{item.step}</span>
                      <span
                        className={`badge ${
                          item.status.includes('Live') || item.status.includes('Implemented')
                            ? 'badge-success'
                            : 'badge-planned'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <strong className="edu-step-title">{item.title}</strong>
                  </button>
                );
              })}
            </div>
          </Reveal>

          <Reveal delayMs={120}>
            <div className="card edu-spotlight" role="tabpanel">
              <div className="edu-spotlight-header">
                <span className="badge badge-gold">Stage {activeStep.step} / 06</span>
                <span
                  className={`badge ${
                    activeStep.status.includes('Live') || activeStep.status.includes('Implemented')
                      ? 'badge-success'
                      : 'badge-planned'
                  }`}
                >
                  {activeStep.status}
                </span>
              </div>
              <h3 className="edu-spotlight-title">{activeStep.title}</h3>
              <p className="edu-spotlight-body">{activeStep.detail}</p>

              <div className="edu-progress-bar" aria-hidden="true">
                {JOURNEY_STEPS.map((st, idx) => (
                  <span
                    key={st.step}
                    className={`edu-progress-pip ${idx <= activeIndex ? 'filled' : ''}`}
                  />
                ))}
              </div>
              <div className="edu-spotlight-note">
                Progressive autonomy metric: move learners toward unassisted debugging rather than
                blind prompt copying.
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
