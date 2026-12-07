import type { CustomEffectOptions, EffectColorMode } from './types.js';
import {
  EXTRA_RASTER_EFFECTS,
  EXTRA_VECTOR_EFFECTS,
  processExtraPixelEffect,
  renderExtraVectorEffect,
} from './extraEffects.js';

const ASCII_RAMP = ' .:-=+*#%@';
const MATRIX_GLYPHS = '01ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ';

export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function resolveTintColor(
  r: number,
  g: number,
  b: number,
  luma: number,
  mode: EffectColorMode
): [number, number, number] {
  const t = Math.max(0, Math.min(1, luma / 255));
  switch (mode) {
    case 'cyan':
      return [Math.round(24 * t), Math.round(205 * t), Math.round(255 * t)];
    case 'emerald':
      return [Math.round(20 * t), Math.round(235 * t), Math.round(145 * t)];
    case 'violet':
      return [Math.round(168 * t), Math.round(108 * t), Math.round(255 * t)];
    case 'mono': {
      const v = Math.round(245 * t);
      return [v, v, v];
    }
    default:
      return [r, g, b];
  }
}

export function tintHex(mode: EffectColorMode): string {
  switch (mode) {
    case 'cyan':
      return '#38bdf8';
    case 'emerald':
      return '#34d399';
    case 'violet':
      return '#a78bfa';
    case 'mono':
      return '#e4e4e7';
    default:
      return '#f4f4f5';
  }
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Pure RGBA pixel-buffer processor for raster effects (testable in Node without DOM Canvas).
 */
export function processPixelEffect(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  options: CustomEffectOptions,
  timePhase = 0
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const scale = Math.max(1, Math.min(10, options.scale));
  const intensity = Math.max(0, Math.min(100, options.intensity));
  const { effect, colorMode } = options;

  if (EXTRA_RASTER_EFFECTS.has(effect)) {
    return processExtraPixelEffect(src, width, height, options, timePhase);
  }

  if (effect === 'threshold') {
    // Compute image luminance bounds so dark/moody photos still produce visible threshold silhouettes
    let minL = 255;
    let maxL = 0;
    for (let i = 0; i < src.length; i += 4) {
      const l = luminance(src[i] ?? 0, src[i + 1] ?? 0, src[i + 2] ?? 0);
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
    const span = Math.max(8, maxL - minL);
    // Keep cutoff strictly inside [minL + 1, maxL - 1] unless image is completely uniform
    const t = Math.max(0.05, Math.min(0.95, intensity / 100));
    const cutoff = maxL - minL < 2 ? minL : minL + t * span;

    for (let i = 0; i < src.length; i += 4) {
      const r = src[i] ?? 0;
      const g = src[i + 1] ?? 0;
      const b = src[i + 2] ?? 0;
      const l = luminance(r, g, b);
      if (l >= cutoff) {
        const boost = colorMode === 'original' ? Math.min(3.5, 220 / Math.max(24, l)) : 1;
        const [tr, tg, tb] = resolveTintColor(
          clampByte(r * boost),
          clampByte(g * boost),
          clampByte(b * boost),
          245,
          colorMode
        );
        out[i] = tr;
        out[i + 1] = tg;
        out[i + 2] = tb;
      } else {
        out[i] = 4;
        out[i + 1] = 4;
        out[i + 2] = 6;
      }
      out[i + 3] = 255;
    }
    return out;
  }

  if (effect === 'dithering') {
    const block = Math.max(1, Math.round(scale * 0.6));
    const gw = Math.max(1, Math.floor(width / block));
    const gh = Math.max(1, Math.floor(height / block));
    const lumGrid = new Float32Array(gw * gh);
    const rgbGrid = new Uint8ClampedArray(gw * gh * 3);

    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const sx = Math.min(width - 1, gx * block);
        const sy = Math.min(height - 1, gy * block);
        const si = (sy * width + sx) * 4;
        const r = src[si] ?? 0;
        const g = src[si + 1] ?? 0;
        const b = src[si + 2] ?? 0;
        const idx = gy * gw + gx;
        lumGrid[idx] = luminance(r, g, b);
        rgbGrid[idx * 3] = r;
        rgbGrid[idx * 3 + 1] = g;
        rgbGrid[idx * 3 + 2] = b;
      }
    }

    const thresh = 90 + (intensity / 100) * 80;
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const idx = gy * gw + gx;
        const oldVal = lumGrid[idx] ?? 0;
        const newVal = oldVal >= thresh ? 255 : 0;
        const err = oldVal - newVal;
        lumGrid[idx] = newVal;

        if (gx + 1 < gw) lumGrid[idx + 1] = (lumGrid[idx + 1] ?? 0) + err * (7 / 16);
        if (gy + 1 < gh) {
          if (gx > 0) lumGrid[idx + gw - 1] = (lumGrid[idx + gw - 1] ?? 0) + err * (3 / 16);
          lumGrid[idx + gw] = (lumGrid[idx + gw] ?? 0) + err * (5 / 16);
          if (gx + 1 < gw) lumGrid[idx + gw + 1] = (lumGrid[idx + gw + 1] ?? 0) + err * (1 / 16);
        }
      }
    }

    for (let y = 0; y < height; y++) {
      const gy = Math.min(gh - 1, Math.floor(y / block));
      for (let x = 0; x < width; x++) {
        const gx = Math.min(gw - 1, Math.floor(x / block));
        const gIdx = gy * gw + gx;
        const di = (y * width + x) * 4;
        if ((lumGrid[gIdx] ?? 0) > 127) {
          const [tr, tg, tb] = resolveTintColor(
            rgbGrid[gIdx * 3] ?? 220,
            rgbGrid[gIdx * 3 + 1] ?? 220,
            rgbGrid[gIdx * 3 + 2] ?? 220,
            245,
            colorMode
          );
          out[di] = tr;
          out[di + 1] = tg;
          out[di + 2] = tb;
        } else {
          out[di] = 3;
          out[di + 1] = 3;
          out[di + 2] = 5;
        }
        out[di + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'blockify') {
    const cell = Math.max(3, Math.round(scale * 3.2));
    for (let by = 0; by < height; by += cell) {
      for (let bx = 0; bx < width; bx += cell) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        const maxY = Math.min(height, by + cell);
        const maxX = Math.min(width, bx + cell);

        for (let y = by; y < maxY; y += 2) {
          for (let x = bx; x < maxX; x += 2) {
            const idx = (y * width + x) * 4;
            sr += src[idx] ?? 0;
            sg += src[idx + 1] ?? 0;
            sb += src[idx + 2] ?? 0;
            count++;
          }
        }
        const ar = count > 0 ? sr / count : 0;
        const ag = count > 0 ? sg / count : 0;
        const ab = count > 0 ? sb / count : 0;
        const l = luminance(ar, ag, ab);
        const [tr, tg, tb] = resolveTintColor(ar, ag, ab, l, colorMode);

        for (let y = by; y < maxY; y++) {
          for (let x = bx; x < maxX; x++) {
            const di = (y * width + x) * 4;
            const isBorder = x === bx || y === by;
            out[di] = isBorder ? 0 : clampByte(tr);
            out[di + 1] = isBorder ? 0 : clampByte(tg);
            out[di + 2] = isBorder ? 0 : clampByte(tb);
            out[di + 3] = 255;
          }
        }
      }
    }
    return out;
  }

  if (effect === 'edge-detection') {
    const boost = 0.7 + (intensity / 100) * 2.1;
    for (let i = 3; i < out.length; i += 4) out[i] = 255;
    const gray = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) {
      const si = i * 4;
      gray[i] = luminance(src[si] ?? 0, src[si + 1] ?? 0, src[si + 2] ?? 0);
    }

    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const tl = gray[(y - 1) * width + (x - 1)] ?? 0;
        const tc = gray[(y - 1) * width + x] ?? 0;
        const tr = gray[(y - 1) * width + (x + 1)] ?? 0;
        const ml = gray[y * width + (x - 1)] ?? 0;
        const mr = gray[y * width + (x + 1)] ?? 0;
        const bl = gray[(y + 1) * width + (x - 1)] ?? 0;
        const bc = gray[(y + 1) * width + x] ?? 0;
        const br = gray[(y + 1) * width + (x + 1)] ?? 0;

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.min(255, Math.hypot(gx, gy) * boost);
        const si = (y * width + x) * 4;
        const [cr, cg, cb] = resolveTintColor(
          src[si] ?? 255,
          src[si + 1] ?? 255,
          src[si + 2] ?? 255,
          mag,
          colorMode === 'original' ? 'cyan' : colorMode
        );
        out[si] = cr;
        out[si + 1] = cg;
        out[si + 2] = cb;
        out[si + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'contour') {
    const bands = Math.max(4, Math.round(4 + (11 - scale) * 0.8));
    // Light 3x3 smoothing so contour isolines curve cleanly instead of speckling
    const rawL = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) {
      const si = i * 4;
      rawL[i] = luminance(src[si] ?? 0, src[si + 1] ?? 0, src[si + 2] ?? 0);
    }

    const quant = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            sum += rawL[ny * width + nx] ?? 0;
            cnt++;
          }
        }
        const smoothL = cnt > 0 ? sum / cnt : 0;
        quant[y * width + x] = Math.min(bands - 1, Math.floor((smoothL / 256) * bands));
      }
    }

    const grainAmp = (intensity / 100) * 34;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const q = quant[idx] ?? 0;
        const rightQ = x + 1 < width ? (quant[idx + 1] ?? q) : q;
        const downQ = y + 1 < height ? (quant[idx + width] ?? q) : q;
        const right2Q = x + 2 < width ? (quant[idx + 2] ?? q) : q;
        const down2Q = y + 2 < height ? (quant[idx + width * 2] ?? q) : q;
        const isLine = q !== rightQ || q !== downQ || (scale <= 3 && (q !== right2Q || q !== down2Q));
        const di = idx * 4;

        if (isLine) {
          out[di] = 6;
          out[di + 1] = 6;
          out[di + 2] = 8;
        } else {
          const r = src[di] ?? 0;
          const g = src[di + 1] ?? 0;
          const b = src[di + 2] ?? 0;
          const l = rawL[idx] ?? 0;
          const bandLuma = ((q + 0.55) / bands) * 235;
          const posterizeScale = l > 8 ? bandLuma / l : 0;
          const pr = clampByte(r * posterizeScale);
          const pg = clampByte(g * posterizeScale);
          const pb = clampByte(b * posterizeScale);
          const [tr, tg, tb] = resolveTintColor(pr, pg, pb, bandLuma, colorMode);
          const grain = (hash2d(x, y) - 0.5) * grainAmp;
          out[di] = clampByte(tr + grain);
          out[di + 1] = clampByte(tg + grain);
          out[di + 2] = clampByte(tb + grain);
        }
        out[di + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'pixel-sort') {
    out.set(src);
    const minLuma = 35 + (intensity / 100) * 110;
    const maxLuma = 245;
    const stride = Math.max(1, Math.round(scale * 0.4));

    for (let y = 0; y < height; y++) {
      if (y % stride !== 0 && stride > 1) {
        // Copy sorted previous row for clean banded sorting look
        const prevStart = Math.max(0, y - (y % stride)) * width * 4;
        const curStart = y * width * 4;
        out.set(out.subarray(prevStart, prevStart + width * 4), curStart);
        continue;
      }

      let x = 0;
      while (x < width) {
        const idx = (y * width + x) * 4;
        const l = luminance(out[idx] ?? 0, out[idx + 1] ?? 0, out[idx + 2] ?? 0);
        if (l < minLuma || l > maxLuma) {
          x++;
          continue;
        }

        const start = x;
        const span: Array<{ l: number; r: number; g: number; b: number }> = [];
        while (x < width) {
          const si = (y * width + x) * 4;
          const r = out[si] ?? 0;
          const g = out[si + 1] ?? 0;
          const b = out[si + 2] ?? 0;
          const sl = luminance(r, g, b);
          if (sl < minLuma || sl > maxLuma) break;
          span.push({ l: sl, r, g, b });
          x++;
        }

        if (span.length > 2) {
          span.sort((a, b) => a.l - b.l);
          for (let k = 0; k < span.length; k++) {
            const p = span[k]!;
            const di = (y * width + start + k) * 4;
            const [tr, tg, tb] = resolveTintColor(p.r, p.g, p.b, p.l, colorMode);
            out[di] = tr;
            out[di + 1] = tg;
            out[di + 2] = tb;
            out[di + 3] = 255;
          }
        }
      }
    }
    return out;
  }

  // VHS (chromatic split + scanlines + tape jitter)
  const shift = Math.max(2, Math.round(scale * 1.4));
  const noiseAmp = (intensity / 100) * 32;
  const bandY = ((Math.floor(timePhase * 90) % height) + height) % height;

  for (let y = 0; y < height; y++) {
    const nearBand = Math.abs(y - bandY) < 12;
    const jitter = nearBand ? Math.round(Math.sin(y * 0.7 + timePhase * 12) * shift * 2.2) : 0;
    const scanDim = y % 3 === 0 ? 0.68 : 1.0;

    for (let x = 0; x < width; x++) {
      const rx = Math.max(0, Math.min(width - 1, x - shift + jitter));
      const gx = Math.max(0, Math.min(width - 1, x + jitter));
      const bx = Math.max(0, Math.min(width - 1, x + shift + jitter));

      const r = src[(y * width + rx) * 4] ?? 0;
      const g = src[(y * width + gx) * 4 + 1] ?? 0;
      const b = src[(y * width + bx) * 4 + 2] ?? 0;
      const grain = (hash2d(x + timePhase * 31, y) - 0.5) * noiseAmp;

      const di = (y * width + x) * 4;
      out[di] = clampByte(r * scanDim + grain);
      out[di + 1] = clampByte(g * scanDim + grain);
      out[di + 2] = clampByte(b * scanDim + grain);
      out[di + 3] = 255;
    }
  }
  return out;
}

const PIXEL_EFFECTS = new Set([
  'threshold',
  'dithering',
  'blockify',
  'edge-detection',
  'contour',
  'pixel-sort',
  'vhs',
]);

export function isPixelEffect(effect: CustomEffectOptions['effect']): boolean {
  return PIXEL_EFFECTS.has(effect) || EXTRA_RASTER_EFFECTS.has(effect);
}

export interface MatrixColumnState {
  drops: number[];
  speeds: number[];
}

export function createMatrixColumns(cols: number): MatrixColumnState {
  const drops: number[] = [];
  const speeds: number[] = [];
  for (let c = 0; c < cols; c++) {
    drops.push(Math.floor(hash2d(c, 3) * 40));
    speeds.push(0.35 + hash2d(c, 17) * 0.75);
  }
  return { drops, speeds };
}

/**
 * Renders any of the 15 effects onto the target 2D canvas context from source ImageData.
 */
export function renderEffectToCanvas(
  ctx: CanvasRenderingContext2D,
  srcData: ImageData,
  targetW: number,
  targetH: number,
  options: CustomEffectOptions,
  timePhase = 0,
  matrixState?: MatrixColumnState
): void {
  const { width, height, data } = srcData;
  const scale = Math.max(1, Math.min(10, options.scale));
  const intensity = Math.max(0, Math.min(100, options.intensity));

  if (isPixelEffect(options.effect)) {
    const processed = processPixelEffect(data, width, height, options, timePhase);
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const offCtx = off.getContext('2d');
    if (!offCtx) return;
    const outImg = offCtx.createImageData(width, height);
    outImg.data.set(processed);
    offCtx.putImageData(outImg, 0, 0);

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = options.effect !== 'dithering' && options.effect !== 'blockify';
    ctx.drawImage(off, 0, 0, targetW, targetH);
    return;
  }

  if (EXTRA_VECTOR_EFFECTS.has(options.effect)) {
    renderExtraVectorEffect(ctx, srcData, targetW, targetH, options, timePhase);
    return;
  }

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);

  const sampleRgb = (nx: number, ny: number): [number, number, number, number] => {
    const sx = Math.max(0, Math.min(width - 1, Math.floor(nx * (width - 1))));
    const sy = Math.max(0, Math.min(height - 1, Math.floor(ny * (height - 1))));
    const si = (sy * width + sx) * 4;
    const r = data[si] ?? 0;
    const g = data[si + 1] ?? 0;
    const b = data[si + 2] ?? 0;
    return [r, g, b, luminance(r, g, b)];
  };

  if (options.effect === 'ascii') {
    const cell = Math.max(7, Math.round(6 + scale * 1.4));
    const cols = Math.max(1, Math.floor(targetW / cell));
    const rows = Math.max(1, Math.floor(targetH / cell));
    ctx.font = `600 ${cell}px "Cascadia Code", Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let rIdx = 0; rIdx < rows; rIdx++) {
      const ny = (rIdx + 0.5) / rows;
      for (let cIdx = 0; cIdx < cols; cIdx++) {
        const nx = (cIdx + 0.5) / cols;
        const [r, g, b, l] = sampleRgb(nx, ny);
        const charIdx = Math.min(ASCII_RAMP.length - 1, Math.floor((l / 255) * (ASCII_RAMP.length - 1)));
        const ch = ASCII_RAMP[charIdx] ?? ' ';
        if (ch === ' ') continue;
        const [tr, tg, tb] = resolveTintColor(r, g, b, l, options.colorMode);
        ctx.fillStyle = `rgb(${tr},${tg},${tb})`;
        ctx.fillText(ch, (cIdx + 0.5) * cell, (rIdx + 0.5) * cell);
      }
    }
    return;
  }

  if (options.effect === 'halftone' || options.effect === 'dots') {
    const step = Math.max(6, Math.round(5 + scale * 1.8));
    const cols = Math.max(1, Math.ceil(targetW / step));
    const rows = Math.max(1, Math.ceil(targetH / step));
    const maxRadius = step * (options.effect === 'halftone' ? 0.52 : 0.36);

    for (let ry = 0; ry < rows; ry++) {
      const ny = (ry + 0.5) / rows;
      for (let cx = 0; cx < cols; cx++) {
        const nx = (cx + 0.5) / cols;
        const [r, g, b, l] = sampleRgb(nx, ny);
        const norm = l / 255;
        if (norm < 0.06) continue;
        const jitterX = options.effect === 'dots' ? (hash2d(cx, ry) - 0.5) * step * 0.35 : 0;
        const jitterY = options.effect === 'dots' ? (hash2d(ry + 13, cx + 5) - 0.5) * step * 0.35 : 0;
        const radius = Math.max(0.8, maxRadius * norm * (0.65 + (intensity / 100) * 0.5));
        const [tr, tg, tb] = resolveTintColor(r, g, b, l, options.colorMode);
        ctx.fillStyle = `rgb(${tr},${tg},${tb})`;
        ctx.beginPath();
        ctx.arc((cx + 0.5) * step + jitterX, (ry + 0.5) * step + jitterY, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (options.effect === 'crosshatch') {
    const step = Math.max(7, Math.round(6 + scale * 1.8));
    ctx.lineWidth = 1;
    for (let y = 0; y < targetH; y += step) {
      const ny = y / targetH;
      for (let x = 0; x < targetW; x += step) {
        const nx = x / targetW;
        const [r, g, b, l] = sampleRgb(nx, ny);
        const norm = l / 255;
        if (norm < 0.14) continue;
        const [tr, tg, tb] = resolveTintColor(r, g, b, l, options.colorMode);
        ctx.strokeStyle = `rgba(${tr},${tg},${tb},0.85)`;
        ctx.beginPath();
        ctx.moveTo(x, y + step);
        ctx.lineTo(x + step, y);
        if (norm > 0.42) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + step, y + step);
        }
        if (norm > 0.72) {
          ctx.moveTo(x, y + step * 0.5);
          ctx.lineTo(x + step, y + step * 0.5);
        }
        ctx.stroke();
      }
    }
    return;
  }

  if (options.effect === 'noise-field') {
    const step = Math.max(7, Math.round(6 + scale * 1.7));
    const len = step * (0.7 + (intensity / 100) * 0.7);
    ctx.lineWidth = 1.25;
    for (let y = 0; y < targetH; y += step) {
      const ny = y / targetH;
      for (let x = 0; x < targetW; x += step) {
        const nx = x / targetW;
        const [r, g, b, l] = sampleRgb(nx, ny);
        if (l < 18) continue;
        const angle = (Math.sin(nx * 6.5) + Math.cos(ny * 6.5) + hash2d(x, y) * 0.7) * Math.PI;
        const [tr, tg, tb] = resolveTintColor(r, g, b, l, options.colorMode);
        ctx.strokeStyle = `rgba(${tr},${tg},${tb},0.9)`;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
        ctx.stroke();
      }
    }
    return;
  }

  // Matrix Rain
  const cell = Math.max(10, Math.round(9 + scale * 1.4));
  const cols = Math.max(1, Math.floor(targetW / cell));
  const rows = Math.max(1, Math.floor(targetH / cell));
  ctx.font = `600 ${cell - 1}px "Cascadia Code", Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const effectiveMode = options.colorMode === 'original' ? 'emerald' : options.colorMode;
  for (let cIdx = 0; cIdx < cols; cIdx++) {
    const dropRow = matrixState
      ? Math.floor((matrixState.drops[cIdx % matrixState.drops.length] ?? 0) % (rows + 12))
      : Math.floor((hash2d(cIdx, 1) * rows + timePhase * 16) % (rows + 12));

    for (let rIdx = 0; rIdx < rows; rIdx++) {
      const nx = (cIdx + 0.5) / cols;
      const ny = (rIdx + 0.5) / rows;
      const [r, g, b, l] = sampleRgb(nx, ny);
      const distFromHead = (dropRow - rIdx + rows + 12) % (rows + 12);
      const streamBoost = distFromHead === 0 ? 1.0 : distFromHead < 9 ? 1 - distFromHead / 9 : 0.18;
      const combined = Math.min(255, l * (0.45 + streamBoost * 0.85));
      if (combined < 18) continue;

      const glyphIdx = Math.floor((hash2d(cIdx, rIdx) * 100 + timePhase * 4) % MATRIX_GLYPHS.length);
      const glyph = MATRIX_GLYPHS[glyphIdx] ?? '0';
      const [tr, tg, tb] = resolveTintColor(r, g, b, combined, effectiveMode);
      ctx.fillStyle = distFromHead === 0 ? '#ffffff' : `rgb(${tr},${tg},${tb})`;
      ctx.fillText(glyph, (cIdx + 0.5) * cell, (rIdx + 0.5) * cell);
    }
  }
}
