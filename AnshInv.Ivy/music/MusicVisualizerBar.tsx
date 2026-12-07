import React, { useEffect, useRef } from 'react';
import {
  DEFAULT_MUSIC_BAR_CONFIG,
  getDeviceAudioLevels,
  getDeviceTimeDomain,
  resolveMusicBarColors,
  type MusicBarConfig,
} from './deviceAudio.js';

interface MusicVisualizerBarProps {
  active: boolean;
  config?: MusicBarConfig;
  preview?: boolean;
  previewHeight?: number;
}

function makePaletteBrush(
  ctx: CanvasRenderingContext2D,
  w: number,
  colors: string[]
): string | CanvasGradient {
  if (colors.length <= 1) return colors[0] ?? '#ffffff';
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  const last = colors.length - 1;
  colors.forEach((c, idx) => grad.addColorStop(idx / last, c));
  return grad;
}

function makeVerticalFadeBrush(
  ctx: CanvasRenderingContext2D,
  cy: number,
  halfH: number,
  colors: string[],
  alpha = 1
): CanvasGradient {
  const grad = ctx.createLinearGradient(0, cy - halfH, 0, cy + halfH);
  const primary = colors[0] ?? '#ffffff';
  const secondary = colors[colors.length > 1 ? colors.length - 1 : 0] ?? primary;
  ctx.globalAlpha = alpha;
  grad.addColorStop(0, secondary);
  grad.addColorStop(0.5, '#ffffff');
  grad.addColorStop(1, primary);
  return grad;
}

/** Canvas music visualizer supporting Plain + 8 reference styles, B&W + 1..3 colors, bar or wallpaper placement. */
export const MusicVisualizerBar: React.FC<MusicVisualizerBarProps> = ({
  active,
  config = DEFAULT_MUSIC_BAR_CONFIG,
  preview = false,
  previewHeight = 46,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailRef = useRef<number[][]>([]);
  const ringsRef = useRef<Array<{ x: number; r: number; maxR: number; alpha: number }>>([]);
  const starsRef = useRef<Array<{ x: number; y: number; size: number; speed: number }>>([]);
  const peaksRef = useRef<number[]>([]);
  const rainRef = useRef<Array<{ y: number; speed: number; seed: number }>>([]);
  const lastBeatRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) return;

    if (starsRef.current.length === 0) {
      starsRef.current = Array.from({ length: 70 }, (_, i) => ({
        x: ((i * 137.5) % 100) / 100,
        y: ((i * 53.7) % 100) / 100,
        size: 0.7 + (i % 3) * 0.55,
        speed: 0.0008 + (i % 5) * 0.0004,
      }));
    }
    if (rainRef.current.length === 0) {
      rainRef.current = Array.from({ length: 56 }, (_, i) => ({
        y: ((i * 37) % 100) / 100,
        speed: 0.006 + (i % 7) * 0.0022,
        seed: i,
      }));
    }

    let rafId = 0;
    const palette = resolveMusicBarColors(config.colors);
    const isWallpaper = !preview && config.placement === 'wallpaper';

    const draw = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, w, h);
        const brush = makePaletteBrush(ctx, w, palette);
        const cy = h * 0.5;
        const binCount = preview ? 32 : isWallpaper ? 72 : 44;
        const levels = getDeviceAudioLevels(binCount);
        const wave = getDeviceTimeDomain(72);
        const avgEnergy = levels.reduce((sum, v) => sum + v, 0) / Math.max(1, levels.length);
        const bassEnergy = (levels[0] + levels[1] + levels[2]) / 3;

        switch (config.style) {
          case 'plain': {
            const count = preview ? 24 : isWallpaper ? 56 : 38;
            const eq = levels.slice(0, count);
            const gap = Math.max(2 * dpr, Math.floor((w / count) * 0.34));
            const barW = Math.max(2 * dpr, (w - gap * (count - 1)) / count);
            ctx.fillStyle = brush;
            const minH = 2.5 * dpr;
            for (let i = 0; i < count; i += 1) {
              const lv = eq[i] ?? 0;
              const barH = Math.max(minH, lv * (h - 6 * dpr));
              const x = i * (barW + gap);
              const y = isWallpaper ? cy - barH / 2 : h - barH;
              const radius = Math.min(barW / 2, barH / 2, 3 * dpr);
              ctx.globalAlpha = 0.25 + lv * 0.72;
              ctx.beginPath();
              if (typeof ctx.roundRect === 'function') {
                ctx.roundRect(x, y, barW, barH, isWallpaper ? radius : [radius, radius, 0, 0]);
              } else {
                ctx.rect(x, y, barW, barH);
              }
              ctx.fill();
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'silk-strings': {
            const pts = wave.map((sample, idx) => {
              const env = Math.sin((idx / (wave.length - 1)) * Math.PI);
              const freqBoost = levels[Math.min(levels.length - 1, Math.floor((idx / wave.length) * levels.length))] ?? 0;
              return sample * (0.55 + freqBoost * 0.9) * (0.35 + env * 0.65);
            });
            trailRef.current.push(pts);
            if (trailRef.current.length > 9) trailRef.current.shift();

            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            const trails = trailRef.current;
            for (let t = 0; t < trails.length; t += 1) {
              const arr = trails[t];
              const ageFrac = (t + 1) / trails.length;
              const vSpread = (t - (trails.length - 1) / 2) * (isWallpaper ? 5 : 2) * dpr;
              ctx.strokeStyle = palette.length > 1 ? palette[t % palette.length] : '#ffffff';
              ctx.globalAlpha = 0.08 + ageFrac * 0.65;
              ctx.lineWidth = (0.7 + ageFrac * 1.1) * dpr;
              ctx.beginPath();
              for (let i = 0; i < arr.length; i += 1) {
                const x = (i / (arr.length - 1)) * w;
                const y = cy + arr[i] * h * 0.44 + vSpread * (0.4 + avgEnergy * 1.4);
                if (i === 0) ctx.moveTo(x, y);
                else {
                  const px = ((i - 1) / (arr.length - 1)) * w;
                  const py = cy + arr[i - 1] * h * 0.44 + vSpread * (0.4 + avgEnergy * 1.4);
                  ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
                }
              }
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'shockwave-pulse': {
            if (bassEnergy > 0.42 && now - lastBeatRef.current > 240) {
              lastBeatRef.current = now;
              ringsRef.current.push({
                x: w * 0.48,
                r: 4 * dpr,
                maxR: Math.min(w, h) * 0.48,
                alpha: 0.42,
              });
            }
            ringsRef.current = ringsRef.current.filter((ring) => {
              ring.r += 2.2 * dpr;
              ring.alpha *= 0.965;
              return ring.r < ring.maxR && ring.alpha > 0.02;
            });

            ctx.strokeStyle = brush;
            for (const ring of ringsRef.current) {
              ctx.globalAlpha = ring.alpha;
              ctx.lineWidth = 1.1 * dpr;
              ctx.beginPath();
              ctx.arc(ring.x, cy, ring.r, 0, Math.PI * 2);
              ctx.stroke();
            }

            // Center mirrored energy waveform (loudest near center like the reference)
            const count = preview ? 48 : isWallpaper ? 120 : 84;
            for (let i = 0; i < count; i += 1) {
              const x = ((i + 0.5) / count) * w;
              const distFromCenter = Math.abs(i / count - 0.48) * 2;
              const binIdx = Math.min(levels.length - 1, Math.floor(distFromCenter * levels.length * 0.85));
              const lv = levels[binIdx] ?? 0;
              const jitter = Math.abs(wave[i % wave.length] ?? 0);
              const spikeH = Math.max(1.5 * dpr, (lv * 0.85 + jitter * 0.35) * h * 0.46 * (1 - distFromCenter * 0.5));
              ctx.fillStyle = palette.length > 1 ? brush : '#ffffff';
              ctx.globalAlpha = 0.32 + lv * 0.65;
              ctx.fillRect(x, cy - spikeH, Math.max(1 * dpr, w / count * 0.55), spikeH * 2);
            }
            ctx.globalAlpha = 0.85;
            ctx.fillRect(0, cy - 0.75 * dpr, w, 1.5 * dpr);
            ctx.globalAlpha = 1;
            break;
          }

          case 'razor-spikes': {
            const count = preview ? 42 : isWallpaper ? 104 : 68;
            const step = w / count;
            for (let i = 0; i < count; i += 1) {
              const lv = levels[i % levels.length] ?? 0;
              const wSample = Math.abs(wave[i % wave.length] ?? 0);
              const amp = Math.max(2 * dpr, (lv * 0.8 + wSample * 0.35) * h * 0.47);
              const x = (i + 0.5) * step;
              ctx.strokeStyle = makeVerticalFadeBrush(ctx, cy, amp, palette, 0.35 + lv * 0.65);
              ctx.lineWidth = Math.max(1 * dpr, step * 0.28);
              ctx.beginPath();
              ctx.moveTo(x, cy - amp);
              ctx.lineTo(x, cy + amp);
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'halftone-matrix': {
            const cols = preview ? 32 : isWallpaper ? 76 : 52;
            const colW = w / cols;
            const dotGap = Math.max(2.6 * dpr, colW * 0.42);
            const dotR = Math.max(0.8 * dpr, dotGap * 0.34);
            ctx.fillStyle = brush;
            ctx.globalAlpha = 0.7;
            ctx.fillRect(0, cy - 0.6 * dpr, w, 1.2 * dpr);

            for (let i = 0; i < cols; i += 1) {
              const lv = levels[Math.min(levels.length - 1, Math.floor((i / cols) * levels.length))] ?? 0;
              const maxAmp = Math.max(dotGap, lv * h * 0.46);
              const rows = Math.floor(maxAmp / dotGap);
              const x = (i + 0.5) * colW;
              for (let r = 1; r <= rows; r += 1) {
                const fade = 1 - r / Math.max(1, rows + 1);
                ctx.globalAlpha = (0.25 + lv * 0.7) * fade;
                ctx.fillRect(x - dotR, cy - r * dotGap - dotR, dotR * 2, dotR * 2);
                ctx.fillRect(x - dotR, cy + r * dotGap - dotR, dotR * 2, dotR * 2);
              }
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'particle-columns': {
            const cols = preview ? 30 : isWallpaper ? 68 : 48;
            const colW = w / cols;
            const segH = Math.max(3 * dpr, h * 0.04);
            const segGap = Math.max(2 * dpr, segH * 0.55);
            const beadW = Math.max(1.6 * dpr, colW * 0.38);
            ctx.fillStyle = brush;
            for (let i = 0; i < cols; i += 1) {
              const lv = levels[Math.min(levels.length - 1, Math.floor((i / cols) * levels.length))] ?? 0;
              const amp = Math.max(segH, lv * h * 0.44);
              const beads = Math.max(1, Math.floor(amp / (segH + segGap)));
              const x = (i + 0.5) * colW - beadW / 2;
              for (let b = 0; b < beads; b += 1) {
                const distFrac = b / Math.max(1, beads);
                ctx.globalAlpha = (1 - distFrac * 0.65) * (0.35 + lv * 0.65);
                const dy = b * (segH + segGap);
                ctx.fillRect(x, cy - dy - segH / 2, beadW, segH * (1 - distFrac * 0.35));
                if (b > 0) ctx.fillRect(x, cy + dy - segH / 2, beadW, segH * (1 - distFrac * 0.35));
              }
              if (lv > 0.35) {
                ctx.globalAlpha = lv * 0.7;
                ctx.fillRect(x, cy - amp - segGap * 1.4, beadW, Math.max(1.5 * dpr, beadW));
                ctx.fillRect(x, cy + amp + segGap * 0.9, beadW, Math.max(1.5 * dpr, beadW));
              }
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'harmonic-mesh': {
            // Subtle drifting dust/star speckles
            ctx.fillStyle = brush;
            for (const star of starsRef.current) {
              star.x = (star.x + star.speed * (0.4 + avgEnergy * 2.5)) % 1;
              ctx.globalAlpha = 0.16 + avgEnergy * 0.48;
              ctx.fillRect(star.x * w, star.y * h, star.size * dpr, star.size * dpr);
            }

            // 3 overlapping harmonic wave curves
            const curves = [
              { phase: 0, ampMul: 0.46, lineW: 1.5, alpha: 0.88, colorIdx: 0 },
              { phase: Math.PI * 0.65, ampMul: 0.34, lineW: 1.0, alpha: 0.5, colorIdx: 1 },
              { phase: Math.PI * 1.3, ampMul: 0.22, lineW: 0.8, alpha: 0.34, colorIdx: 2 },
            ];
            for (const curve of curves) {
              ctx.strokeStyle = palette[curve.colorIdx % palette.length] ?? '#ffffff';
              ctx.globalAlpha = curve.alpha;
              ctx.lineWidth = curve.lineW * dpr;
              ctx.beginPath();
              for (let i = 0; i < wave.length; i += 1) {
                const normX = i / (wave.length - 1);
                const bin = levels[Math.min(levels.length - 1, Math.floor(normX * levels.length))] ?? 0;
                const val = wave[i] * 0.65 + Math.sin(normX * Math.PI * 5 + now * 0.004 + curve.phase) * (0.12 + bin * 0.55);
                const x = normX * w;
                const y = cy + val * h * curve.ampMul;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'mirror-peaks': {
            const count = preview ? 36 : isWallpaper ? 84 : 56;
            const ridge: number[] = [];
            for (let i = 0; i < count; i += 1) {
              const distCenter = 1 - Math.abs(i / (count - 1) - 0.5) * 1.45;
              const binIdx = Math.min(levels.length - 1, Math.floor(Math.abs(i / (count - 1) - 0.5) * 2 * levels.length));
              const lv = levels[binIdx] ?? 0;
              ridge.push(Math.max(2 * dpr, lv * h * 0.44 * Math.max(0.28, distCenter)));
            }

            // Sharp vertical spire needles above horizon
            ctx.strokeStyle = brush;
            for (let i = 0; i < count; i += 2) {
              const x = (i / (count - 1)) * w;
              const peakH = ridge[i];
              if (peakH > 4 * dpr) {
                ctx.globalAlpha = 0.45;
                ctx.lineWidth = 0.9 * dpr;
                ctx.beginPath();
                ctx.moveTo(x, cy);
                ctx.lineTo(x, cy - peakH * 1.18);
                ctx.stroke();
              }
            }

            // Sculpted mountain ridge + mirror reflection
            for (const dir of [1, -1]) {
              ctx.beginPath();
              ctx.moveTo(0, cy);
              for (let i = 0; i < count; i += 1) {
                const x = (i / (count - 1)) * w;
                const y = cy - dir * ridge[i] * (dir === -1 ? 0.72 : 1);
                ctx.lineTo(x, y);
              }
              ctx.lineTo(w, cy);
              ctx.closePath();
              ctx.fillStyle = brush;
              ctx.globalAlpha = dir === 1 ? 0.24 : 0.14;
              ctx.fill();
              ctx.strokeStyle = brush;
              ctx.lineWidth = (dir === 1 ? 1.5 : 1.0) * dpr;
              ctx.globalAlpha = dir === 1 ? 0.9 : 0.45;
              ctx.stroke();
            }
            ctx.globalAlpha = 0.6;
            ctx.fillStyle = brush;
            ctx.fillRect(0, cy - 0.5 * dpr, w, 1 * dpr);
            ctx.globalAlpha = 1;
            break;
          }

          case 'barcode-strips': {
            const strips = preview ? 46 : isWallpaper ? 128 : 80;
            const slotW = w / strips;
            ctx.fillStyle = brush;
            for (let i = 0; i < strips; i += 1) {
              const binIdx = Math.min(levels.length - 1, Math.floor((i / strips) * levels.length));
              const lv = levels[binIdx] ?? 0;
              const density = Math.abs(wave[i % wave.length] ?? 0) * 0.35 + lv * 0.78;
              const x = i * slotW;
              const stripW = Math.max(1 * dpr, slotW * (0.28 + ((i * 7) % 5) * 0.12));
              const halfSpan = Math.max(3 * dpr, density * h * 0.46);
              // Outer faint frame strip + inner bright core
              ctx.globalAlpha = 0.14 + lv * 0.32;
              ctx.fillRect(x, cy - halfSpan, stripW, halfSpan * 2);
              ctx.globalAlpha = 0.45 + lv * 0.55;
              ctx.fillRect(x, cy - halfSpan * 0.42, stripW, halfSpan * 0.84);
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'radial-halo': {
            const count = preview ? 32 : isWallpaper ? 64 : 44;
            const originX = w * 0.5;
            const originY = isWallpaper ? cy : h - 3 * dpr;
            const baseR = isWallpaper ? Math.min(w, h) * (0.16 + bassEnergy * 0.05) : Math.min(w * 0.14, h * 0.34);
            const spanRad = isWallpaper ? Math.PI * 2 : Math.PI;
            const startRad = isWallpaper ? now * 0.0004 : Math.PI;
            const maxBar = isWallpaper ? Math.min(w, h) * 0.28 : h * 0.58;

            ctx.strokeStyle = brush;
            ctx.globalAlpha = 0.35 + bassEnergy * 0.4;
            ctx.lineWidth = 1.2 * dpr;
            ctx.beginPath();
            ctx.arc(originX, originY, baseR, isWallpaper ? 0 : Math.PI, Math.PI * 2);
            ctx.stroke();

            ctx.lineCap = 'round';
            for (let i = 0; i < count; i += 1) {
              const lv = levels[i % levels.length] ?? 0;
              const angle = startRad + (i / count) * spanRad;
              const len = Math.max(3 * dpr, lv * maxBar);
              ctx.strokeStyle = palette.length > 1 ? palette[i % palette.length] : '#ffffff';
              ctx.globalAlpha = 0.32 + lv * 0.68;
              ctx.lineWidth = Math.max(1.4 * dpr, (isWallpaper ? 2.6 : 2) * dpr);
              ctx.beginPath();
              ctx.moveTo(originX + Math.cos(angle) * baseR, originY + Math.sin(angle) * baseR);
              ctx.lineTo(originX + Math.cos(angle) * (baseR + len), originY + Math.sin(angle) * (baseR + len));
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'aurora-ribbons': {
            const layers = 4;
            for (let l = 0; l < layers; l += 1) {
              const col = palette[l % palette.length] ?? '#ffffff';
              ctx.beginPath();
              ctx.moveTo(0, h);
              for (let i = 0; i <= 48; i += 1) {
                const nx = i / 48;
                const bin = levels[Math.min(levels.length - 1, Math.floor(nx * levels.length))] ?? 0;
                const swell =
                  Math.sin(nx * Math.PI * (2.2 + l * 0.7) + now * (0.0014 + l * 0.0004)) *
                  h *
                  (0.08 + bin * 0.24);
                const baseLine = isWallpaper ? cy + (l - 1.5) * h * 0.07 : h * (0.58 + l * 0.08);
                const y = Math.max(2 * dpr, Math.min(h - 1 * dpr, baseLine - Math.abs(swell) - bin * h * 0.12));
                ctx.lineTo(nx * w, y);
              }
              ctx.lineTo(w, h);
              ctx.closePath();
              ctx.fillStyle = col;
              ctx.globalAlpha = 0.11 + avgEnergy * 0.14;
              ctx.fill();
              ctx.strokeStyle = col;
              ctx.lineWidth = (1.2 + (layers - l) * 0.25) * dpr;
              ctx.globalAlpha = 0.38 + avgEnergy * 0.45;
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'orbital-rings': {
            const ox = w * 0.5;
            const oy = cy;
            const maxRx = w * 0.44;
            const maxRy = isWallpaper ? h * 0.4 : h * 0.44;
            const rings = 5;
            ctx.lineCap = 'round';
            for (let r = 0; r < rings; r += 1) {
              const frac = (r + 1) / rings;
              const bandLv = levels[Math.min(levels.length - 1, r * 5)] ?? 0;
              const rx = maxRx * frac * (0.78 + bandLv * 0.28);
              const ry = maxRy * frac * (0.65 + bandLv * 0.42);
              const tilt = (r % 2 === 0 ? 1 : -1) * 0.14 * Math.sin(now * 0.0008 + r);
              const rot = now * 0.0007 * (r % 2 === 0 ? 1 : -1);
              ctx.strokeStyle = palette[r % palette.length] ?? '#ffffff';
              ctx.globalAlpha = 0.24 + bandLv * 0.68;
              ctx.lineWidth = (1.1 + bandLv * 1.6) * dpr;
              ctx.setLineDash([10 * dpr + bandLv * 18 * dpr, 7 * dpr]);
              ctx.lineDashOffset = -now * 0.03 * (r + 1);
              ctx.beginPath();
              ctx.ellipse(ox, oy, Math.max(4, rx), Math.max(2, ry), tilt, rot, rot + Math.PI * 1.65);
              ctx.stroke();
            }
            ctx.setLineDash([]);
            ctx.fillStyle = brush;
            ctx.globalAlpha = 0.45 + bassEnergy * 0.55;
            ctx.beginPath();
            ctx.arc(ox, oy, Math.max(2.5 * dpr, bassEnergy * (isWallpaper ? 22 : 9) * dpr), 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            break;
          }

          case 'prism-drops': {
            const count = preview ? 26 : isWallpaper ? 52 : 36;
            const slotW = w / count;
            const barW = Math.max(2 * dpr, slotW * 0.56);
            if (peaksRef.current.length !== count) {
              peaksRef.current = Array.from({ length: count }, () => 0);
            }
            ctx.fillStyle = brush;
            for (let i = 0; i < count; i += 1) {
              const lv = levels[i % levels.length] ?? 0;
              if (lv > peaksRef.current[i]) peaksRef.current[i] = lv;
              else peaksRef.current[i] = Math.max(0, peaksRef.current[i] - 0.012);
              const cap = peaksRef.current[i];
              const x = i * slotW + (slotW - barW) / 2;
              const barH = Math.max(2 * dpr, lv * (h - 8 * dpr));
              const y = isWallpaper ? cy - barH / 2 : h - barH;

              ctx.globalAlpha = 0.22 + lv * 0.58;
              ctx.fillRect(x, y, barW, barH);

              ctx.globalAlpha = 0.85;
              const capY = isWallpaper ? cy - Math.max(2 * dpr, cap * (h - 8 * dpr)) / 2 : h - cap * (h - 8 * dpr) - 3 * dpr;
              ctx.fillRect(x, Math.max(1 * dpr, capY), barW, 2.2 * dpr);
              if (isWallpaper) {
                const capBottom = cy + Math.max(2 * dpr, cap * (h - 8 * dpr)) / 2 - 2.2 * dpr;
                ctx.fillRect(x, Math.min(h - 3 * dpr, capBottom), barW, 2.2 * dpr);
              }
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'ascii-bars': {
            const cols = preview ? 24 : isWallpaper ? 54 : 38;
            const cellW = w / cols;
            const fontPx = Math.max(8 * dpr, Math.min(cellW * 0.88, (isWallpaper ? 15 : 11) * dpr));
            const rowStep = fontPx * 0.98;
            const maxRows = Math.max(2, Math.floor(h / rowStep));
            const glyphs = ['█', '▓', '▒', '░', ':', '.'];

            ctx.font = `700 ${fontPx}px Consolas, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = brush;

            for (let c = 0; c < cols; c += 1) {
              const lv = levels[Math.min(levels.length - 1, Math.floor((c / cols) * levels.length))] ?? 0;
              const activeRows = Math.max(1, Math.round(lv * maxRows));
              const x = (c + 0.5) * cellW;
              for (let r = 0; r < activeRows; r += 1) {
                const topFrac = r / Math.max(1, activeRows);
                const glyph = glyphs[Math.min(glyphs.length - 1, Math.floor(topFrac * glyphs.length))];
                const y = h - (r + 0.5) * rowStep;
                ctx.globalAlpha = 0.92 - topFrac * 0.55;
                ctx.fillText(glyph, x, y);
              }
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'braille-wave': {
            const ramp = ' .:-=+*#%@';
            const cols = preview ? 34 : isWallpaper ? 76 : 52;
            const rows = preview ? 5 : isWallpaper ? 24 : 5;
            const cellW = w / cols;
            const cellH = h / rows;
            const fontPx = Math.max(7 * dpr, Math.min(cellW * 0.95, cellH * 0.92));

            ctx.font = `600 ${fontPx}px Consolas, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = brush;

            for (let c = 0; c < cols; c += 1) {
              const normX = c / (cols - 1);
              const wVal = wave[Math.min(wave.length - 1, Math.floor(normX * wave.length))] ?? 0;
              const fVal = levels[Math.min(levels.length - 1, Math.floor(normX * levels.length))] ?? 0;
              const waveRow = ((1 - Math.max(-0.92, Math.min(0.92, wVal * (0.85 + fVal * 1.2)))) * 0.5) * (rows - 1);
              for (let r = 0; r < rows; r += 1) {
                const dist = Math.abs(r - waveRow);
                const intensity = Math.max(0, 1 - dist / Math.max(1, rows * 0.35 + fVal * rows * 0.35));
                if (intensity <= 0.08 && Math.abs(r - (rows - 1) / 2) > 0.6) continue;
                const chIdx = Math.min(ramp.length - 1, Math.max(1, Math.round(intensity * (ramp.length - 1))));
                ctx.globalAlpha = 0.22 + intensity * 0.78;
                ctx.fillText(ramp[chIdx], (c + 0.5) * cellW, (r + 0.5) * cellH);
              }
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'matrix-pulse': {
            const charset = '01<>{}+=*#/:';
            const cols = preview ? 22 : isWallpaper ? 48 : 34;
            const colW = w / cols;
            const fontPx = Math.max(8 * dpr, Math.min(colW * 0.85, (isWallpaper ? 14 : 10) * dpr));
            ctx.font = `600 ${fontPx}px Consolas, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (let c = 0; c < cols; c += 1) {
              const drop = rainRef.current[c % rainRef.current.length];
              const lv = levels[c % levels.length] ?? 0;
              drop.y = (drop.y + drop.speed * (0.45 + lv * 2.4)) % 1.25;
              const trailLen = preview ? 4 : isWallpaper ? 11 : 4;
              const x = (c + 0.5) * colW;
              for (let t = 0; t < trailLen; t += 1) {
                const yy = (drop.y - t * 0.085) * h;
                if (yy < -fontPx || yy > h + fontPx) continue;
                const ch = charset[(drop.seed + t + Math.floor(now * 0.012)) % charset.length];
                ctx.fillStyle = t === 0 ? '#ffffff' : palette[c % palette.length] ?? '#ffffff';
                ctx.globalAlpha = (1 - t / trailLen) * (0.28 + lv * 0.72);
                ctx.fillText(ch, x, yy);
              }
            }
            ctx.globalAlpha = 1;
            break;
          }

          case 'lissajous-math': {
            const pts = preview ? 68 : isWallpaper ? 150 : 96;
            const rx = w * (isWallpaper ? 0.36 : 0.45);
            const ry = h * (isWallpaper ? 0.38 : 0.42);
            const freqA = 2 + Math.round(bassEnergy * 3);
            const freqB = 3 + Math.round((levels[10] ?? 0) * 4);
            const phase = now * 0.0016;
            const glyphs = '+·o*';

            ctx.font = `600 ${Math.max(8 * dpr, (isWallpaper ? 11 : 8) * dpr)}px Consolas, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (let i = 0; i < pts; i += 1) {
              const t = (i / pts) * Math.PI * 2;
              const lv = levels[i % levels.length] ?? 0;
              const x = isWallpaper
                ? w * 0.5 + Math.sin(freqA * t + phase) * rx * (0.72 + lv * 0.32)
                : (i / (pts - 1)) * w;
              const y = isWallpaper
                ? cy + Math.sin(freqB * t) * ry * (0.72 + lv * 0.32)
                : cy + Math.sin(freqB * t + phase) * ry * (0.25 + lv * 0.75);
              ctx.fillStyle = palette[i % palette.length] ?? '#ffffff';
              ctx.globalAlpha = 0.28 + lv * 0.72;
              ctx.fillText(glyphs[i % glyphs.length], x, y);
            }
            ctx.globalAlpha = 1;
            break;
          }
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, config, preview]);

  if (!active) return null;

  if (preview) {
    return (
      <canvas
        ref={canvasRef}
        aria-label="Music Bar Preview"
        style={{
          display: 'block',
          width: '100%',
          height: `${previewHeight}px`,
          pointerEvents: 'none',
        }}
      />
    );
  }

  if (config.placement === 'wallpaper') {
    return (
      <canvas
        ref={canvasRef}
        aria-label="Music Bar Wallpaper"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          transform: `scale(${config.sizePct / 100})`,
          transformOrigin: 'center center',
          pointerEvents: 'none',
        }}
      />
    );
  }

  const barHeight = Math.round(52 * (config.sizePct / 100));
  return (
    <canvas
      ref={canvasRef}
      aria-label="Device Sound Music Bar"
      style={{
        position: 'absolute',
        left: '14px',
        right: '14px',
        bottom: '4px',
        width: 'calc(100% - 28px)',
        height: `${barHeight}px`,
        pointerEvents: 'none',
        zIndex: 4,
      }}
    />
  );
};
