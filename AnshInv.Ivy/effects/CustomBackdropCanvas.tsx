import React, { useEffect, useRef } from 'react';
import {
  createMatrixColumns,
  renderEffectToCanvas,
  type MatrixColumnState,
} from './imageEffects.js';
import { CUSTOM_EFFECTS, type CustomEffectOptions } from './types.js';

interface CustomBackdropCanvasProps {
  imageDataUrl: string;
  options: CustomEffectOptions;
  /** Max internal pixel width for processing speed (default: 560 for landing, 320 for preview). */
  maxSampleWidth?: number;
}

/** Downscales an uploaded image file cleanly to fit local storage and fast effect processing. */
export function readUploadedImageAsDataUrl(file: File, maxW = 1280, maxH = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Empty image data'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or invalid image'));
      img.onload = () => {
        const ratio = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(off.toDataURL('image/jpeg', 0.88));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

/** Generates a crisp built-in sample image data URL so users can preview effects immediately. */
export function createBuiltInSampleImage(): string {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 360;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const bg = ctx.createLinearGradient(0, 0, 640, 360);
  bg.addColorStop(0, '#040814');
  bg.addColorStop(0.5, '#0f2847');
  bg.addColorStop(1, '#1e1035');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 640, 360);

  const orb = ctx.createRadialGradient(320, 170, 12, 320, 170, 145);
  orb.addColorStop(0, '#ffffff');
  orb.addColorStop(0.35, '#38bdf8');
  orb.addColorStop(0.72, '#8b5cf6');
  orb.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(320, 170, 145, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(320, 170, 40 + i * 24, 0.2 * i, Math.PI * 1.4 + 0.2 * i);
    ctx.stroke();
  }
  return c.toDataURL('image/png');
}

export const CustomBackdropCanvas: React.FC<CustomBackdropCanvasProps> = ({
  imageDataUrl,
  options,
  maxSampleWidth = 520,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const srcDataRef = useRef<ImageData | null>(null);
  const matrixRef = useRef<MatrixColumnState | null>(null);

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || !imageDataUrl) return;

    const img = new Image();
    let rafId = 0;
    let resizeTimer: number | undefined;

    const extractSample = (targetW: number, targetH: number): ImageData | null => {
      if (!img.complete || img.width === 0 || img.height === 0) return null;
      const sampleW = Math.max(48, Math.min(maxSampleWidth, targetW));
      const sampleH = Math.max(36, Math.round((sampleW * targetH) / Math.max(1, targetW)));
      const off = document.createElement('canvas');
      off.width = sampleW;
      off.height = sampleH;
      const offCtx = off.getContext('2d');
      if (!offCtx) return null;

      offCtx.fillStyle = '#000000';
      offCtx.fillRect(0, 0, sampleW, sampleH);

      const rotationDeg = options.rotation ?? 0;
      const isQuarterTurn = rotationDeg === 90 || rotationDeg === 270;
      const srcW = isQuarterTurn ? img.height : img.width;
      const srcH = isQuarterTurn ? img.width : img.height;
      const fitMode = options.fitMode ?? 'cover';
      const baseScale =
        fitMode === 'contain'
          ? Math.min(sampleW / srcW, sampleH / srcH)
          : Math.max(sampleW / srcW, sampleH / srcH);
      const zoomFactor = Math.max(0.4, Math.min(2, (options.imageZoom ?? 100) / 100));
      const finalScale = baseScale * zoomFactor;

      offCtx.save();
      offCtx.translate(sampleW / 2, sampleH / 2);
      if (rotationDeg !== 0) {
        offCtx.rotate((rotationDeg * Math.PI) / 180);
      }
      const dw = img.width * finalScale;
      const dh = img.height * finalScale;
      offCtx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      offCtx.restore();

      return offCtx.getImageData(0, 0, sampleW, sampleH);
    };

    const drawFrame = (timePhase: number) => {
      if (cancelled) return;
      const rect = container.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(80, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        srcDataRef.current = extractSample(w, h);
        matrixRef.current = createMatrixColumns(Math.max(8, Math.floor(w / 12)));
      } else if (!srcDataRef.current) {
        srcDataRef.current = extractSample(w, h);
      }

      const ctx = canvas.getContext('2d');
      const srcData = srcDataRef.current;
      if (!ctx || !srcData) return;

      renderEffectToCanvas(ctx, srcData, w, h, options, timePhase, matrixRef.current ?? undefined);
    };

    const isAnimated = Boolean(CUSTOM_EFFECTS.find((e) => e.id === options.effect)?.animated);
    let lastTs = performance.now();
    let phase = 0;

    const startLoop = () => {
      cancelAnimationFrame(rafId);
      srcDataRef.current = null;
      drawFrame(0);
      if (!isAnimated) return;

      const tick = (now: number) => {
        if (cancelled) return;
        const dt = Math.min(0.08, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        phase += dt;
        if (matrixRef.current) {
          for (let i = 0; i < matrixRef.current.drops.length; i++) {
            matrixRef.current.drops[i] =
              (matrixRef.current.drops[i] ?? 0) + (matrixRef.current.speeds[i] ?? 0.5) * dt * 18;
          }
        }
        drawFrame(phase);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    };

    img.onload = () => {
      if (!cancelled) startLoop();
    };
    img.src = imageDataUrl;

    const observer = new ResizeObserver(() => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        srcDataRef.current = null;
        drawFrame(phase);
      }, 80);
    });
    observer.observe(container);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (resizeTimer) window.clearTimeout(resizeTimer);
      observer.disconnect();
    };
  }, [imageDataUrl, maxSampleWidth, options]);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: '#000000',
      }}
    >
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />
    </div>
  );
};

