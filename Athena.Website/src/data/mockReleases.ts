import { Release } from '@/types/release';

/**
 * Verified baseline release catalog containing ATHENA.IDE version history (`v0.2.0` + `v0.1.0`).
 * Used when live GitHub Releases cannot be reached anonymously (for example when the GitHub repository
 * is currently Private or rate-limited) or when local `/release` binaries are unavailable.
 */
export const MOCK_RELEASES: Release[] = [
  {
    id: 'rel-0.2.0',
    version: '0.2.0',
    tag: 'v0.2.0',
    title: 'ATHENA.IDE v0.2.0 — Early Development Release (Windows x64)',
    description:
      'First verified Windows 10/11 (x64) desktop release of ATHENA.IDE built on Electron 34, React 19, TypeScript, Monaco Editor, integrated xterm.js terminal, local Git, and offline Ollama AI integration.',
    releaseDate: '2026-11-28T00:00:00.000Z',
    releaseNotes:
      'v0.2.0 delivers the Windows x64 NSIS setup installer and portable executable. Installers are currently unsigned (Smart App Control may block and SmartScreen may warn); verify SHA-256 checksums before launching and install local Ollama separately for offline AI inference.',
    changelog: {
      newFeatures: [
        'VS Code-inspired workbench with Activity Bar, Explorer, Command Palette (Ctrl+Shift+P), and multi-tab Monaco Editor.',
        'Offline AI Setup Wizard with hardware inspection, Ollama discovery/startup, model download progress, and 9-state Readiness Diagnostics.',
        'Sandboxed Workspace Explorer & Search with canonical path validation and automatic exclusion of .env* and private key files.',
        'Integrated multi-session xterm.js terminal, local 127.0.0.1 static preview server, and local Git source control.',
      ],
      improvements: [
        'Side-by-side Monaco DiffEditor for safe AI change inspection before applying edits.',
        'Structured athena.data persistence directory and Beginner / Developer mode switching.',
      ],
      bugFixes: [
        'Hardened Electron context isolation, preload IPC bridge validation, and packaged Windows x64 distribution targets.',
      ],
    },
    releaseChannel: 'stable',
    isPrerelease: false,
    releaseUrl: 'https://github.com/Chandan11op/ATHENA.IDE/releases/tag/v0.2.0',
    signing: {
      status: 'unsigned',
      publisher: null,
      issuer: null,
      timestamped: false,
      smartAppControlCompatible: false,
    },
    compatibility: {
      osRequirements: {
        windows: 'Windows 10 / 11 (64-bit, x64) — NSIS Setup & Portable builds',
        macos: null,
        linux: null,
      },
      minRamGb: 8,
      recommendedRamGb: 16,
      ollamaRequired: true,
      recommendedModels: ['qwen2.5-coder:1.5b', 'qwen2.5-coder:7b'],
    },
    assets: [
      {
        id: 'asset-0.2.0-setup',
        platform: 'windows',
        architecture: 'x64',
        fileName: 'Athena.IDE-0.2.0-win-x64-setup.exe',
        downloadUrl:
          'https://github.com/Chandan11op/ATHENA.IDE/releases/download/v0.2.0/Athena.IDE-0.2.0-win-x64-setup.exe',
        fileSizeBytes: 104759330,
        checksumSha256:
          'a97f7fa0cebca7beb0f548bfdd3c7a5e0f6fdd4415709c63a36cb2ccde848573',
        assetType: 'installer',
        installerFormat: 'NSIS Setup',
      },
      {
        id: 'asset-0.2.0-portable',
        platform: 'windows',
        architecture: 'x64',
        fileName: 'Athena.IDE-0.2.0-win-x64-portable.exe',
        downloadUrl:
          'https://github.com/Chandan11op/ATHENA.IDE/releases/download/v0.2.0/Athena.IDE-0.2.0-win-x64-portable.exe',
        fileSizeBytes: 90849375,
        checksumSha256:
          'eee78738611458d6750ca54a2da80f7237a2a72f4702e3b608636c8bc086f5aa',
        assetType: 'portable',
        installerFormat: 'Portable EXE',
      },
    ],
  },
  {
    id: 'rel-0.1.0',
    version: '0.1.0',
    tag: 'v0.1.0',
    title: 'ATHENA.IDE v0.1.0 — Secure Desktop Shell (Prototype)',
    description:
      'Initial Electron, React 19, TypeScript, and Vite desktop shell prototype with local Ollama detection, workspace path sandboxing, and Beginner/Developer modes.',
    releaseDate: '2026-11-20T00:00:00.000Z',
    releaseNotes:
      'Establishes the M0/M1 desktop foundation: hardened Electron context isolation, secure preload IPC bridge, sensitive file protection, dark theme synchronization, and local Ollama availability checks at http://127.0.0.1:11434.',
    changelog: {
      newFeatures: [
        'Hardened Electron main process with context isolation and secure preload bridge.',
        'Local Ollama runtime detection (http://127.0.0.1:11434) with offline onboarding guidance.',
        'Beginner Mode and Developer Mode switching with persistent settings.',
        'Native workspace directory picker with path sandboxing and sensitive file exclusions.',
      ],
      improvements: [
        'System metrics inspection and automated security/integration test suite via Vitest.',
      ],
      bugFixes: [],
    },
    releaseChannel: 'alpha',
    isPrerelease: true,
    releaseUrl: 'https://github.com/Chandan11op/ATHENA.IDE/releases/tag/v0.1.0',
    signing: {
      status: 'unsigned',
      publisher: null,
      issuer: null,
      timestamped: false,
      smartAppControlCompatible: false,
    },
    compatibility: {
      osRequirements: {
        windows: 'Windows 10 / 11 (64-bit) — Initial Prototype Target',
        macos: null,
        linux: null,
      },
      minRamGb: 8,
      recommendedRamGb: 16,
      ollamaRequired: true,
      recommendedModels: ['qwen2.5-coder:1.5b'],
    },
    assets: [],
  },
];
