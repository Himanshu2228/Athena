import React, { useEffect, useRef } from 'react';

interface AthenaEyesProps {
  /** Vertical center fraction for the eyes (e.g. 0.35 moves them slightly up). */
  verticalRatio?: number;
}

const SIGNATURE_QUOTES = [
  'we are made of stars',
  'look beyond what you see',
  'every thought leaves a trace',
  'the universe lives within us',
  'beauty exists in the details',
  'we become what we believe',
  'silence has its own language',
  'nothing is ever truly invisible',
  'your perception creates your world',
  'the truth hides between the lines',
  'consciousness observing itself',
  'there is more than meets the eye',
  'even darkness carries meaning',
  'wonder is a form of intelligence',
  'the world is written in patterns',
  'what you seek is seeking you',
  'everything is connected',
  'look closer',
  'stay curious',
];

const SHORT_WORDS = [
  'existence', 'perception', 'eternity', 'wonder', 'look closer',
  'stay curious', 'consciousness', 'clarity', 'horizon', 'infinity',
  'presence', 'silence', 'radiance', 'reflection', 'insight',
  'mystery', 'serenity', 'awakening', 'harmony', 'cosmos',
  'memory', 'origin', 'vision', 'truth', 'light', 'lucid',
  'illuminate', 'discover', 'focus',
];

const PUPIL_WORDS = [
  'within', 'silence', 'origin', 'eternity', 'mystery', 'depth',
  'unseen', 'essence', 'center', 'stillness', 'cosmos', 'infinite',
  'truth', 'source', 'soul', 'awareness', 'core', 'void',
];

const HIGHLIGHT_WORDS = [
  'light', 'clarity', 'wonder', 'truth', 'shine', 'vision',
  'lucid', 'spark', 'pure', 'awake', 'vivid', 'radiance', 'glow',
];

const PALETTE = {
  canvasBg: '#000000',
  bgDark: ['rgb(36,58,96)', 'rgb(42,66,108)', 'rgb(46,50,92)', 'rgb(32,52,86)', 'rgb(50,74,118)'],
  bgOrbital: ['rgb(62,94,148)', 'rgb(74,82,144)', 'rgb(56,86,138)', 'rgb(80,110,164)'],
  sclera: [[244, 248, 255], [242, 236, 224], [208, 224, 244], [184, 212, 242], [228, 236, 248]] as const,
  irisOuter: ['rgb(32,78,175)', 'rgb(68,52,168)', 'rgb(24,108,168)', 'rgb(82,58,182)'],
  irisMid: ['rgb(0,222,252)', 'rgb(22,238,218)', 'rgb(45,155,255)', 'rgb(118,82,248)', 'rgb(0,198,210)', 'rgb(68,195,255)'],
  irisInner: ['rgb(135,250,255)', 'rgb(85,235,255)', 'rgb(185,245,255)', 'rgb(162,138,255)'],
  pupil: ['rgb(54,84,146)', 'rgb(60,92,158)', 'rgb(68,78,150)', 'rgb(50,78,136)'],
  highlight: ['rgba(255,255,255,0.94)', 'rgba(222,248,255,0.9)', 'rgba(190,240,255,0.86)'],
  eyelidRim: ['rgba(232,244,255,0.92)', 'rgba(196,222,250,0.88)', 'rgba(172,206,245,0.85)', 'rgba(218,232,252,0.9)'],
};

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)] as T;
}

function pickQuote(rng: () => number, mode: 'mixed' | 'short' | 'pupil' | 'highlight'): string {
  if (mode === 'highlight') return pick(HIGHLIGHT_WORDS, rng);
  if (mode === 'pupil') return pick(PUPIL_WORDS, rng);
  if (mode === 'short') return pick(SHORT_WORDS, rng);
  return rng() < 0.58 ? pick(SIGNATURE_QUOTES, rng) : pick(SHORT_WORDS, rng);
}

interface Geometry {
  w: number;
  h: number;
  leftEyeX: number;
  rightEyeX: number;
  eyesY: number;
  eyeHalfW: number;
  eyeHalfH: number;
  irisRadius: number;
  pupilRadius: number;
  scale: number;
  boxW: number;
  boxH: number;
}

function computeGeometry(w: number, h: number, verticalRatio: number): Geometry {
  const eyeHalfW = Math.max(72, Math.min(w * 0.178, h * 0.295));
  const eyeHalfH = eyeHalfW * 0.56;
  const eyeOffsetX = eyeHalfW * 1.24;
  const centerX = w * 0.5;
  const eyesY = Math.max(eyeHalfH * 1.22, h * verticalRatio);
  const irisRadius = eyeHalfH * 0.98;
  const pupilRadius = irisRadius * 0.36;
  const scale = Math.max(0.42, Math.min(w / 1400, h / 880));

  return {
    w,
    h,
    leftEyeX: centerX - eyeOffsetX,
    rightEyeX: centerX + eyeOffsetX,
    eyesY,
    eyeHalfW,
    eyeHalfH,
    irisRadius,
    pupilRadius,
    scale,
    boxW: Math.ceil(eyeHalfW * 2.25),
    boxH: Math.ceil(eyeHalfH * 2.65),
  };
}

function evalEyelidPoint(
  u: number,
  openness: number,
  geom: Geometry,
  mirror: boolean
): { yu: number; yl: number } {
  const uc = Math.max(-1, Math.min(1, mirror ? -u : u));
  const env = Math.pow(Math.max(0, 1 - uc * uc), 0.76);
  const upperArch = 1.0 - 0.11 * uc - 0.06 * uc * uc;
  const lowerArch = 1.0 + 0.13 * uc - 0.05 * uc * uc;

  const medialDip = 0.09 * geom.eyeHalfH * Math.exp(-Math.pow((uc + 0.89) / 0.2, 2));
  const lateralSweep = -0.06 * geom.eyeHalfH * Math.exp(-Math.pow((uc - 0.86) / 0.25, 2));
  const cornerLine = medialDip + lateralSweep;

  const yUpperOpen = -geom.eyeHalfH * 1.04 * env * upperArch + cornerLine;
  const yLowerOpen = geom.eyeHalfH * 0.88 * env * lowerArch + cornerLine;
  const yClosed = geom.eyeHalfH * 0.16 * env + cornerLine;

  const t = Math.max(0, Math.min(1, openness));
  return {
    yu: yClosed * (1 - t) + yUpperOpen * t,
    yl: yClosed * (1 - t) + yLowerOpen * t,
  };
}

function evalFieldStreamlineY(x: number, baseYOffset: number, geom: Geometry): number {
  const ul = (x - geom.leftEyeX) / geom.eyeHalfW;
  const ur = (x - geom.rightEyeX) / geom.eyeHalfW;
  const gaussianBell = 0.75 * (Math.exp(-0.5 * Math.pow(ul / 0.82, 2)) + Math.exp(-0.5 * Math.pow(ur / 0.82, 2)));
  const normY = Math.abs(baseYOffset) / Math.max(1, geom.eyeHalfH);
  const distAtten = Math.exp(-normY / 2.1);
  return geom.eyesY + baseYOffset + baseYOffset * 0.36 * gaussianBell * distAtten;
}

interface RimWord {
  u: number;
  vOffset: number;
  isUpper: boolean;
  text: string;
  fontSize: number;
  color: string;
  alpha: number;
}

interface BakedLayers {
  geom: Geometry;
  fieldCanvas: HTMLCanvasElement;
  scleraLeft: HTMLCanvasElement;
  scleraRight: HTMLCanvasElement;
  irisCanvas: HTMLCanvasElement;
  rimLeft: RimWord[];
  rimRight: RimWord[];
}

function drawRotatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  angleRad: number,
  fontSize: number,
  color: string,
  bold = false
): void {
  ctx.save();
  ctx.translate(x, y);
  if (Math.abs(angleRad) > 0.006) {
    ctx.rotate(angleRad);
  }
  ctx.font = `${bold ? 600 : 400} ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function buildScleraLayer(geom: Geometry, rng: () => number, mirror: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = geom.boxW;
  canvas.height = geom.boxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const bcx = geom.boxW / 2;
  const bcy = geom.boxH / 2;

  ctx.fillStyle = 'rgba(6, 11, 22, 0.98)';
  ctx.fillRect(0, 0, geom.boxW, geom.boxH);

  const rows = 20;
  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const vFrac = (rIdx + 0.5) / rows;
    const fsize = Math.max(7, Math.round((9.5 + 2.8 * Math.sin(vFrac * Math.PI)) * geom.scale));
    let uCursor = -0.97 + rng() * 0.03;

    while (uCursor < 0.97) {
      const mode = Math.abs(uCursor) > 0.65 ? 'short' : 'mixed';
      const quote = pickQuote(rng, mode);
      const isBold = rIdx % 4 === 0;
      ctx.font = `${isBold ? 600 : 400} ${fsize}px "Segoe UI", system-ui, sans-serif`;
      const wPx = ctx.measureText(quote).width;
      const du = (wPx + 6 * geom.scale) / geom.eyeHalfW;
      const uMid = uCursor + du * 0.5;
      if (uMid > 0.97) break;

      const p0 = evalEyelidPoint(uMid - 0.025, 1, geom, mirror);
      const p1 = evalEyelidPoint(uMid, 1, geom, mirror);
      const p2 = evalEyelidPoint(uMid + 0.025, 1, geom, mirror);
      if (p1.yl - p1.yu < fsize * 0.72) {
        uCursor += du * 0.65;
        continue;
      }

      const wyRel = p1.yu + vFrac * (p1.yl - p1.yu);
      const wxRel = uMid * geom.eyeHalfW;
      const y0 = p0.yu + vFrac * (p0.yl - p0.yu);
      const y2 = p2.yu + vFrac * (p2.yl - p2.yu);
      const slope = (y2 - y0) / (0.05 * geom.eyeHalfW);
      const angleRad = Math.atan(slope);

      const sphereShade = Math.max(
        0.38,
        Math.min(1, 1.16 - 0.62 * Math.pow(Math.abs(uMid), 1.55) - 0.22 * Math.pow(Math.abs(vFrac - 0.52) * 1.7, 1.5))
      );
      const brightness = sphereShade * Math.min(1, 0.56 + 0.7 * vFrac);
      const base = pick(PALETTE.sclera, rng);
      const r = Math.min(255, Math.round(base[0] * brightness));
      const g = Math.min(255, Math.round(base[1] * brightness));
      const b = Math.min(255, Math.round(base[2] * brightness));
      const a = Math.min(1, (205 + 50 * brightness) / 255);

      drawRotatedText(ctx, quote, bcx + wxRel, bcy + wyRel, angleRad, fsize, `rgba(${r},${g},${b},${a.toFixed(2)})`, isBold);
      uCursor += du;
    }
  }

  return canvas;
}

function buildIrisLayer(geom: Geometry, rng: () => number): HTMLCanvasElement {
  const dim = Math.ceil(geom.irisRadius * 2.38);
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const icx = dim / 2;
  const icy = dim / 2;

  // Ambient cyan iris glow + dark disc
  ctx.save();
  ctx.shadowColor = 'rgba(0, 210, 255, 0.42)';
  ctx.shadowBlur = Math.max(6, 12 * geom.scale);
  ctx.fillStyle = 'rgba(5, 10, 22, 0.96)';
  ctx.beginPath();
  ctx.arc(icx, icy, geom.irisRadius * 0.98, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Concentric iris word rings
  for (let rIdx = 0; rIdx < 14; rIdx++) {
    const rFrac = 0.96 - (rIdx / 13) * (0.96 - 0.37);
    const rad = geom.irisRadius * rFrac;
    const fsize = Math.max(7, Math.round((8.6 + (1 - rFrac) * 4.0) * geom.scale));
    const isBold = rIdx % 3 === 0;
    let theta = rng() * Math.PI * 2;
    const thetaEnd = theta + Math.PI * 2 - 0.04;

    while (theta < thetaEnd) {
      const word = pickQuote(rng, rFrac < 0.58 ? 'short' : 'mixed');
      ctx.font = `${isBold ? 600 : 400} ${fsize}px "Segoe UI", system-ui, sans-serif`;
      const wPx = ctx.measureText(word).width;
      const dTheta = (wPx + 5 * geom.scale) / Math.max(22, rad);
      const thetaMid = theta + dTheta * 0.5;
      if (thetaMid > thetaEnd) break;

      const wx = icx + rad * Math.cos(thetaMid);
      const wy = icy + rad * Math.sin(thetaMid);
      let rot = thetaMid + Math.PI / 2;
      if (Math.cos(rot) < 0) rot += Math.PI;

      const col = rFrac > 0.84 ? pick(PALETTE.irisOuter, rng) : rFrac > 0.48 ? pick(PALETTE.irisMid, rng) : pick(PALETTE.irisInner, rng);
      drawRotatedText(ctx, word, wx, wy, rot, fsize, col, isBold);
      theta += dTheta;
    }
  }

  // Radial iris spokes
  const nSpokes = 76;
  for (let s = 0; s < nSpokes; s++) {
    const theta = (s / nSpokes) * Math.PI * 2 + (rng() - 0.5) * 0.03;
    const rBand = 0.46 + rng() * 0.38;
    const rad = geom.irisRadius * rBand;
    const wx = icx + rad * Math.cos(theta);
    const wy = icy + rad * Math.sin(theta);
    let rot = theta;
    if (Math.cos(rot) < 0) rot += Math.PI;
    const fsize = Math.max(7, Math.round((8 + rng() * 2.5) * geom.scale));
    const col = rBand < 0.6 ? pick(PALETTE.irisInner, rng) : pick(PALETTE.irisMid, rng);
    ctx.globalAlpha = 0.72;
    drawRotatedText(ctx, pickQuote(rng, 'short'), wx, wy, rot, fsize, col, false);
  }
  ctx.globalAlpha = 1;

  // Pupil disc + inner typography
  ctx.fillStyle = 'rgba(3, 5, 11, 0.98)';
  ctx.beginPath();
  ctx.arc(icx, icy, geom.pupilRadius * 0.98, 0, Math.PI * 2);
  ctx.fill();

  for (const pFrac of [0.85, 0.62, 0.38]) {
    const radP = geom.pupilRadius * pFrac;
    const fsize = Math.max(6, Math.round((7.8 + (1 - pFrac) * 1.5) * geom.scale));
    let th = rng() * Math.PI * 2;
    const thEnd = th + Math.PI * 2 - 0.1;
    while (th < thEnd) {
      const word = pickQuote(rng, 'pupil');
      const dTh = Math.max(0.36, (word.length * fsize * 0.55) / Math.max(10, radP));
      const thMid = th + dTh * 0.5;
      if (thMid > thEnd) break;
      let rot = thMid + Math.PI / 2;
      if (Math.cos(rot) < 0) rot += Math.PI;
      drawRotatedText(
        ctx,
        word,
        icx + radP * Math.cos(thMid),
        icy + radP * Math.sin(thMid),
        rot,
        fsize,
        pick(PALETTE.pupil, rng),
        false
      );
      th += dTh;
    }
  }
  drawRotatedText(ctx, 'look within', icx, icy, 0, Math.max(7, Math.round(8.5 * geom.scale)), 'rgb(74,108,172)', true);

  // Crisp highlight catchlight words
  const hl1x = icx - geom.irisRadius * 0.34;
  const hl1y = icy - geom.irisRadius * 0.32;
  const ang1 = (-24 * Math.PI) / 180;
  for (let rh = -1; rh <= 1; rh++) {
    for (let ch = -1; ch <= 1; ch++) {
      const dx = ch * 28 * geom.scale;
      const dy = rh * 12 * geom.scale;
      const rx = dx * Math.cos(ang1) - dy * Math.sin(ang1);
      const ry = dx * Math.sin(ang1) + dy * Math.cos(ang1);
      drawRotatedText(
        ctx,
        pickQuote(rng, 'highlight'),
        hl1x + rx,
        hl1y + ry,
        ang1,
        Math.max(7, Math.round(9.5 * geom.scale)),
        pick(PALETTE.highlight, rng),
        true
      );
    }
  }

  return canvas;
}

function buildRimWords(geom: Geometry, rng: () => number): RimWord[] {
  const words: RimWord[] = [];
  const tempCanvas = document.createElement('canvas');
  const ctx = tempCanvas.getContext('2d');
  if (!ctx) return words;

  const addStream = (isUpper: boolean, vOffset: number, fontSize: number) => {
    let uCur = -0.95 + rng() * 0.02;
    while (uCur < 0.95) {
      const phrase = pickQuote(rng, Math.abs(uCur) > 0.6 ? 'short' : 'mixed');
      ctx.font = `600 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
      const wPx = ctx.measureText(phrase).width;
      const du = (wPx + 13 * geom.scale) / geom.eyeHalfW;
      const uMid = uCur + du * 0.5;
      if (uMid > 0.95) break;

      const edgeAtten = Math.max(0.45, 1 - 0.5 * Math.pow(Math.abs(uMid), 2.4));
      words.push({
        u: uMid,
        vOffset,
        isUpper,
        text: phrase,
        fontSize,
        color: pick(PALETTE.eyelidRim, rng),
        alpha: edgeAtten,
      });
      uCur += du;
    }
  };

  addStream(true, -7.5 * geom.scale, Math.max(8, Math.round(10.8 * geom.scale)));
  addStream(false, 7.5 * geom.scale, Math.max(8, Math.round(10.2 * geom.scale)));
  return words;
}

function buildFieldLayer(geom: Geometry, rng: () => number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = geom.w;
  canvas.height = geom.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = PALETTE.canvasBg;
  ctx.fillRect(0, 0, geom.w, geom.h);

  const rowSpacing = Math.max(13, 17 * geom.scale);
  const minOffset = -geom.eyesY - 40;
  const maxOffset = geom.h - geom.eyesY + 40;

  let rIdx = 0;
  for (let baseYOff = minOffset; baseYOff <= maxOffset; baseYOff += rowSpacing) {
    const fsize = rIdx % 4 === 0 ? Math.max(9, Math.round(11.8 * geom.scale)) : Math.max(8, Math.round(9.8 * geom.scale));
    let xCursor = 6 + rng() * 18;

    while (xCursor < geom.w - 8) {
      const text = pickQuote(rng, 'mixed');
      const isBold = rIdx % 5 === 0;
      ctx.font = `${isBold ? 600 : 400} ${fsize}px "Segoe UI", system-ui, sans-serif`;
      const wPx = ctx.measureText(text).width;
      const wx = xCursor + wPx * 0.5;
      if (wx - wPx * 0.5 > geom.w) break;

      const y0 = evalFieldStreamlineY(wx - 12, baseYOff, geom);
      const wy = evalFieldStreamlineY(wx, baseYOff, geom);
      const y2 = evalFieldStreamlineY(wx + 12, baseYOff, geom);

      if (wy >= -18 && wy <= geom.h + 18) {
        const angleRad = Math.atan((y2 - y0) / 24);
        const ul = (wx - geom.leftEyeX) / geom.eyeHalfW;
        const ur = (wx - geom.rightEyeX) / geom.eyeHalfW;
        const uRel = Math.abs(ul) < Math.abs(ur) ? ul : ur;
        const vRel = (wy - geom.eyesY) / geom.eyeHalfH;
        const ellDist = Math.hypot(uRel * 0.88, vRel * 0.78);

        const col = ellDist < 1.58 ? pick(PALETTE.bgOrbital, rng) : pick(PALETTE.bgDark, rng);
        ctx.globalAlpha = ellDist < 1.58 ? 0.88 : 0.78;
        drawRotatedText(ctx, text, wx, wy, angleRad, fsize, col, isBold);
      }

      xCursor += wPx + Math.max(8, 11 * geom.scale);
    }
    rIdx++;
  }
  ctx.globalAlpha = 1;
  return canvas;
}

/**
 * Full-bleed interactive HTML5 Canvas port of eye_within_words.py.
 * Sizes dynamically to the container and keeps eyes slightly raised for landing controls.
 */
export const AthenaEyes: React.FC<AthenaEyesProps> = ({ verticalRatio = 0.34 }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let layers: BakedLayers | null = null;
    let gazeX = 0;
    let gazeY = 0;
    let targetGazeX = 0;
    let targetGazeY = 0;

    const blink = {
      isBlinking: false,
      start: 0,
      closeDur: 125,
      holdDur: 45,
      openDur: 225,
      queuedDouble: false,
      nextBlink: performance.now() + 2600,
    };

    const rebuildLayers = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(320, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;

      const ctx = canvas.getContext('2d');
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);

      const geom = computeGeometry(w, h, verticalRatio);
      const rng = createSeededRng(20261130);

      layers = {
        geom,
        fieldCanvas: buildFieldLayer(geom, rng),
        scleraLeft: buildScleraLayer(geom, rng, true),
        scleraRight: buildScleraLayer(geom, rng, false),
        irisCanvas: buildIrisLayer(geom, rng),
        rimLeft: buildRimWords(geom, rng),
        rimRight: buildRimWords(geom, rng),
      };
    };

    rebuildLayers();

    let resizeTimer: number | undefined;
    const observer = new ResizeObserver(() => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(rebuildLayers, 90);
    });
    observer.observe(container);

    const onMouseMove = (e: MouseEvent) => {
      if (!layers) return;
      const rect = container.getBoundingClientRect();
      const nx = (e.clientX - (rect.left + rect.width * 0.5)) / Math.max(1, rect.width * 0.5);
      const ny = (e.clientY - (rect.top + layers.geom.eyesY)) / Math.max(1, rect.height * 0.5);
      targetGazeX = Math.max(-1, Math.min(1, nx)) * (layers.geom.eyeHalfW * 0.22);
      targetGazeY = Math.max(-1, Math.min(1, ny)) * (layers.geom.eyeHalfH * 0.16);
    };

    const onClick = () => {
      blink.isBlinking = true;
      blink.start = performance.now();
      blink.queuedDouble = false;
    };

    window.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('click', onClick);

    const renderEye = (
      ctx: CanvasRenderingContext2D,
      eyeCx: number,
      eyeCy: number,
      sclera: HTMLCanvasElement,
      rimWords: RimWord[],
      mirror: boolean,
      openness: number
    ) => {
      if (!layers) return;
      const { geom, irisCanvas } = layers;
      const bx = eyeCx - geom.boxW / 2;
      const by = eyeCy - geom.boxH / 2;

      if (openness > 0.015) {
        ctx.save();
        ctx.beginPath();
        const steps = 64;
        for (let i = 0; i <= steps; i++) {
          const u = -1.01 + (2.02 * i) / steps;
          const pt = evalEyelidPoint(u, openness, geom, mirror);
          const px = eyeCx + u * geom.eyeHalfW;
          const py = eyeCy + pt.yu;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        for (let i = steps; i >= 0; i--) {
          const u = -1.01 + (2.02 * i) / steps;
          const pt = evalEyelidPoint(u, openness, geom, mirror);
          ctx.lineTo(eyeCx + u * geom.eyeHalfW, eyeCy + pt.yl);
        }
        ctx.closePath();
        ctx.clip();

        ctx.fillStyle = 'rgb(6, 11, 22)';
        ctx.fillRect(bx, by, geom.boxW, geom.boxH);
        ctx.drawImage(sclera, bx + gazeX * 0.22, by + gazeY * 0.18);

        const ix = eyeCx + gazeX - irisCanvas.width / 2;
        const iy = eyeCy - geom.eyeHalfH * 0.04 + gazeY - irisCanvas.height / 2;
        ctx.drawImage(irisCanvas, ix, iy);
        ctx.restore();
      }

      for (const rw of rimWords) {
        const p0 = evalEyelidPoint(rw.u - 0.02, openness, geom, mirror);
        const p1 = evalEyelidPoint(rw.u, openness, geom, mirror);
        const p2 = evalEyelidPoint(rw.u + 0.02, openness, geom, mirror);
        const y0 = rw.isUpper ? p0.yu : p0.yl;
        const y1 = rw.isUpper ? p1.yu : p1.yl;
        const y2 = rw.isUpper ? p2.yu : p2.yl;
        const angleRad = Math.atan((y2 - y0) / (0.04 * geom.eyeHalfW));

        ctx.globalAlpha = rw.alpha;
        drawRotatedText(
          ctx,
          rw.text,
          eyeCx + rw.u * geom.eyeHalfW,
          eyeCy + y1 + rw.vOffset,
          angleRad,
          rw.fontSize,
          rw.color,
          true
        );
      }
      ctx.globalAlpha = 1;
    };

    let rafId = 0;
    let prevTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      const smooth = Math.min(1, dt * 8);
      gazeX += (targetGazeX - gazeX) * smooth;
      gazeY += (targetGazeY - gazeY) * smooth;

      if (!blink.isBlinking && now >= blink.nextBlink) {
        blink.isBlinking = true;
        blink.start = now;
        blink.closeDur = 115 + Math.random() * 25;
        blink.holdDur = 38 + Math.random() * 20;
        blink.openDur = 200 + Math.random() * 60;
        blink.queuedDouble = Math.random() < 0.24;
        blink.nextBlink = now + 3000 + Math.random() * 3000;
      }

      let openness = 1;
      if (blink.isBlinking) {
        const elapsed = now - blink.start;
        const total = blink.closeDur + blink.holdDur + blink.openDur;
        if (elapsed < 0) {
          openness = 1;
        } else if (elapsed < blink.closeDur) {
          const u = elapsed / blink.closeDur;
          openness = Math.max(0, 1 - (3 * u * u - 2 * u * u * u));
        } else if (elapsed < blink.closeDur + blink.holdDur) {
          openness = 0;
        } else if (elapsed < total) {
          const u = (elapsed - blink.closeDur - blink.holdDur) / blink.openDur;
          openness = Math.min(1, 1 - Math.pow(1 - u, 2.6));
        } else if (blink.queuedDouble) {
          blink.queuedDouble = false;
          blink.start = now + 45;
        } else {
          blink.isBlinking = false;
        }
      }

      const ctx = canvas.getContext('2d');
      if (ctx && layers) {
        const { geom, fieldCanvas, scleraLeft, scleraRight, rimLeft, rimRight } = layers;
        ctx.drawImage(fieldCanvas, 0, 0);
        renderEye(ctx, geom.leftEyeX, geom.eyesY, scleraLeft, rimLeft, true, openness);
        renderEye(ctx, geom.rightEyeX, geom.eyesY, scleraRight, rimRight, false, openness);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      if (resizeTimer) window.clearTimeout(resizeTimer);
      observer.disconnect();
      window.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('click', onClick);
    };
  }, [verticalRatio]);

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
      <canvas
        ref={canvasRef}
        aria-label="Athena dual eyes generative typography canvas"
        style={{ display: 'block', width: '100%', height: '100%', cursor: 'pointer' }}
      />
    </div>
  );
};
