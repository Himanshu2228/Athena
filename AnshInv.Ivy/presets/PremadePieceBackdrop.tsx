import React, { useEffect, useRef, useState } from 'react';
import { mount } from '../ascii-main/src/mount.ts';
import type { Piece } from '../ascii-main/src/types.ts';
import {
  loadAsciiMagicPiece,
  loadAsciiRestPiece,
  type AsciiMagicPieceModule,
} from './premadeCatalog.js';

interface AsciiRestBackdropProps {
  pieceId: string;
  stageFit?: 'contain' | 'cover';
}

export const AsciiRestBackdrop: React.FC<AsciiRestBackdropProps> = ({ pieceId, stageFit = 'contain' }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [piece, setPiece] = useState<Piece | null>(null);

  useEffect(() => {
    let active = true;
    setPiece(null);
    const pending = loadAsciiRestPiece(pieceId);
    if (!pending) return;
    pending
      .then((mod) => {
        if (active) setPiece(mod);
      })
      .catch(() => {
        if (active) setPiece(null);
      });
    return () => {
      active = false;
    };
  }, [pieceId]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !piece) return;
    return mount(el, piece, { motion: true });
  }, [piece]);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: piece?.meta.ground ?? '#000000',
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          color: '#e4e4e7',
          objectFit: stageFit,
        }}
      />
    </div>
  );
};

interface AsciiMagicBackdropProps {
  slug: string;
  stageFit?: 'contain' | 'cover';
}

export const AsciiMagicBackdrop: React.FC<AsciiMagicBackdropProps> = ({ slug, stageFit = 'contain' }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mod, setMod] = useState<AsciiMagicPieceModule | null>(null);

  useEffect(() => {
    let active = true;
    setMod(null);
    const pending = loadAsciiMagicPiece(slug);
    if (!pending) return;
    pending
      .then((loaded) => {
        if (active) setMod(loaded);
      })
      .catch(() => {
        if (active) setMod(null);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || !mod) return;

    const drawFrame = mod.default();
    const cols = Math.max(10, mod.meta.cols ?? 80);
    const rows = Math.max(6, mod.meta.rows ?? 24);
    const fps = Math.max(1, mod.meta.fps ?? 20);
    const palette = mod.meta.palette ?? {};
    const ground = mod.meta.ground ?? '#000000';

    let rafId = 0;
    let lastDrawMs = 0;
    const startMs = performance.now();

    const paint = (nowMs: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rect = container.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = Math.max(120, Math.floor(rect.width));
      const cssH = Math.max(80, Math.floor(rect.height));
      const targetW = Math.floor(cssW * dpr);
      const targetH = Math.floor(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const cellAspect = 1.72;
      const cw =
        stageFit === 'cover'
          ? Math.max(cssW / cols, cssH / (rows * cellAspect))
          : Math.min(cssW / cols, cssH / (rows * cellAspect));
      const ch = cw * cellAspect;
      const ox = (cssW - cols * cw) / 2;
      const oy = (cssH - rows * ch) / 2;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = ground;
      ctx.fillRect(0, 0, cssW, cssH);

      const tSec = (nowMs - startMs) / 1000;
      const rawFrame = drawFrame(tSec);
      const text = typeof rawFrame === 'string' ? rawFrame : rawFrame.text;
      const color = typeof rawFrame === 'string' ? '' : (rawFrame.color ?? '');

      const textLines = text.split('\n');
      const colorLines = color ? color.split('\n') : [];

      const fontSize = Math.max(6, ch * 0.92);
      ctx.font = `${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';

      let lastColor = '';
      for (let r = 0; r < rows && r < textLines.length; r++) {
        const line = textLines[r] ?? '';
        const cline = colorLines[r] ?? '';
        const y = oy + r * ch;
        for (let c = 0; c < cols && c < line.length; c++) {
          const chChar = line[c];
          if (!chChar || chChar === ' ') continue;
          const key = cline[c];
          const hex = (key && key !== ' ' && palette[key]) || '#e4e4e7';
          if (hex !== lastColor) {
            ctx.fillStyle = hex;
            lastColor = hex;
          }
          ctx.fillText(chChar, ox + c * cw, y);
        }
      }
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastDrawMs < 1000 / fps - 2) return;
      lastDrawMs = now;
      paint(now);
    };

    paint(performance.now());
    rafId = requestAnimationFrame(tick);

    const ro = new ResizeObserver(() => paint(performance.now()));
    ro.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [mod, stageFit]);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        background: mod?.meta.ground ?? '#000000',
        overflow: 'hidden',
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
};

