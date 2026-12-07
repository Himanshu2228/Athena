import type { CustomEffectId, CustomEffectOptions, EffectColorMode } from './types.js';

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function resolveTint(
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

export const EXTRA_RASTER_EFFECTS = new Set<CustomEffectId>([
  'prism-pulse',
  'cyber-glitch',
  'neon-pulse',
  'ripple-wave',
  'blueprint',
  'duotone-pop',
  'oil-mosaic',
  'thermal-ir',
  'crt-phosphor',
  'chrono-echo',
  'quantum-fold',
  'solar-eclipse',
  'liquid-mercury',
]);

export const EXTRA_VECTOR_EFFECTS = new Set<CustomEffectId>([
  'origami-fold',
  'bokeh-bloom',
  'ink-lattice',
  'bio-lichen',
]);

function thermalColor(t: number): [number, number, number] {
  if (t < 0.25) {
    const k = t / 0.25;
    return [Math.round(8 + k * 62), Math.round(2 + k * 8), Math.round(28 + k * 120)];
  }
  if (t < 0.52) {
    const k = (t - 0.25) / 0.27;
    return [Math.round(70 + k * 155), Math.round(10 + k * 25), Math.round(148 - k * 48)];
  }
  if (t < 0.78) {
    const k = (t - 0.52) / 0.26;
    return [Math.round(225 + k * 30), Math.round(35 + k * 145), Math.round(100 - k * 90)];
  }
  const k = (t - 0.78) / 0.22;
  return [255, Math.round(180 + k * 72), Math.round(10 + k * 195)];
}

/**
 * Processes the extra raster shaders including Chrono Echo, Quantum Fold, Solar Eclipse, and Liquid Mercury.
 */
export function processExtraPixelEffect(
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

  if (effect === 'thermal-ir') {
    const boost = 0.65 + (intensity / 100) * 0.85;
    for (let i = 0; i < src.length; i += 4) {
      const l = luminance(src[i] ?? 0, src[i + 1] ?? 0, src[i + 2] ?? 0);
      const t = Math.max(0, Math.min(1, (l / 255) * boost));
      const [tr, tg, tb] = thermalColor(t);
      out[i] = tr;
      out[i + 1] = tg;
      out[i + 2] = tb;
      out[i + 3] = 255;
    }
    return out;
  }

  if (effect === 'duotone-pop') {
    const shadow: [number, number, number] =
      colorMode === 'emerald'
        ? [6, 28, 24]
        : colorMode === 'violet'
          ? [22, 8, 44]
          : colorMode === 'mono'
            ? [10, 10, 12]
            : [16, 12, 48];
    const highlight: [number, number, number] =
      colorMode === 'emerald'
        ? [80, 255, 190]
        : colorMode === 'violet'
          ? [235, 130, 255]
          : colorMode === 'mono'
            ? [245, 245, 245]
            : [56, 224, 255];
    const gamma = 1.4 - (intensity / 100) * 0.7;

    for (let i = 0; i < src.length; i += 4) {
      const l = luminance(src[i] ?? 0, src[i + 1] ?? 0, src[i + 2] ?? 0);
      const t = Math.pow(Math.max(0, Math.min(1, l / 255)), gamma);
      out[i] = clampByte(shadow[0] + (highlight[0] - shadow[0]) * t);
      out[i + 1] = clampByte(shadow[1] + (highlight[1] - shadow[1]) * t);
      out[i + 2] = clampByte(shadow[2] + (highlight[2] - shadow[2]) * t);
      out[i + 3] = 255;
    }
    return out;
  }

  if (effect === 'crt-phosphor') {
    const pitch = Math.max(2, Math.round(scale * 0.7));
    const dim = 0.25 + (1 - intensity / 100) * 0.35;
    for (let y = 0; y < height; y++) {
      const scanDim = y % Math.max(2, pitch) === 0 ? 0.58 : 1.0;
      for (let x = 0; x < width; x++) {
        const si = (y * width + x) * 4;
        const r = src[si] ?? 0;
        const g = src[si + 1] ?? 0;
        const b = src[si + 2] ?? 0;
        const [tr, tg, tb] = resolveTint(r, g, b, luminance(r, g, b), colorMode);
        const sub = Math.floor(x / Math.max(1, Math.floor(pitch / 2))) % 3;
        out[si] = clampByte(tr * (sub === 0 ? 1.28 : dim) * scanDim);
        out[si + 1] = clampByte(tg * (sub === 1 ? 1.28 : dim) * scanDim);
        out[si + 2] = clampByte(tb * (sub === 2 ? 1.28 : dim) * scanDim);
        out[si + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'blueprint') {
    const gridGap = Math.max(12, Math.round(10 + scale * 3));
    const edgeBoost = 0.8 + (intensity / 100) * 2.0;
    const gray = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) {
      const si = i * 4;
      gray[i] = luminance(src[si] ?? 0, src[si + 1] ?? 0, src[si + 2] ?? 0);
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const di = (y * width + x) * 4;
        const isGrid = x % gridGap === 0 || y % gridGap === 0;
        let mag = 0;
        if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          const gx =
            -(gray[(y - 1) * width + (x - 1)] ?? 0) +
            (gray[(y - 1) * width + (x + 1)] ?? 0) -
            2 * (gray[y * width + (x - 1)] ?? 0) +
            2 * (gray[y * width + (x + 1)] ?? 0) -
            (gray[(y + 1) * width + (x - 1)] ?? 0) +
            (gray[(y + 1) * width + (x + 1)] ?? 0);
          const gy =
            -(gray[(y - 1) * width + (x - 1)] ?? 0) -
            2 * (gray[(y - 1) * width + x] ?? 0) -
            (gray[(y - 1) * width + (x + 1)] ?? 0) +
            (gray[(y + 1) * width + (x - 1)] ?? 0) +
            2 * (gray[(y + 1) * width + x] ?? 0) +
            (gray[(y + 1) * width + (x + 1)] ?? 0);
          mag = Math.min(1, (Math.hypot(gx, gy) * edgeBoost) / 220);
        }
        const baseL = (gray[y * width + x] ?? 0) / 255;
        const gridBoost = isGrid ? 0.16 : 0;
        out[di] = clampByte(8 + baseL * 24 + mag * 215 + gridBoost * 95);
        out[di + 1] = clampByte(28 + baseL * 64 + mag * 218 + gridBoost * 155);
        out[di + 2] = clampByte(68 + baseL * 95 + mag * 185 + gridBoost * 185);
        out[di + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'oil-mosaic') {
    const rad = Math.max(2, Math.min(4, Math.round(scale * 0.45)));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let bestVar = Infinity;
        let bestR = 0;
        let bestG = 0;
        let bestB = 0;

        for (let q = 0; q < 4; q++) {
          const x0 = q % 2 === 0 ? Math.max(0, x - rad) : x;
          const x1 = q % 2 === 0 ? x : Math.min(width - 1, x + rad);
          const y0 = q < 2 ? Math.max(0, y - rad) : y;
          const y1 = q < 2 ? y : Math.min(height - 1, y + rad);

          let sr = 0;
          let sg = 0;
          let sb = 0;
          let sl = 0;
          let sl2 = 0;
          let cnt = 0;
          for (let yy = y0; yy <= y1; yy++) {
            for (let xx = x0; xx <= x1; xx++) {
              const si = (yy * width + xx) * 4;
              const r = src[si] ?? 0;
              const g = src[si + 1] ?? 0;
              const b = src[si + 2] ?? 0;
              const l = luminance(r, g, b);
              sr += r;
              sg += g;
              sb += b;
              sl += l;
              sl2 += l * l;
              cnt++;
            }
          }
          if (cnt > 0) {
            const meanL = sl / cnt;
            const variance = sl2 / cnt - meanL * meanL;
            if (variance < bestVar) {
              bestVar = variance;
              bestR = sr / cnt;
              bestG = sg / cnt;
              bestB = sb / cnt;
            }
          }
        }

        const di = (y * width + x) * 4;
        const [tr, tg, tb] = resolveTint(bestR, bestG, bestB, luminance(bestR, bestG, bestB), colorMode);
        out[di] = clampByte(tr);
        out[di + 1] = clampByte(tg);
        out[di + 2] = clampByte(tb);
        out[di + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'prism-pulse') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const freq = 0.06 + (scale / 10) * 0.14;
    const strength = 0.35 + (intensity / 100) * 0.65;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        const wave = Math.sin(dist * freq - timePhase * 4.5);
        const si = (y * width + x) * 4;
        const r = src[si] ?? 0;
        const g = src[si + 1] ?? 0;
        const b = src[si + 2] ?? 0;
        const l = luminance(r, g, b) / 255;
        const pr = 128 + 127 * Math.sin(dist * freq - timePhase * 4.5);
        const pg = 128 + 127 * Math.sin(dist * freq - timePhase * 4.5 + 2.09);
        const pb = 128 + 127 * Math.sin(dist * freq - timePhase * 4.5 + 4.18);
        const mix = (0.35 + 0.65 * Math.max(0, wave)) * strength * (0.35 + 0.65 * l);
        out[si] = clampByte(r * (1 - mix) + pr * mix);
        out[si + 1] = clampByte(g * (1 - mix) + pg * mix);
        out[si + 2] = clampByte(b * (1 - mix) + pb * mix);
        out[si + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'cyber-glitch') {
    const sliceH = Math.max(4, Math.round(scale * 2.5));
    const maxShift = Math.max(4, Math.round((intensity / 100) * 26));
    const tickBucket = Math.floor(timePhase * 8);
    for (let y = 0; y < height; y++) {
      const sliceIdx = Math.floor(y / sliceH);
      const trigger = hash2d(sliceIdx, tickBucket);
      const dx = trigger > 0.68 ? Math.round((hash2d(sliceIdx + 11, tickBucket) - 0.5) * 2 * maxShift) : 0;
      const rgbSplit = trigger > 0.52 ? Math.max(2, Math.round(scale * 0.9)) : 1;

      for (let x = 0; x < width; x++) {
        const sx = Math.max(0, Math.min(width - 1, x + dx));
        const rx = Math.max(0, Math.min(width - 1, sx - rgbSplit));
        const bx = Math.max(0, Math.min(width - 1, sx + rgbSplit));
        const di = (y * width + x) * 4;
        const r = src[(y * width + rx) * 4] ?? 0;
        const g = src[(y * width + sx) * 4 + 1] ?? 0;
        const b = src[(y * width + bx) * 4 + 2] ?? 0;
        const [tr, tg, tb] = resolveTint(r, g, b, luminance(r, g, b), colorMode);
        out[di] = clampByte(tr);
        out[di + 1] = clampByte(tg);
        out[di + 2] = clampByte(tb);
        out[di + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'neon-pulse') {
    const pulse = 0.65 + 0.55 * Math.sin(timePhase * 3.2);
    const edgeGain = (0.7 + (intensity / 100) * 2.2) * pulse;
    const gray = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) {
      const si = i * 4;
      gray[i] = luminance(src[si] ?? 0, src[si + 1] ?? 0, src[si + 2] ?? 0);
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const si = (y * width + x) * 4;
        let mag = 0;
        if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          const gx =
            -(gray[(y - 1) * width + (x - 1)] ?? 0) +
            (gray[(y - 1) * width + (x + 1)] ?? 0) -
            2 * (gray[y * width + (x - 1)] ?? 0) +
            2 * (gray[y * width + (x + 1)] ?? 0) -
            (gray[(y + 1) * width + (x - 1)] ?? 0) +
            (gray[(y + 1) * width + (x + 1)] ?? 0);
          const gy =
            -(gray[(y - 1) * width + (x - 1)] ?? 0) -
            2 * (gray[(y - 1) * width + x] ?? 0) -
            (gray[(y - 1) * width + (x + 1)] ?? 0) +
            (gray[(y + 1) * width + (x - 1)] ?? 0) +
            2 * (gray[(y + 1) * width + x] ?? 0) +
            (gray[(y + 1) * width + (x + 1)] ?? 0);
          mag = Math.min(255, Math.hypot(gx, gy) * edgeGain);
        }
        const [nr, ng, nb] = resolveTint(
          src[si] ?? 120,
          src[si + 1] ?? 220,
          src[si + 2] ?? 255,
          mag,
          colorMode === 'original' ? 'violet' : colorMode
        );
        out[si] = clampByte((src[si] ?? 0) * 0.16 + nr);
        out[si + 1] = clampByte((src[si + 1] ?? 0) * 0.16 + ng);
        out[si + 2] = clampByte((src[si + 2] ?? 0) * 0.16 + nb);
        out[si + 3] = 255;
      }
    }
    return out;
  }

  if (effect === 'ripple-wave') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const amp = 1.5 + (intensity / 100) * 9.5;
    const waveFreq = 0.08 + (scale / 10) * 0.16;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy) + 0.001;
        const disp = Math.sin(dist * waveFreq - timePhase * 5.0) * amp;
        const sx = Math.max(0, Math.min(width - 1, Math.round(x + (dx / dist) * disp)));
        const sy = Math.max(0, Math.min(height - 1, Math.round(y + (dy / dist) * disp)));
        const si = (sy * width + sx) * 4;
        const di = (y * width + x) * 4;
        const r = src[si] ?? 0;
        const g = src[si + 1] ?? 0;
        const b = src[si + 2] ?? 0;
        const [tr, tg, tb] = resolveTint(r, g, b, luminance(r, g, b), colorMode);
        out[di] = tr;
        out[di + 1] = tg;
        out[di + 2] = tb;
        out[di + 3] = 255;
      }
    }
    return out;
  }

  // 1. CHRONO ECHO (Live counter-rotating orbital spacetime rings)
  if (effect === 'chrono-echo') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const ringThick = Math.max(10, Math.round(8 + scale * 3.2));
    const speed = 0.35 + (intensity / 100) * 1.1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        const ringIdx = Math.floor(dist / ringThick);
        const seam = Math.abs((dist % ringThick) - ringThick * 0.5) > ringThick * 0.45;
        const dir = ringIdx % 2 === 0 ? 1 : -1;
        const rot = timePhase * speed * dir * (0.4 + (ringIdx % 4) * 0.22);
        const cosA = Math.cos(rot);
        const sinA = Math.sin(rot);
        const sx = Math.max(0, Math.min(width - 1, Math.round(cx + dx * cosA - dy * sinA)));
        const sy = Math.max(0, Math.min(height - 1, Math.round(cy + dx * sinA + dy * cosA)));
        const si = (sy * width + sx) * 4;
        const di = (y * width + x) * 4;
        const r = src[si] ?? 0;
        const g = src[si + 1] ?? 0;
        const b = src[si + 2] ?? 0;
        const [tr, tg, tb] = resolveTint(r, g, b, luminance(r, g, b), colorMode);
        out[di] = seam ? clampByte(tr * 0.35 + 22) : tr;
        out[di + 1] = seam ? clampByte(tg * 0.35 + 145) : tg;
        out[di + 2] = seam ? clampByte(tb * 0.35 + 210) : tb;
        out[di + 3] = 255;
      }
    }
    return out;
  }

  // 2. QUANTUM FOLD (Crystalline obsidian prism mirror-fold refraction)
  if (effect === 'quantum-fold') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const folds = Math.max(4, Math.round(4 + (11 - scale)));
    const sector = (Math.PI * 2) / folds;
    const dispersion = 1 + (intensity / 100) * 5;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        let ang = Math.atan2(dy, dx);
        if (ang < 0) ang += Math.PI * 2;
        const foldIdx = Math.floor(ang / sector);
        let localAng = ang - foldIdx * sector;
        if (foldIdx % 2 === 1) localAng = sector - localAng;

        const nearCrease = localAng < 0.035 || sector - localAng < 0.035;
        const fx = cx + dist * Math.cos(localAng);
        const fy = cy + dist * Math.sin(localAng);

        const rx = Math.max(0, Math.min(width - 1, Math.round(fx - dispersion)));
        const gx = Math.max(0, Math.min(width - 1, Math.round(fx)));
        const bx = Math.max(0, Math.min(width - 1, Math.round(fx + dispersion)));
        const sy = Math.max(0, Math.min(height - 1, Math.round(fy)));

        const r = src[(sy * width + rx) * 4] ?? 0;
        const g = src[(sy * width + gx) * 4 + 1] ?? 0;
        const b = src[(sy * width + bx) * 4 + 2] ?? 0;
        const [tr, tg, tb] = resolveTint(r, g, b, luminance(r, g, b), colorMode);
        const di = (y * width + x) * 4;
        out[di] = nearCrease ? clampByte(tr * 0.5 + 90) : tr;
        out[di + 1] = nearCrease ? clampByte(tg * 0.5 + 185) : tg;
        out[di + 2] = nearCrease ? clampByte(tb * 0.5 + 235) : tb;
        out[di + 3] = 255;
      }
    }
    return out;
  }

  // 3. SOLAR ECLIPSE (Live coronal plasma ring + inverted shadow disc)
  if (effect === 'solar-eclipse') {
    const cx = width * 0.5 + Math.cos(timePhase * 0.8) * width * 0.08;
    const cy = height * 0.5 + Math.sin(timePhase * 1.1) * height * 0.06;
    const radius = Math.min(width, height) * (0.22 + (scale / 10) * 0.18);
    const flareAmp = 0.5 + (intensity / 100) * 1.3;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        const rays = 0.6 + 0.4 * Math.sin(ang * 14 + timePhase * 3.5) * Math.cos(ang * 7 - timePhase * 2);
        const si = (y * width + x) * 4;
        const r = src[si] ?? 0;
        const g = src[si + 1] ?? 0;
        const b = src[si + 2] ?? 0;
        const l = luminance(r, g, b);

        if (dist < radius) {
          // Inside eclipse umbra: inverted dark-relief silhouette
          const inv = 255 - l;
          const [tr, tg, tb] = resolveTint(255 - r, 255 - g, 255 - b, inv * 0.55, colorMode);
          out[si] = clampByte(tr * 0.7);
          out[si + 1] = clampByte(tg * 0.7);
          out[si + 2] = clampByte(tb * 0.85);
        } else {
          const ringDist = Math.max(0, dist - radius);
          const corona = Math.exp(-ringDist / (10 + scale * 3)) * flareAmp * (0.65 + 0.5 * rays);
          const [tr, tg, tb] = resolveTint(r, g, b, l, colorMode);
          out[si] = clampByte(tr * 0.65 + corona * 255);
          out[si + 1] = clampByte(tg * 0.65 + corona * 170);
          out[si + 2] = clampByte(tb * 0.65 + corona * 90);
        }
        out[si + 3] = 255;
      }
    }
    return out;
  }

  // 4. LIQUID MERCURY (Live 3D normal-mapped molten chrome heightfield)
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const si = i * 4;
    gray[i] = luminance(src[si] ?? 0, src[si + 1] ?? 0, src[si + 2] ?? 0);
  }
  const lightX = Math.cos(timePhase * 1.6) * 0.75;
  const lightY = Math.sin(timePhase * 1.6) * 0.75;
  const lightZ = 0.65;
  const bump = (0.4 + (scale / 10) * 1.4) * (0.5 + (intensity / 100) * 1.5);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const ym = Math.max(0, y - 1);
      const yp = Math.min(height - 1, y + 1);

      const dx = ((gray[y * width + xp] ?? 0) - (gray[y * width + xm] ?? 0)) * bump * 0.04;
      const dy = ((gray[yp * width + x] ?? 0) - (gray[ym * width + x] ?? 0)) * bump * 0.04;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;

      const diff = Math.max(0.08, nx * lightX + ny * lightY + nz * lightZ);
      const spec = Math.pow(Math.max(0, diff), 10) * 210;
      const si = (y * width + x) * 4;
      const l = gray[y * width + x] ?? 0;
      const chromeVal = clampByte(l * diff * 0.72 + spec + 18);
      const [tr, tg, tb] = resolveTint(
        clampByte((src[si] ?? 180) * 0.45 + chromeVal * 0.75),
        clampByte((src[si + 1] ?? 190) * 0.45 + chromeVal * 0.78),
        clampByte((src[si + 2] ?? 210) * 0.45 + chromeVal * 0.85),
        chromeVal,
        colorMode
      );
      out[si] = tr;
      out[si + 1] = tg;
      out[si + 2] = tb;
      out[si + 3] = 255;
    }
  }
  return out;
}

/**
 * Renders extra vector/particle effects including Origami Fold, Bokeh Bloom, Ink Lattice, and Bio-Lichen.
 */
export function renderExtraVectorEffect(
  ctx: CanvasRenderingContext2D,
  srcData: ImageData,
  targetW: number,
  targetH: number,
  options: CustomEffectOptions,
  timePhase = 0
): void {
  const { width, height, data } = srcData;
  const scale = Math.max(1, Math.min(10, options.scale));
  const intensity = Math.max(0, Math.min(100, options.intensity));
  const { effect, colorMode } = options;

  const sampleRgb = (nx: number, ny: number): [number, number, number, number] => {
    const sx = Math.max(0, Math.min(width - 1, Math.floor(nx * (width - 1))));
    const sy = Math.max(0, Math.min(height - 1, Math.floor(ny * (height - 1))));
    const si = (sy * width + sx) * 4;
    const r = data[si] ?? 0;
    const g = data[si + 1] ?? 0;
    const b = data[si + 2] ?? 0;
    return [r, g, b, luminance(r, g, b)];
  };

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);

  if (effect === 'origami-fold') {
    const cell = Math.max(14, Math.round(12 + scale * 3.8));
    for (let y = 0; y < targetH; y += cell) {
      for (let x = 0; x < targetW; x += cell) {
        const [r1, g1, b1, l1] = sampleRgb(Math.min(1, (x + cell * 0.3) / targetW), Math.min(1, (y + cell * 0.3) / targetH));
        const [tr1, tg1, tb1] = resolveTint(r1, g1, b1, Math.min(255, l1 * 1.08), colorMode);
        ctx.fillStyle = `rgb(${tr1},${tg1},${tb1})`;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + cell, y);
        ctx.lineTo(x, y + cell);
        ctx.closePath();
        ctx.fill();

        const [r2, g2, b2, l2] = sampleRgb(Math.min(1, (x + cell * 0.72) / targetW), Math.min(1, (y + cell * 0.72) / targetH));
        const [tr2, tg2, tb2] = resolveTint(r2, g2, b2, l2 * 0.86, colorMode);
        ctx.fillStyle = `rgb(${tr2},${tg2},${tb2})`;
        ctx.beginPath();
        ctx.moveTo(x + cell, y);
        ctx.lineTo(x + cell, y + cell);
        ctx.lineTo(x, y + cell);
        ctx.closePath();
        ctx.fill();
      }
    }
    return;
  }

  if (effect === 'bokeh-bloom') {
    const step = Math.max(10, Math.round(8 + scale * 2.5));
    const minL = 70 + (1 - intensity / 100) * 90;
    for (let y = 0; y < targetH; y += step) {
      for (let x = 0; x < targetW; x += step) {
        const jx = x + (hash2d(x, y) - 0.5) * step * 0.9;
        const jy = y + (hash2d(y + 17, x + 3) - 0.5) * step * 0.9;
        const [r, g, b, l] = sampleRgb(jx / targetW, jy / targetH);
        if (l < minL) continue;
        const radius = step * (0.55 + hash2d(x + 9, y + 5) * 0.95);
        const [tr, tg, tb] = resolveTint(r, g, b, l, colorMode);
        ctx.fillStyle = `rgba(${tr},${tg},${tb},0.28)`;
        ctx.strokeStyle = `rgba(${tr},${tg},${tb},0.55)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(jx, jy, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    return;
  }

  if (effect === 'ink-lattice') {
    // Live woven diamond neural lattice with traveling energy pulses
    const step = Math.max(12, Math.round(10 + scale * 2.4));
    const pulseSpeed = 2.5 + (intensity / 100) * 5;
    for (let y = 0; y < targetH; y += step) {
      for (let x = 0; x < targetW; x += step) {
        const [r, g, b, l] = sampleRgb((x + step * 0.5) / targetW, (y + step * 0.5) / targetH);
        if (l < 16) continue;
        const wave = 0.55 + 0.45 * Math.sin(x * 0.05 + y * 0.05 - timePhase * pulseSpeed);
        const [tr, tg, tb] = resolveTint(r, g, b, Math.min(255, l * (0.7 + wave * 0.65)), colorMode === 'original' ? 'cyan' : colorMode);
        ctx.strokeStyle = `rgba(${tr},${tg},${tb},${(0.35 + (l / 255) * 0.65 * wave).toFixed(2)})`;
        ctx.lineWidth = 0.8 + (l / 255) * 1.4;
        ctx.beginPath();
        ctx.moveTo(x + step * 0.5, y);
        ctx.lineTo(x + step, y + step * 0.5);
        ctx.lineTo(x + step * 0.5, y + step);
        ctx.lineTo(x, y + step * 0.5);
        ctx.closePath();
        ctx.stroke();
      }
    }
    return;
  }

  // BIO-LICHEN (Live bioluminescent branching gradient tendrils)
  const step = Math.max(11, Math.round(9 + scale * 2.2));
  const swayAmp = 0.35 + (intensity / 100) * 0.9;
  for (let y = step; y < targetH - step; y += step) {
    for (let x = step; x < targetW - step; x += step) {
      const [r, g, b, l] = sampleRgb(x / targetW, y / targetH);
      if (l < 28) continue;
      const [, , , lx] = sampleRgb((x + step) / targetW, y / targetH);
      const [, , , ly] = sampleRgb(x / targetW, (y + step) / targetH);
      const baseAngle = Math.atan2(ly - l, lx - l) + Math.sin(timePhase * 2.2 + x * 0.03 + y * 0.03) * swayAmp;
      const len = step * (0.85 + (l / 255) * 0.95);
      const [tr, tg, tb] = resolveTint(r, g, b, l, colorMode === 'original' ? 'emerald' : colorMode);
      ctx.strokeStyle = `rgba(${tr},${tg},${tb},0.85)`;
      ctx.lineWidth = 1.1;

      const mx = x + Math.cos(baseAngle) * len * 0.55;
      const my = y + Math.sin(baseAngle) * len * 0.55;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(mx, my);
      ctx.lineTo(mx + Math.cos(baseAngle + 0.52) * len * 0.48, my + Math.sin(baseAngle + 0.52) * len * 0.48);
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(baseAngle - 0.52) * len * 0.48, my + Math.sin(baseAngle - 0.52) * len * 0.48);
      ctx.stroke();
    }
  }
}
