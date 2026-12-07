import React from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Download,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useLatestRelease } from '@/hooks/useReleases';
import { formatBytes, formatReleaseDate } from '@/utils/format';
import { Reveal } from '@/components/architectural/Reveal';

export const DownloadCtaSection: React.FC = () => {
  const { status, data: latest } = useLatestRelease();
  const winInstaller = latest?.assets.find(
    (asset) => asset.platform === 'windows' && asset.assetType === 'installer'
  );
  const isSigned =
    latest?.signing?.status === 'signed' && Boolean(latest.signing.publisher);

  return (
    <section id="download-cta" className="section section-banded">
      <div className="container">
        <Reveal>
          <div className="download-cta-shell">
            <div className="download-cta-left">
              <span className="section-eyebrow">Begin Building Offline</span>
              <h2 className="section-title" style={{ marginBottom: 'var(--space-3)' }}>
                Your Next Idea Starts Here.
              </h2>
              <p className="section-subtitle" style={{ marginBottom: 'var(--space-6)' }}>
                Download the desktop release for Windows 10/11 (x64), verify SHA-256 checksums,
                and connect a local Ollama model cleanly offline.
              </p>

              <div className="download-meta-pills">
                <span className="badge badge-gold">
                  {status === 'ready' && latest
                    ? `Version ${latest.tag} (${formatReleaseDate(latest.releaseDate)})`
                    : 'Current Target: Windows 10 / 11 (x64)'}
                </span>
                {status === 'ready' && latest && (
                  <span className={`badge ${isSigned ? 'badge-success' : 'badge-warning'}`}>
                    {isSigned ? (
                      <>
                        <ShieldCheck size={12} /> Verified Publisher: {latest.signing?.publisher}
                      </>
                    ) : (
                      <>
                        <ShieldAlert size={12} /> Signature: Unsigned Build
                      </>
                    )}
                  </span>
                )}
                <span className="badge">macOS &amp; Linux: Not Yet Published</span>
              </div>

              <div className="download-cta-actions">
                <Link to="/download" className="btn btn-primary btn-lg btn-responsive-full">
                  <Download size={18} />
                  Download ATHENA.IDE
                  {winInstaller?.fileSizeBytes ? ` (${formatBytes(winInstaller.fileSizeBytes)})` : ''}
                </Link>
                <Link to="/docs" className="btn btn-secondary btn-lg btn-responsive-full">
                  <BookOpen size={17} />
                  Documentation
                </Link>
                <a
                  href="https://github.com/Chandan11op/ATHENA.IDE"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-lg btn-responsive-full"
                >
                  GitHub Repository
                  <ExternalLink size={15} />
                </a>
              </div>
            </div>

            <div className="download-cta-guide card">
              <h3 className="guide-heading">Quick Installation Guidance</h3>
              <ol className="guide-steps">
                <li>
                  Download <strong>{winInstaller?.fileName ?? 'Athena.IDE-0.2.0-win-x64-setup.exe'}</strong> from the Download portal.
                </li>
                <li>
                  Verify SHA-256 via PowerShell <code>Get-FileHash</code> before launching (Windows Smart App Control may warn on unsigned v0.2.0 binaries).
                </li>
                <li>
                  Install Node.js LTS, Git, and Ollama, then run <code>ollama pull qwen2.5-coder:1.5b</code> via the in-app Setup Wizard.
                </li>
              </ol>
              <Link to="/download" className="guide-link">
                View full checksums, portable build &amp; requirements →
              </Link>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};
