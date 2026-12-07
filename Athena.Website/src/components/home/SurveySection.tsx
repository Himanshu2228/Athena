import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, BookOpen, Star } from 'lucide-react';
import { useCountUp, useInView } from '@/hooks/useMotion';
import { Reveal } from '@/components/architectural/Reveal';

export const SurveySection: React.FC = () => {
  const { ref, inView } = useInView(0.2);

  const countRespondents = useCountUp(214, inView, 0, 1000);
  const countUsers = useCountUp(197, inView, 0, 1000);
  const pctUsed = useCountUp(92, inView, 0, 1000);
  const avgRating = useCountUp(4.3, inView, 2, 1100);
  const pctFourFive = useCountUp(88, inView, 0, 1050);
  const pctOffline = useCountUp(92, inView, 0, 1050);

  return (
    <section id="survey" className="section section-banded">
      <div className="container" ref={ref}>
        <Reveal>
          <div className="section-header">
            <span className="section-eyebrow">Student Survey &amp; Impact</span>
            <h2 className="section-title">
              Built for Developers.{' '}
              <span className="text-gold">Validated by Students.</span>
            </h2>
            <p className="section-subtitle">
              Real project evaluation survey figures gathered from student participants testing
              ATHENA.IDE workflows—highlighting offline reliability and approachable local coding.
            </p>
          </div>
        </Reveal>

        <div className="survey-grid">
          <Reveal delayMs={40}>
            <article className="card survey-stat-card">
              <span className="survey-label">Total Respondents</span>
              <div className="survey-number">{countRespondents}</div>
              <p className="survey-note">Surveyed student &amp; developer participants</p>
              <div className="survey-bar-track" aria-hidden="true">
                <div className="survey-bar-fill gold" style={{ width: inView ? '100%' : '0%' }} />
              </div>
            </article>
          </Reveal>

          <Reveal delayMs={80}>
            <article className="card survey-stat-card">
              <span className="survey-label">Used ATHENA.IDE</span>
              <div className="survey-number">
                {countUsers}{' '}
                <span className="survey-number-sub">({pctUsed}%)</span>
              </div>
              <p className="survey-note">197 out of 214 respondents hands-on tested ATHENA.IDE</p>
              <div className="survey-bar-track" aria-hidden="true">
                <div className="survey-bar-fill green" style={{ width: inView ? '92%' : '0%' }} />
              </div>
            </article>
          </Reveal>

          <Reveal delayMs={120}>
            <article className="card survey-stat-card featured">
              <span className="survey-label">
                <Star size={13} color="var(--accent-gold)" aria-hidden="true" /> Average Rating
              </span>
              <div className="survey-number gold">
                {avgRating} <span className="survey-number-sub">/ 5</span>
              </div>
              <p className="survey-note">88% rated ATHENA.IDE 4 or 5 stars</p>
              <div className="survey-bar-track" aria-hidden="true">
                <div className="survey-bar-fill gold" style={{ width: inView ? '86%' : '0%' }} />
              </div>
            </article>
          </Reveal>

          <Reveal delayMs={160}>
            <article className="card survey-stat-card">
              <span className="survey-label">Positive Ratings (4–5★)</span>
              <div className="survey-number">{pctFourFive}%</div>
              <p className="survey-note">Strong satisfaction across beginner &amp; code workflows</p>
              <div className="survey-bar-track" aria-hidden="true">
                <div className="survey-bar-fill gold" style={{ width: inView ? '88%' : '0%' }} />
              </div>
            </article>
          </Reveal>

          <Reveal delayMs={200} className="survey-wide-card">
            <article className="card survey-highlight-panel">
              <div className="survey-highlight-copy">
                <span className="badge badge-accent">
                  <BarChart3 size={12} aria-hidden="true" /> Offline Coding Approval
                </span>
                <h3>{pctOffline}% liked coding cleanly offline</h3>
                <p>
                  Consistent response across low-connectivity campus environments: local editing,
                  local previews, and local Ollama inference mean students are never stalled by
                  network dropouts or API rate caps.
                </p>
                <div className="survey-links">
                  <Link to="/about" className="btn btn-secondary btn-sm">
                    Project Research Context
                    <ArrowRight size={14} />
                  </Link>
                  <Link to="/docs" className="btn btn-ghost btn-sm">
                    <BookOpen size={14} />
                    Read Documentation
                  </Link>
                </div>
              </div>

              <div className="survey-visual-rings" aria-label="92% offline approval visualization">
                <svg viewBox="0 0 120 120" className="survey-ring-svg">
                  <circle
                    cx="60"
                    cy="60"
                    r="48"
                    fill="none"
                    stroke="var(--border-subtle)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="48"
                    fill="none"
                    stroke="var(--accent-emerald)"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray="301.59"
                    strokeDashoffset={inView ? 301.59 * (1 - 0.92) : 301.59}
                    transform="rotate(-90 60 60)"
                    style={{ transition: 'stroke-dashoffset 1.1s var(--ease-architectural)' }}
                  />
                  <text
                    x="60"
                    y="57"
                    textAnchor="middle"
                    fill="var(--text-primary)"
                    fontFamily="var(--font-display)"
                    fontSize="22"
                    fontWeight="700"
                  >
                    {pctOffline}%
                  </text>
                  <text
                    x="60"
                    y="75"
                    textAnchor="middle"
                    fill="var(--text-muted)"
                    fontFamily="var(--font-mono)"
                    fontSize="8.5"
                  >
                    OFFLINE OK
                  </text>
                </svg>
              </div>
            </article>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
