import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const RELEASE_DIR = path.resolve(__dirname, '..', 'release');

const LOCAL_ASSET_SPECS = [
  {
    id: 'asset-0.2.0-setup',
    fileName: 'Athena.IDE-0.2.0-win-x64-setup.exe',
    assetType: 'installer' as const,
    installerFormat: 'NSIS Setup',
  },
  {
    id: 'asset-0.2.0-portable',
    fileName: 'Athena.IDE-0.2.0-win-x64-portable.exe',
    assetType: 'portable' as const,
    installerFormat: 'Portable EXE',
  },
];

const cachedHashes = new Map<string, { size: number; sha256: string }>();

function getFileMeta(filePath: string): { size: number; sha256: string } | null {
  if (!fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  const cacheKey = `${filePath}:${stat.size}:${stat.mtimeMs}`;
  const hit = cachedHashes.get(cacheKey);
  if (hit) return hit;

  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  const result = { size: stat.size, sha256: hash.digest('hex') };
  cachedHashes.set(cacheKey, result);
  return result;
}

function buildLocalReleasePayload() {
  const assets = LOCAL_ASSET_SPECS.map((spec) => {
    const fullPath = path.join(RELEASE_DIR, spec.fileName);
    const meta = getFileMeta(fullPath);
    if (!meta) return null;
    return {
      id: spec.id,
      platform: 'windows',
      architecture: 'x64',
      fileName: spec.fileName,
      downloadUrl: `/local-downloads/${encodeURIComponent(spec.fileName)}`,
      fileSizeBytes: meta.size,
      checksumSha256: meta.sha256,
      assetType: spec.assetType,
      installerFormat: spec.installerFormat,
    };
  }).filter(Boolean);

  if (assets.length === 0) {
    return null;
  }

  return {
    source: 'local-release',
    fetchedAt: new Date().toISOString(),
    releases: [
      {
        id: 'rel-0.2.0',
        version: '0.2.0',
        tag: 'v0.2.0',
        title: 'ATHENA.IDE v0.2.0 — Early Development Release (Windows x64)',
        description:
          'First verified Windows 10/11 (x64) desktop release of ATHENA.IDE built on Electron 34, React 19, TypeScript, Monaco Editor, integrated xterm.js terminal, local Git, and offline Ollama AI integration.',
        releaseDate: '2026-11-28T15:38:36.053Z',
        releaseNotes:
          'v0.2.0 delivers the Windows x64 NSIS setup installer and portable executable served directly from verified build outputs in /release. Installers are currently unsigned; verify SHA-256 checksums before running.',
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
        assets,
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
          'Establishes the M0/M1 desktop foundation: hardened Electron context isolation, secure preload IPC bridge, sensitive file protection, dark/light themes, and local Ollama availability checks at http://127.0.0.1:11434.',
        changelog: {
          newFeatures: [
            'Hardened Electron main process with context isolation and secure preload bridge.',
            'Local Ollama runtime detection (http://127.0.0.1:11434) with offline onboarding guidance.',
            'Beginner Mode and Developer Mode switching with persistent settings.',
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
            windows: 'Windows 10 / 11 (64-bit) — Initial Prototype Build',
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
    ],
  };
}

function attachReleaseMiddleware(middlewares: {
  use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void;
}) {
  middlewares.use((req, res, next) => {
    const rawUrl = (req.url || '').split('?')[0];

    if (rawUrl === '/api/local-releases') {
      const payload = buildLocalReleasePayload();
      if (!payload) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ source: 'unavailable', releases: [] }));
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(payload));
      return;
    }

    if (rawUrl.startsWith('/local-downloads/')) {
      const requestedName = decodeURIComponent(rawUrl.slice('/local-downloads/'.length));
      const matched = LOCAL_ASSET_SPECS.find((s) => s.fileName === requestedName);
      if (!matched) {
        res.statusCode = 404;
        res.end('Installer file not found.');
        return;
      }
      const fullPath = path.join(RELEASE_DIR, matched.fileName);
      if (!fs.existsSync(fullPath)) {
        res.statusCode = 404;
        res.end('Installer binary missing from /release.');
        return;
      }

      const stat = fs.statSync(fullPath);
      res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
      res.setHeader('Content-Disposition', `attachment; filename="${matched.fileName}"`);
      res.setHeader('Accept-Ranges', 'bytes');

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
        const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
        const start = startStr ? Number.parseInt(startStr, 10) : 0;
        const end = endStr ? Number.parseInt(endStr, 10) : stat.size - 1;
        if (start >= 0 && end < stat.size && start <= end) {
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          fs.createReadStream(fullPath, { start, end }).pipe(res);
          return;
        }
      }

      res.statusCode = 200;
      res.setHeader('Content-Length', String(stat.size));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    next();
  });
}

function localReleaseDownloadsPlugin(): Plugin {
  return {
    name: 'athena-local-release-downloads',
    configureServer(server) {
      attachReleaseMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachReleaseMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), localReleaseDownloadsPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5174,
  },
});
