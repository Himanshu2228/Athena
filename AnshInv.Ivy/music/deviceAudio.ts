export type MusicBarStyleId =
  | 'plain'
  | 'silk-strings'
  | 'shockwave-pulse'
  | 'razor-spikes'
  | 'halftone-matrix'
  | 'particle-columns'
  | 'harmonic-mesh'
  | 'mirror-peaks'
  | 'barcode-strips'
  | 'radial-halo'
  | 'aurora-ribbons'
  | 'orbital-rings'
  | 'prism-drops'
  | 'ascii-bars'
  | 'braille-wave'
  | 'matrix-pulse'
  | 'lissajous-math';

export type MusicBarPlacement = 'bar' | 'wallpaper';

export interface MusicBarConfig {
  style: MusicBarStyleId;
  /** Up to 3 custom hex colors. Empty array means crisp Black & White. */
  colors: string[];
  placement: MusicBarPlacement;
  /** Percentage size/scale (40..200). */
  sizePct: number;
}

export const MUSIC_BAR_STYLES: ReadonlyArray<{ id: MusicBarStyleId; label: string }> = [
  { id: 'plain', label: 'Plain' },
  { id: 'silk-strings', label: 'Silk Strings' },
  { id: 'shockwave-pulse', label: 'Shockwave Pulse' },
  { id: 'razor-spikes', label: 'Razor Spikes' },
  { id: 'halftone-matrix', label: 'Halftone Matrix' },
  { id: 'particle-columns', label: 'Particle Columns' },
  { id: 'harmonic-mesh', label: 'Harmonic Mesh' },
  { id: 'mirror-peaks', label: 'Mirror Peaks' },
  { id: 'barcode-strips', label: 'Barcode Strips' },
  { id: 'radial-halo', label: 'Radial Halo' },
  { id: 'aurora-ribbons', label: 'Aurora Ribbons' },
  { id: 'orbital-rings', label: 'Orbital Sonar' },
  { id: 'prism-drops', label: 'Prism Drops' },
  { id: 'ascii-bars', label: 'ASCII Meter' },
  { id: 'braille-wave', label: 'ASCII Curve' },
  { id: 'matrix-pulse', label: 'Matrix Rain' },
  { id: 'lissajous-math', label: 'Harmonic Math' },
];

export const DEFAULT_MUSIC_BAR_CONFIG: MusicBarConfig = {
  style: 'plain',
  colors: [],
  placement: 'bar',
  sizePct: 100,
};

export const clampMusicBarSize = (pct: number): number =>
  Math.max(40, Math.min(200, Math.round(pct)));

/** Validate & cap custom palette (empty = pure Black & White). */
export function resolveMusicBarColors(colors: readonly string[]): string[] {
  const valid = colors
    .map((c) => c.trim())
    .filter((c) => /^#[0-9a-fA-F]{6}$/.test(c))
    .slice(0, 3);
  return valid.length > 0 ? valid : ['#ffffff'];
}

export function normalizeMusicBarConfig(raw: Partial<MusicBarConfig> | null | undefined): MusicBarConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_MUSIC_BAR_CONFIG;
  const styleValid = MUSIC_BAR_STYLES.some((s) => s.id === raw.style);
  const colors = Array.isArray(raw.colors)
    ? raw.colors.filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 3)
    : [];
  return {
    style: styleValid && raw.style ? raw.style : DEFAULT_MUSIC_BAR_CONFIG.style,
    colors,
    placement: raw.placement === 'wallpaper' ? 'wallpaper' : 'bar',
    sizePct: typeof raw.sizePct === 'number' && Number.isFinite(raw.sizePct) ? clampMusicBarSize(raw.sizePct) : 100,
  };
}

/** Downsample FFT byte bins logarithmically so bass, vocals, and highs animate evenly. */
export function computeMusicBars(freqData: ArrayLike<number>, barCount: number): number[] {
  const count = Math.max(1, barCount);
  const len = freqData.length;
  if (len === 0) return Array.from({ length: count }, () => 0);

  const usableBins = Math.max(1, Math.min(len, Math.ceil(len * 0.78)));
  const bars = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    const t0 = Math.pow(i / count, 1.35);
    const t1 = Math.pow((i + 1) / count, 1.35);
    const start = Math.min(usableBins - 1, Math.floor(t0 * usableBins));
    const end = Math.max(start + 1, Math.min(usableBins, Math.ceil(t1 * usableBins)));
    let peak = 0;
    for (let b = start; b < end; b += 1) {
      if (freqData[b] > peak) peak = freqData[b];
    }
    bars[i] = Math.min(1, Math.max(0, peak / 255));
  }
  return bars;
}

export type DeviceAudioState = 'idle' | 'starting' | 'listening' | 'error';

export interface DeviceAudioStatus {
  state: DeviceAudioState;
  error?: string;
}

let status: DeviceAudioStatus = { state: 'idle' };
let stream: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let freqBuffer: Uint8Array<ArrayBuffer> | null = null;
let timeBuffer: Uint8Array<ArrayBuffer> | null = null;
let captureEpoch = 0;
const listeners = new Set<(s: DeviceAudioStatus) => void>();

function emitStatus(next: DeviceAudioStatus): void {
  status = next;
  for (const listener of listeners) listener(status);
}

export function getDeviceAudioStatus(): DeviceAudioStatus {
  return status;
}

export function subscribeDeviceAudioStatus(cb: (s: DeviceAudioStatus) => void): () => void {
  listeners.add(cb);
  cb(status);
  return () => listeners.delete(cb);
}

export function stopDeviceAudioCapture(): void {
  captureEpoch += 1;
  if (stream) {
    for (const track of stream.getTracks()) track.stop();
    stream = null;
  }
  analyser = null;
  freqBuffer = null;
  timeBuffer = null;
  if (audioCtx) {
    void audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  if (status.state !== 'idle') emitStatus({ state: 'idle' });
}

export async function startDeviceAudioCapture(): Promise<void> {
  if (status.state === 'listening' || status.state === 'starting') return;
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    emitStatus({ state: 'error', error: 'System audio capture unavailable in this environment.' });
    return;
  }

  const epoch = ++captureEpoch;
  emitStatus({ state: 'starting' });

  try {
    const captured = await navigator.mediaDevices.getDisplayMedia({
      video: { width: 1, height: 1, frameRate: 1 },
      audio: true,
    });

    if (epoch !== captureEpoch) {
      for (const track of captured.getTracks()) track.stop();
      return;
    }

    for (const vTrack of captured.getVideoTracks()) {
      vTrack.stop();
      captured.removeTrack(vTrack);
    }

    const audioTracks = captured.getAudioTracks();
    if (audioTracks.length === 0) {
      for (const track of captured.getTracks()) track.stop();
      emitStatus({ state: 'error', error: 'No device audio loopback track returned.' });
      return;
    }

    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(captured);
    const node = ctx.createAnalyser();
    node.fftSize = 256;
    node.smoothingTimeConstant = 0.78;
    // Connect only to analyser (never destination) so system loopback never echoes.
    source.connect(node);

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
      const wake = () => {
        if (audioCtx === ctx && ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        window.removeEventListener('pointerdown', wake);
        window.removeEventListener('keydown', wake);
      };
      window.addEventListener('pointerdown', wake, { once: true });
      window.addEventListener('keydown', wake, { once: true });
    }

    audioTracks[0].addEventListener('ended', () => {
      if (epoch === captureEpoch) stopDeviceAudioCapture();
    });

    stream = captured;
    audioCtx = ctx;
    analyser = node;
    freqBuffer = new Uint8Array(node.frequencyBinCount);
    timeBuffer = new Uint8Array(node.fftSize);
    emitStatus({ state: 'listening' });
  } catch (err) {
    if (epoch !== captureEpoch) return;
    const msg = err instanceof Error ? err.message : 'Unable to capture device sound.';
    emitStatus({ state: 'error', error: msg });
  }
}

export function getDeviceAudioLevels(barCount: number): number[] {
  if (!analyser || !freqBuffer) return Array.from({ length: barCount }, () => 0);
  analyser.getByteFrequencyData(freqBuffer);
  return computeMusicBars(freqBuffer, barCount);
}

/** Sample centered (-1..1) waveform points for wave/string/pulse visualizers. */
export function getDeviceTimeDomain(sampleCount: number): number[] {
  const count = Math.max(2, sampleCount);
  if (!analyser || !timeBuffer) return Array.from({ length: count }, () => 0);
  analyser.getByteTimeDomainData(timeBuffer);
  const step = timeBuffer.length / count;
  const out = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    const idx = Math.min(timeBuffer.length - 1, Math.floor(i * step));
    out[i] = (timeBuffer[idx] - 128) / 128;
  }
  return out;
}
