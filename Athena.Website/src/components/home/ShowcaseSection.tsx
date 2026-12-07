import React, { useState } from 'react';
import {
  Bot,
  Code2,
  Cpu,
  FolderTree,
  GitBranch,
  GraduationCap,
  Sliders,
} from 'lucide-react';
import { Reveal } from '@/components/architectural/Reveal';
import { IdePreview } from '@/components/IdePreview';

type ShowcaseTabId =
  | 'editor'
  | 'assistant'
  | 'local-ai'
  | 'explorer'
  | 'customisation'
  | 'education'
  | 'workflow';

interface ShowcaseItem {
  id: ShowcaseTabId;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  title: string;
  badgeText: string;
  badgeClass: 'badge-success' | 'badge-gold' | 'badge-planned';
  summary: string;
  screenshotSrc?: string;
  screenshotAlt?: string;
  highlights: string[];
}

const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: 'editor',
    label: 'Code Editor',
    icon: Code2,
    title: 'Offline-Bundled Monaco Code Editor',
    badgeText: 'Real Desktop Capture (v0.2.0)',
    badgeClass: 'badge-success',
    summary:
      'Write and inspect code inside offline-bundled Monaco Editor workers with syntax highlighting, minimap, Problems diagnostics, side-by-side DiffEditor, and multi-tab dirty tracking.',
    screenshotSrc: '/screenshots/workbench-editor.png',
    screenshotAlt: 'Real capture of ATHENA.IDE v0.2.0 showing Explorer, Monaco Editor on parthenonLayout.ts, integrated Terminal, and Athena AI panel',
    highlights: [
      'Bundled Monaco workers require zero CDN fetches',
      'Ctrl+S Save, Ctrl+Shift+S Save As, Word Wrap & Problems markers',
      'Direct integration with VS Code Dark+ & Light+ tokens',
    ],
  },
  {
    id: 'assistant',
    label: 'AI Assistant',
    icon: Bot,
    title: 'Context-Bounded Local AI Assistant',
    badgeText: 'Real Desktop Capture (v0.2.0)',
    badgeClass: 'badge-success',
    summary:
      'Ask Athena AI to explain files, generate tests, find bugs, or refactor code using local Ollama models—always previewing diffs and snapping checkpoints before edits.',
    screenshotSrc: '/screenshots/workbench-editor.png',
    screenshotAlt: 'ATHENA.IDE workbench showing the Athena AI right sidebar connected to local qwen2.5-coder:1.5b',
    highlights: [
      'One-click Explain File, Write Tests, Find Bugs, and Refactor prompts',
      'Scope toggles for active file, editor selection, and athena.data local index',
      'Excludes .env*, .pem, .key, and credential files automatically',
    ],
  },
  {
    id: 'local-ai',
    label: 'Local AI Integration',
    icon: Cpu,
    title: 'Offline AI Setup Wizard & Ollama Model Manager',
    badgeText: 'Real Desktop Capture (v0.2.0)',
    badgeClass: 'badge-success',
    summary:
      'Guided 4-stage Readiness Diagnostics inspect RAM/disk/CPU, connect to local Ollama at 127.0.0.1:11434, recommend lightweight models, pull weights, and verify live inference.',
    screenshotSrc: '/screenshots/local-ai-wizard.png',
    screenshotAlt: 'Real capture of ATHENA.IDE Offline AI Setup & Readiness modal verifying system storage and local Ollama connection',
    highlights: [
      'athena.data directory auto-initialization and writability verification',
      'Hardware-aware recommendations from qwen2.5-coder:1.5b (4 GB+) up to 30B',
      'Allows editing offline immediately without waiting for AI downloads',
    ],
  },
  {
    id: 'explorer',
    label: 'Project Explorer',
    icon: FolderTree,
    title: 'Sandboxed Explorer, Search & Integrated Shell',
    badgeText: 'Real Desktop Capture (v0.2.0)',
    badgeClass: 'badge-success',
    summary:
      'Browse local repositories within canonical workspace boundaries, create/rename/delete files safely, inspect local Ollama models & knowledge index, and execute commands in integrated terminal tabs.',
    screenshotSrc: '/screenshots/ollama-models.png',
    screenshotAlt: 'Real capture of ATHENA.IDE showing installed Ollama models, hardware recommendations, athena.data Knowledge Index, Monaco Editor, and Terminal',
    highlights: [
      'Canonical fs.realpathSync checks prevent directory-traversal escapes',
      'Integrated multi-shell terminal + Problems/Output/Debug tabs',
      'Local Git status, staging, diffs, commits, and branch management',
    ],
  },
  {
    id: 'customisation',
    label: 'Customisation',
    icon: Sliders,
    title: 'Workbench Themes, Fonts & athena.data Controls',
    badgeText: 'Real Desktop Capture (v0.2.0)',
    badgeClass: 'badge-success',
    summary:
      'Configure Dark+ or Light+ themes, Beginner or Developer modes, editor font sizes, repair retry caps, active Ollama model, and inspect persistent athena.data disk usage.',
    screenshotSrc: '/screenshots/settings-customization.png',
    screenshotAlt: 'Real capture of ATHENA.IDE Settings & athena.data configuration modal',
    highlights: [
      'Settings persisted cleanly to %APPDATA%/Athena.IDE/athena.data/settings/',
      'Instant switching between Beginner and Developer UI ergonomics',
      'Transparent storage footprint visibility with one-click cache clear',
    ],
  },
  {
    id: 'education',
    label: 'Education Mode',
    icon: GraduationCap,
    title: 'Guided Learning Architecture',
    badgeText: 'Beginner Mode Live · Paths Planned',
    badgeClass: 'badge-gold',
    summary:
      'Beginner Mode is live inside v0.2.0 to simplify UI language and guard edits with checkpoints; structured curriculum paths, quizzes, and adaptive mastery checks are planned roadmap additions.',
    highlights: [
      'Implemented: Plain-language Beginner Mode + Explain / Diff review workflow',
      'Planned: Diagnostic skill assessment (Foundations, Frontend, Backend)',
      'Planned: Milestone challenges that verify code understanding, not copy-paste',
    ],
  },
  {
    id: 'workflow',
    label: 'Development Workflow',
    icon: GitBranch,
    title: 'Six-Stage Inspectable Creation Loop',
    badgeText: 'Interactive Architecture View',
    badgeClass: 'badge-gold',
    summary:
      'Every coding task follows an inspectable, recoverable cycle—combining local Ollama reasoning, human review, local localhost preview, and automatic pre-edit snapshot protection.',
    highlights: [
      'Idea → AI Assistance → Code → Run → Preview → Improve',
      'Bounded repair attempts (default cap: 3) prevent runaway loops',
      'Zero hidden destructive commands without explicit user confirmation',
    ],
  },
];

const WORKFLOW_LOOP = [
  { step: '01', name: 'Idea', note: 'Prompt in Beginner or Developer framing' },
  { step: '02', name: 'AI Assistance', note: 'Local Ollama reasons with safe context' },
  { step: '03', name: 'Code', note: 'Inspectable diff + Monaco manual editing' },
  { step: '04', name: 'Run', note: 'Consent-gated project runner & shell' },
  { step: '05', name: 'Preview', note: 'Isolated 127.0.0.1 preview server' },
  { step: '06', name: 'Improve', note: 'Bounded recovery & checkpoint restore' },
];

export const ShowcaseSection: React.FC = () => {
  const [activeId, setActiveId] = useState<ShowcaseTabId>('editor');
  const [failedSrcs, setFailedSrcs] = useState<Record<string, boolean>>({});
  const active = SHOWCASE_ITEMS.find((item) => item.id === activeId) ?? SHOWCASE_ITEMS[0];
  if (!active) return null;
  const hasWorkingScreenshot = Boolean(active.screenshotSrc && !failedSrcs[active.screenshotSrc]);

  return (
    <section id="showcase" className="section">
      <div className="container">
        <Reveal>
          <div className="section-header section-header-center">
            <span className="section-eyebrow">Product Showcase</span>
            <h2 className="section-title">Meet Your New Development Environment.</h2>
            <p className="section-subtitle">
              Inspect genuine desktop captures from ATHENA.IDE v0.2.0 alongside honest interactive
              previews of roadmap capabilities.
            </p>
          </div>
        </Reveal>

        <Reveal delayMs={80}>
          <div className="showcase-tabs" role="tablist" aria-label="Product showcase views">
            {SHOWCASE_ITEMS.map((item) => {
              const Icon = item.icon;
              const isSelected = item.id === activeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`showcase-tab-btn ${isSelected ? 'active' : ''}`}
                  onClick={() => setActiveId(item.id)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </Reveal>

        <Reveal delayMs={120}>
          <div className="showcase-panel card" role="tabpanel">
            <div className="showcase-panel-top">
              <div>
                <div style={{ marginBottom: '0.55rem' }}>
                  <span className={`badge ${active.badgeClass}`}>{active.badgeText}</span>
                </div>
                <h3 className="showcase-panel-title">{active.title}</h3>
                <p className="showcase-panel-desc">{active.summary}</p>
              </div>
              <ul className="showcase-highlights">
                {active.highlights.map((pt) => (
                  <li key={pt}>{pt}</li>
                ))}
              </ul>
            </div>

            {hasWorkingScreenshot && active.screenshotSrc ? (
              <figure className="showcase-media-frame">
                <div className="showcase-media-bar">
                  <span className="showcase-media-label">
                    Captured directly from ATHENA.IDE v0.2.0 desktop Electron build
                  </span>
                  <span className="showcase-media-dims">1400 × 880</span>
                </div>
                <img
                  src={active.screenshotSrc}
                  alt={active.screenshotAlt}
                  loading="lazy"
                  className="showcase-screenshot-img"
                  onError={() =>
                    setFailedSrcs((prev) =>
                      active.screenshotSrc ? { ...prev, [active.screenshotSrc]: true } : prev
                    )
                  }
                />
              </figure>
            ) : active.id === 'education' ? (
              <div className="showcase-concept-frame" aria-label="Planned Education Mode interactive concept preview">
                <div className="showcase-media-bar">
                  <span className="showcase-media-label">
                    Conceptual Architecture Preview (Curriculum tracks planned; Beginner Mode implemented)
                  </span>
                  <span className="badge badge-planned">Concept Mockup</span>
                </div>
                <div className="concept-edu-grid">
                  <div className="concept-card">
                    <span className="concept-tag">Stage 01 · Diagnostic (Planned)</span>
                    <h4>Foundations Assessment</h4>
                    <p>Short local coding exercise adapts feedback depth between Beginner &amp; Developer tracks.</p>
                  </div>
                  <div className="concept-card active">
                    <span className="concept-tag">Stage 02 · Implemented Today</span>
                    <h4>Explain &amp; Inspect Diff</h4>
                    <p>Review annotated changes side-by-side inside Monaco before committing edits to disk.</p>
                  </div>
                  <div className="concept-card">
                    <span className="concept-tag">Stage 03 · Mastery Check (Planned)</span>
                    <h4>Guided Debug Challenge</h4>
                    <p>Deliberately introduced syntax/import issues train independent problem solving offline.</p>
                  </div>
                </div>
              </div>
            ) : active.id === 'workflow' ? (
              <div className="showcase-concept-frame" aria-label="Six-stage development workflow diagram">
                <div className="showcase-media-bar">
                  <span className="showcase-media-label">
                    Interactive 6-Stage Loop · Supported across HTML, CSS, JavaScript &amp; React/Vite
                  </span>
                  <span className="badge badge-gold">MVP Workflow</span>
                </div>
                <div className="workflow-loop-grid">
                  {WORKFLOW_LOOP.map((step) => (
                    <div key={step.step} className="workflow-loop-card">
                      <span className="workflow-loop-num">{step.step}</span>
                      <strong>{step.name}</strong>
                      <span>{step.note}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : active.id === 'local-ai' || active.id === 'customisation' ? (
              <div className="showcase-concept-frame" aria-label={`${active.title} interactive interface preview`}>
                <div className="showcase-media-bar">
                  <span className="showcase-media-label">
                    ATHENA.IDE v0.2.0 Desktop Module Overview
                  </span>
                  <span className="badge badge-success">Verified v0.2.0</span>
                </div>
                <div className="concept-edu-grid">
                  {active.highlights.map((pt, idx) => (
                    <div key={pt} className={`concept-card ${idx === 0 ? 'active' : ''}`}>
                      <span className="concept-tag">Module 0{idx + 1} · Offline Ready</span>
                      <h4>{active.label}</h4>
                      <p>{pt}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="showcase-concept-frame" aria-label="Interactive ATHENA.IDE workbench simulation">
                <IdePreview />
              </div>
            )}
          </div>
        </Reveal>
      </div>
    </section>
  );
};
