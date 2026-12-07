import React from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '@/components/BrandMark';
import { FriezeDivider } from '@/components/architectural/ParthenonGeometry';
import './Footer.css';

export const Footer: React.FC = () => {
  return (
    <footer className="site-footer">
      <div className="footer-frieze-wrap">
        <FriezeDivider label="ATHENA · PARTHENON ARCHITECTURE × LOCAL AI" />
      </div>

      <div className="container">
        <div className="footer-grid">
          <div className="footer-brand-col">
            <BrandMark showTag />
            <p className="footer-tagline">Your Ideas. Your Intelligence. Your Code.</p>
            <p className="footer-brand-desc">
              An offline-first, AI-powered desktop development environment engineered around
              local Ollama inference, strict workspace boundaries, and educational clarity.
            </p>
          </div>

          <div>
            <h2 className="footer-heading">Platform</h2>
            <ul className="footer-list">
              <li>
                <Link to="/#pillars" className="footer-link">
                  Features &amp; Six Pillars
                </Link>
              </li>
              <li>
                <Link to="/#showcase" className="footer-link">
                  Product Showcase
                </Link>
              </li>
              <li>
                <Link to="/#remote" className="footer-link">
                  ATHENA.REMOTE Concept
                </Link>
              </li>
              <li>
                <Link to="/download" className="footer-link">
                  Downloads
                </Link>
              </li>
              <li>
                <Link to="/releases" className="footer-link">
                  Releases
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="footer-heading">Documentation</h2>
            <ul className="footer-list">
              <li>
                <Link to="/docs" className="footer-link">
                  Guide Overview
                </Link>
              </li>
              <li>
                <Link to="/docs#local-ai-setup" className="footer-link">
                  Local AI Setup
                </Link>
              </li>
              <li>
                <Link to="/docs#code-signing" className="footer-link">
                  Windows Verification
                </Link>
              </li>
              <li>
                <Link to="/docs#troubleshooting" className="footer-link">
                  Troubleshooting
                </Link>
              </li>
              <li>
                <Link to="/docs#faq" className="footer-link">
                  FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="footer-heading">Project &amp; Source</h2>
            <ul className="footer-list">
              <li>
                <Link to="/about" className="footer-link">
                  About &amp; Research
                </Link>
              </li>
              <li>
                <a
                  href="https://github.com/Chandan11op/ATHENA.IDE"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="footer-link"
                >
                  GitHub Repository
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/Chandan11op/ATHENA.IDE/releases"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="footer-link"
                >
                  GitHub Releases
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/Chandan11op/ATHENA.IDE/issues"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="footer-link"
                >
                  GitHub Issues
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <span>
            © 2026 ATHENA.IDE Contributors — Offline-First AI Desktop Development Environment
          </span>
          <span>Aavishkar 2026–27 Research &amp; Engineering Initiative</span>
        </div>
      </div>
    </footer>
  );
};
