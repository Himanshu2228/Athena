import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  FileCode2,
  FolderOpen,
  ShieldCheck,
  Terminal,
  WifiOff,
} from 'lucide-react';
import './IdePreview.css';

type PreviewFileId = 'harmony' | 'app' | 'config';

const PREVIEW_FILES: Record<
  PreviewFileId,
  { name: string; lines: string[]; aiPrompt: string; aiReplyBeginner: string; aiReplyDev: string }
> = {
  harmony: {
    name: 'src/parthenonLayout.ts',
    lines: [
      'export interface DoricProportions {',
      '  columnsFront: number;',
      '  columnsSide: number;',
      '  goldenRatio: number;',
      '}',
      '',
      'export function computeOrder(spanMeters: number): DoricProportions {',
      '  const columnsFront = 8;',
      '  return {',
      '    columnsFront,',
      '    columnsSide: columnsFront * 2 + 1,',
      '    goldenRatio: Number((spanMeters * 1.618).toFixed(3)),',
      '  };',
      '}',
    ],
    aiPrompt: 'Add input validation so spanMeters <= 0 returns a clear error instead of negative ratios.',
    aiReplyBeginner:
      'I can add a check in computeOrder, save a checkpoint snapshot first, and let you review the exact diff before saving.',
    aiReplyDev:
      'Patch ready for src/parthenonLayout.ts via qwen2.5-coder:1.5b (http://127.0.0.1:11434). Checkpoint #14 staged.',
  },
  app: {
    name: 'src/App.tsx',
    lines: [
      "import { useState } from 'react';",
      "import { computeOrder } from './parthenonLayout';",
      '',
      'export function StudioPreview() {',
      '  const [span, setSpan] = useState(30.88);',
      '  const order = computeOrder(span);',
      '',
      '  return (',
      '    <main className="marble-panel">',
      '      <h1>Colonnade {order.columnsFront} × {order.columnsSide}</h1>',
      '      <button onClick={() => setSpan((s) => s + 1)}>Refine</button>',
      '    </main>',
      '  );',
      '}',
    ],
    aiPrompt: 'Explain what StudioPreview renders and verify it compiles offline.',
    aiReplyBeginner:
      'StudioPreview keeps span in React state and updates the column dimensions whenever you click Refine—no cloud calls needed.',
    aiReplyDev:
      'Local TypeScript + Vite preview active on http://127.0.0.1:4173. Zero outbound telemetry or cloud endpoints.',
  },
  config: {
    name: 'athena.config.json',
    lines: [
      '{',
      '  "ollamaEndpoint": "http://127.0.0.1:11434",',
      '  "selectedModel": "qwen2.5-coder:1.5b",',
      '  "autoCheckpoint": true,',
      '  "maxRepairRetries": 3,',
      '  "excludeSensitivePatterns": [".env*", "*.pem", "*.key"]',
      '}',
    ],
    aiPrompt: 'Confirm which workspace files are excluded from local AI context.',
    aiReplyBeginner:
      'Secret files such as .env and private key files (.pem, .key) are excluded automatically so they stay out of prompts.',
    aiReplyDev:
      'Verified SENSITIVE_FILE_PATTERNS + isPathInsideWorkspace canonical path checks enforced in Electron main process.',
  },
};

export const IdePreview: React.FC = () => {
  const [activeFile, setActiveFile] = useState<PreviewFileId>('harmony');
  const [mode, setMode] = useState<'beginner' | 'developer'>('developer');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const current = PREVIEW_FILES[activeFile];

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-py * 2.8).toFixed(2)),
      ry: Number((px * 3.4).toFixed(2)),
    });
  };

  return (
    <div
      className="ide-stage"
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
    >
      {/* Subtle floating telemetry badges anchored thoughtfully around centerpiece */}
      <div className="ide-floating-chip ide-floating-left" aria-hidden="true">
        <Cpu size={14} color="var(--accent-emerald)" />
        <span>
          <strong>Ollama Local</strong> · 127.0.0.1:11434
        </span>
      </div>

      <div className="ide-floating-chip ide-floating-right" aria-hidden="true">
        <ShieldCheck size={14} color="var(--athena-gold)" />
        <span>
          <strong>Checkpoint #14</strong> · Pre-Edit Snapshot
        </span>
      </div>

      <div
        className="ide-preview-shell"
        role="region"
        aria-label="Interactive simulation of the ATHENA.IDE desktop workbench"
        style={{
          transform: `perspective(1400px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        }}
      >
        <div className="ide-titlebar">
          <div className="ide-titlebar-left">
            <div className="ide-window-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <span className="ide-brand-pill">ATHENA.IDE</span>
            <span className="ide-illustrative-tag">Interactive Interface Simulation</span>
          </div>

          <div className="ide-titlebar-right">
            <div className="ide-mode-switch" role="group" aria-label="Workbench Mode">
              <button
                type="button"
                className={`ide-mode-btn ${mode === 'beginner' ? 'active' : ''}`}
                onClick={() => setMode('beginner')}
                aria-pressed={mode === 'beginner'}
              >
                Beginner
              </button>
              <button
                type="button"
                className={`ide-mode-btn ${mode === 'developer' ? 'active' : ''}`}
                onClick={() => setMode('developer')}
                aria-pressed={mode === 'developer'}
              >
                Developer
              </button>
            </div>
            <span className="ide-ollama-pill">
              <WifiOff size={12} aria-hidden="true" />
              Offline Ready
            </span>
          </div>
        </div>

        <div className="ide-workbench">
          <aside className="ide-sidebar" aria-label="Simulated workspace explorer">
            <div className="ide-pane-label">
              <FolderOpen size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Explorer
            </div>
            <div className="ide-file-list">
              {(Object.keys(PREVIEW_FILES) as PreviewFileId[]).map((fileId) => (
                <button
                  key={fileId}
                  type="button"
                  className={`ide-file-btn ${activeFile === fileId ? 'active' : ''}`}
                  onClick={() => setActiveFile(fileId)}
                >
                  <FileCode2 size={13} aria-hidden="true" />
                  <span>{PREVIEW_FILES[fileId].name}</span>
                </button>
              ))}
            </div>
          </aside>

          <div className="ide-editor-col">
            <div className="ide-tabs">
              <span className="ide-tab active">{current.name}</span>
              <span className="ide-tab-meta">Monaco · UTF-8</span>
            </div>

            <div className="ide-code-area" role="region" aria-label="Simulated code editor">
              {current.lines.map((line, index) => (
                <div key={index} className="ide-code-line">
                  <span className="ide-line-num">{index + 1}</span>
                  <code>{line || ' '}</code>
                </div>
              ))}
            </div>

            <div className="ide-bottom-panel">
              <span>
                <Terminal size={12} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                {mode === 'beginner'
                  ? 'Guided checkpoint active · Local workspace isolated'
                  : 'PS C:\\workspace> vite build · 0 external network calls'}
              </span>
              <span style={{ color: 'var(--athena-gold)' }}>
                Mode: {mode === 'beginner' ? 'Beginner' : 'Developer'}
              </span>
            </div>
          </div>

          <aside className="ide-chat" aria-label="Simulated local AI assistant">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <div className="ide-pane-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Athena AI</span>
                <span style={{ color: 'var(--accent-emerald)' }}>127.0.0.1</span>
              </div>
              <div className="ide-chat-msg user">{current.aiPrompt}</div>
              <div className="ide-chat-msg assistant">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem', color: 'var(--athena-gold)', fontSize: '10.5px', fontFamily: 'var(--font-mono)' }}>
                  <CheckCircle2 size={12} />
                  <span>Diff Preview · Checkpoint Guarded</span>
                </div>
                {mode === 'beginner' ? current.aiReplyBeginner : current.aiReplyDev}
              </div>
            </div>
            <div className="ide-chat-footer">
              Model: qwen2.5-coder:1.5b · Localhost Only
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
