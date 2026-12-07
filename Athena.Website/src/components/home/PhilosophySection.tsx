import React from 'react';
import { Reveal } from '@/components/architectural/Reveal';

const AXIOMS = [
  {
    numeral: 'I',
    title: 'Intelligence should be accessible.',
    detail:
      'Powerful coding assistance should not require costly cloud seats or high-friction setups for students and independent builders.',
  },
  {
    numeral: 'II',
    title: 'Developers should control their tools.',
    detail:
      'Inspect every diff, keep your editor, choose your model, and store workspace state locally under explicit directory rules.',
  },
  {
    numeral: 'III',
    title: 'Privacy should matter.',
    detail:
      'Source files stay inside sandboxed workspaces while local Ollama models execute on loopback addresses—never forced onto external servers.',
  },
  {
    numeral: 'IV',
    title: 'Development should not stop because the internet does.',
    detail:
      'Once runtime prerequisites and weights are on disk, coding, local previews, Git workflows, and inference continue cleanly offline.',
  },
  {
    numeral: 'V',
    title: 'Learning should create independent programmers, not AI dependency.',
    detail:
      'ATHENA pairs Beginner and Developer modes with checkpoints and transparent explanations so learners master why code works.',
  },
];

export const PhilosophySection: React.FC = () => {
  return (
    <section id="philosophy" className="section">
      <div className="container">
        <div className="philosophy-layout">
          <div className="philosophy-left">
            <Reveal>
              <span className="section-eyebrow">The Philosophy</span>
              <h2 className="section-title">
                Built on Intelligence.{' '}
                <span className="text-gold">Designed for Independence.</span>
              </h2>
              <p className="section-subtitle" style={{ marginBottom: 'var(--space-6)' }}>
                Inspired by classical architectural harmony and built for modern local compute,
                ATHENA.IDE rejects fragile cloud lock-in in favor of clarity, craftsmanship,
                and control.
              </p>
            </Reveal>

            <Reveal delayMs={100}>
              <div className="philosophy-plaque card">
                <div className="plaque-header">
                  <span className="badge badge-gold">Architectural Proportion</span>
                  <span className="plaque-ratio">1 : 1.618 · Local Sovereignty</span>
                </div>
                <div className="plaque-metrics">
                  <div>
                    <div className="plaque-key">Execution Surface</div>
                    <div className="plaque-val">Electron 34 · Offline Monaco · xterm</div>
                  </div>
                  <div>
                    <div className="plaque-key">Inference Bridge</div>
                    <div className="plaque-val">http://127.0.0.1:11434 (Ollama)</div>
                  </div>
                  <div>
                    <div className="plaque-key">State Ownership</div>
                    <div className="plaque-val">athena.data · Checkpoints &amp; Index</div>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>

          <div className="philosophy-right">
            {AXIOMS.map((axiom, idx) => (
              <Reveal key={axiom.numeral} delayMs={idx * 70}>
                <article className="axiom-card">
                  <span className="axiom-numeral" aria-hidden="true">
                    {axiom.numeral}
                  </span>
                  <div>
                    <h3 className="axiom-title">{axiom.title}</h3>
                    <p className="axiom-detail">{axiom.detail}</p>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
