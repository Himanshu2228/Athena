import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { HoverRevealOptions } from '../effects/types.js';

interface HoverRevealBackdropProps {
  options: HoverRevealOptions;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  imgW: number,
  imgH: number,
  cw: number,
  ch: number,
  rotation: 0 | 90 | 180 | 270 = 0
): void {
  const quarter = rotation === 90 || rotation === 270;
  const effW = quarter ? imgH : imgW;
  const effH = quarter ? imgW : imgH;
  const scale = Math.max(cw / Math.max(1, effW), ch / Math.max(1, effH));
  const dw = imgW * scale;
  const dh = imgH * scale;
  ctx.save();
  ctx.translate(cw / 2, ch / 2);
  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

let cachedExamples: { bottom: HTMLCanvasElement; top: HTMLCanvasElement } | null = null;

function getBuiltInExamples(): { bottom: HTMLCanvasElement; top: HTMLCanvasElement } {
  if (cachedExamples) return cachedExamples;

  const W = 960;
  const H = 540;

  // Example Base (at rest): dark crimson/navy horizon with atmospheric ring
  const bottom = document.createElement('canvas');
  bottom.width = W;
  bottom.height = H;
  const bctx = bottom.getContext('2d');
  if (bctx) {
    const bg = bctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#040814');
    bg.addColorStop(0.55, '#12081c');
    bg.addColorStop(1, '#260814');
    bctx.fillStyle = bg;
    bctx.fillRect(0, 0, W, H);

    const glow = bctx.createRadialGradient(W * 0.5, H * 0.45, 20, W * 0.5, H * 0.45, 340);
    glow.addColorStop(0, 'rgba(244, 196, 48, 0.32)');
    glow.addColorStop(0.45, 'rgba(192, 0, 26, 0.25)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = glow;
    bctx.fillRect(0, 0, W, H);

    bctx.strokeStyle = 'rgba(244, 196, 48, 0.35)';
    bctx.lineWidth = 2;
    for (let r = 80; r <= 240; r += 40) {
      bctx.beginPath();
      bctx.arc(W * 0.5, H * 0.48, r, 0, Math.PI * 2);
      bctx.stroke();
    }
  }

  // Example Reveal (inside comet trail): luminous gold / violet / cyan burst
  const top = document.createElement('canvas');
  top.width = W;
  top.height = H;
  const tctx = top.getContext('2d');
  if (tctx) {
    const bg = tctx.createRadialGradient(W * 0.5, H * 0.48, 10, W * 0.5, H * 0.48, 520);
    bg.addColorStop(0, '#fff7d6');
    bg.addColorStop(0.22, '#facc15');
    bg.addColorStop(0.52, '#a855f7');
    bg.addColorStop(0.82, '#0ea5e9');
    bg.addColorStop(1, '#090d1a');
    tctx.fillStyle = bg;
    tctx.fillRect(0, 0, W, H);

    tctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    tctx.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      tctx.beginPath();
      tctx.moveTo(W * 0.5 + Math.cos(a) * 45, H * 0.48 + Math.sin(a) * 45);
      tctx.lineTo(W * 0.5 + Math.cos(a) * 440, H * 0.48 + Math.sin(a) * 440);
      tctx.stroke();
    }
  }

  cachedExamples = { bottom, top };
  return cachedExamples;
}

export const HoverRevealBackdrop: React.FC<HoverRevealBackdropProps> = ({ options }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bottomRotRef = useRef<0 | 90 | 180 | 270>(options.bottomRotation ?? 0);
  const topRotRef = useRef<0 | 90 | 180 | 270>(options.topRotation ?? 0);
  const [hasMoved, setHasMoved] = useState(false);

  bottomRotRef.current = options.bottomRotation ?? 0;
  topRotRef.current = options.topRotation ?? 0;

  const examples = useMemo(() => getBuiltInExamples(), []);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const off = document.createElement('canvas');
    const offc = off.getContext('2d');
    if (!offc) return;

    const TRAIL_LENGTH = 60;
    const OVERLAY = 'rgba(0, 0, 0, 0.42)';
    const mouse = { x: -9999, y: -9999 };
    const smooth = { x: -9999, y: -9999 };
    const trail: Array<{ x: number; y: number }> = [];

    let bottomImg: HTMLImageElement | null = null;
    let bottomReady = false;
    let topImg: HTMLImageElement | null = null;
    let topReady = false;

    if (options.bottomImageDataUrl) {
      bottomImg = new Image();
      bottomImg.onload = () => {
        bottomReady = true;
      };
      bottomImg.src = options.bottomImageDataUrl;
    }

    if (options.topImageDataUrl) {
      topImg = new Image();
      topImg.onload = () => {
        topReady = true;
      };
      topImg.src = options.topImageDataUrl;
    }

    let headRadius = 170;
    let viewW = 1;
    let viewH = 1;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      viewW = Math.max(120, Math.floor(rect.width));
      viewH = Math.max(80, Math.floor(rect.height));
      canvas.width = Math.floor(viewW * dpr);
      canvas.height = Math.floor(viewH * dpr);
      off.width = Math.floor(viewW * dpr);
      off.height = Math.floor(viewH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      offc.setTransform(dpr, 0, 0, dpr, 0, 0);
      headRadius = Math.max(115, Math.min(viewW, viewH) * 0.24);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const onPointerMove = (clientX: number, clientY: number) => {
      const rect = host.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        mouse.x = clientX - rect.left;
        mouse.y = clientY - rect.top;
        if (smooth.x < -1000) {
          smooth.x = mouse.x;
          smooth.y = mouse.y;
        }
        setHasMoved(true);
      }
    };

    const handleMouseMove = (e: MouseEvent) => onPointerMove(e.clientX, e.clientY);
    const handleTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) onPointerMove(t.clientX, t.clientY);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('touchmove', handleTouchMove, { passive: true });

    let rafId = 0;
    const draw = () => {
      smooth.x += (mouse.x - smooth.x) * 0.13;
      smooth.y += (mouse.y - smooth.y) * 0.13;

      trail.unshift({ x: smooth.x, y: smooth.y });
      if (trail.length > TRAIL_LENGTH) trail.length = TRAIL_LENGTH;

      ctx.clearRect(0, 0, viewW, viewH);
      const bSrc: CanvasImageSource =
        bottomImg && bottomReady && bottomImg.width > 0 ? bottomImg : examples.bottom;
      const bw =
        bottomImg && bottomReady && bottomImg.width > 0 ? bottomImg.width : examples.bottom.width;
      const bh =
        bottomImg && bottomReady && bottomImg.height > 0 ? bottomImg.height : examples.bottom.height;
      drawCover(ctx, bSrc, bw, bh, viewW, viewH, bottomRotRef.current);
      ctx.fillStyle = OVERLAY;
      ctx.fillRect(0, 0, viewW, viewH);

      offc.clearRect(0, 0, viewW, viewH);
      offc.globalCompositeOperation = 'source-over';
      for (let i = 0; i < trail.length; i++) {
        const pt = trail[i];
        if (!pt || pt.x < -500) continue;
        const frac = 1 - i / trail.length;
        const r = headRadius * (0.25 + 0.75 * frac);
        const alpha = Math.pow(frac, 1.5);
        offc.beginPath();
        offc.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        offc.fillStyle = `rgba(0, 0, 0, ${alpha})`;
        offc.fill();
      }

      offc.globalCompositeOperation = 'source-in';
      const tSrc: CanvasImageSource =
        topImg && topReady && topImg.width > 0 ? topImg : examples.top;
      const tw =
        topImg && topReady && topImg.width > 0 ? topImg.width : examples.top.width;
      const th =
        topImg && topReady && topImg.height > 0 ? topImg.height : examples.top.height;
      drawCover(offc, tSrc, tw, th, viewW, viewH, topRotRef.current);
      offc.globalCompositeOperation = 'source-atop';
      offc.fillStyle = OVERLAY;
      offc.fillRect(0, 0, viewW, viewH);

      ctx.drawImage(off, 0, 0, viewW, viewH);

      const head = trail[0];
      if (head && head.x > -500) {
        const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, headRadius * 1.45);
        glow.addColorStop(0, 'rgba(255, 245, 215, 0.30)');
        glow.addColorStop(0.45, 'rgba(244, 196, 48, 0.14)');
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.beginPath();
        ctx.arc(head.x, head.y, headRadius * 1.45, 0, Math.PI * 2);
        ctx.fillStyle = glow;
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, [examples, options.bottomImageDataUrl, options.topImageDataUrl]);

  return (
    <div
      ref={hostRef}
      style={{
        position: 'absolute',
        inset: 0,
        background: '#04060c',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '3px',
          zIndex: 3,
          background: 'linear-gradient(90deg, transparent, #F4C430, #C0001A, #F4C430, transparent)',
        }}
      />
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
      />

      {options.showText && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none' }}>
          {(options.topTitle.trim() || options.topTag.trim()) && (
            <div
              style={{
                position: 'absolute',
                top: '28px',
                left: '50%',
                transform: 'translateX(-50%)',
                textAlign: 'center',
                width: '90%',
              }}
            >
              {options.topTitle.trim() && (
                <div
                  style={{
                    fontFamily: "Impact, 'Arial Black', sans-serif",
                    fontSize: 'clamp(32px, 5vw, 60px)',
                    lineHeight: 0.92,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    color: '#F7D446',
                    WebkitTextStroke: '2px #0a1a3a',
                    textShadow: '0 4px 0 #b3001a, 0 6px 0 #0a1a3a, 0 0 22px rgba(244,196,48,0.45)',
                  }}
                >
                  {options.topTitle}
                </div>
              )}
              {options.topTag.trim() && (
                <div
                  style={{
                    marginTop: '4px',
                    fontSize: '12px',
                    letterSpacing: '0.4em',
                    textTransform: 'uppercase',
                    color: '#ffffff',
                    textShadow: '0 1px 8px rgba(0,0,0,0.9)',
                  }}
                >
                  {options.topTag}
                </div>
              )}
            </div>
          )}

          {(options.leftEyebrow.trim() || options.leftTitle.trim() || options.leftDesc.trim()) && (
            <div
              style={{
                position: 'absolute',
                bottom: '44px',
                left: '40px',
                maxWidth: '290px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {options.leftEyebrow.trim() && (
                <span
                  style={{
                    fontSize: '12px',
                    letterSpacing: '0.28em',
                    textTransform: 'uppercase',
                    color: '#F4C430',
                    fontWeight: 700,
                  }}
                >
                  — {options.leftEyebrow}
                </span>
              )}
              {options.leftTitle.trim() && (
                <div
                  style={{
                    fontFamily: "Impact, 'Arial Black', sans-serif",
                    fontSize: 'clamp(28px, 4vw, 52px)',
                    lineHeight: 0.94,
                    color: '#ffffff',
                    textTransform: 'uppercase',
                    whiteSpace: 'pre-line',
                    textShadow: '3px 3px 0 #b3001a, 0 0 18px rgba(192,0,26,0.45)',
                  }}
                >
                  {options.leftTitle}
                </div>
              )}
              {options.leftDesc.trim() && (
                <p
                  style={{
                    fontFamily: 'Georgia, serif',
                    fontStyle: 'italic',
                    fontSize: '14px',
                    lineHeight: 1.5,
                    color: 'rgba(255,255,255,0.85)',
                    margin: 0,
                    textShadow: '0 1px 6px rgba(0,0,0,0.85)',
                  }}
                >
                  {options.leftDesc}
                </p>
              )}
            </div>
          )}

          {(options.rightEyebrow.trim() || options.rightTitle.trim() || options.rightDesc.trim()) && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                right: '40px',
                transform: 'translateY(-50%)',
                maxWidth: '300px',
                textAlign: 'right',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                alignItems: 'flex-end',
              }}
            >
              {options.rightEyebrow.trim() && (
                <span
                  style={{
                    fontSize: '12px',
                    letterSpacing: '0.28em',
                    textTransform: 'uppercase',
                    color: '#ff5a6e',
                    fontWeight: 700,
                  }}
                >
                  {options.rightEyebrow} —
                </span>
              )}
              {options.rightTitle.trim() && (
                <div
                  style={{
                    fontFamily: "Impact, 'Arial Black', sans-serif",
                    fontSize: 'clamp(26px, 3.6vw, 46px)',
                    lineHeight: 0.94,
                    color: '#ffffff',
                    textTransform: 'uppercase',
                    whiteSpace: 'pre-line',
                    textShadow: '3px 3px 0 #6a3fb3, 0 0 18px rgba(180,120,255,0.45)',
                  }}
                >
                  {options.rightTitle}
                </div>
              )}
              {options.rightDesc.trim() && (
                <p
                  style={{
                    fontFamily: 'Georgia, serif',
                    fontStyle: 'italic',
                    fontSize: '14px',
                    lineHeight: 1.5,
                    color: 'rgba(255,255,255,0.85)',
                    margin: 0,
                    textShadow: '0 1px 6px rgba(0,0,0,0.85)',
                  }}
                >
                  {options.rightDesc}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {!hasMoved && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: '16px',
            transform: 'translateX(-50%)',
            zIndex: 4,
            fontSize: '11px',
            letterSpacing: '0.2em',
            color: '#ffffff',
            background: 'rgba(0,0,0,0.52)',
            padding: '6px 14px',
            borderRadius: '999px',
          }}
        >
          ▸ MOVE CURSOR TO REVEAL ◂
        </div>
      )}
    </div>
  );
};

