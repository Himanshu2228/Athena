import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CustomisationPanel } from './CustomisationPanel.js';
import { AddonBackdropStage } from './AddonBackdropStage.js';
import { MusicVisualizerBar } from './music/MusicVisualizerBar.js';
import {
  DEFAULT_MUSIC_BAR_CONFIG,
  normalizeMusicBarConfig,
  type MusicBarConfig,
} from './music/deviceAudio.js';
import { DEFAULT_BACKDROP_TRANSFORM, type BackdropTransform, type LandingBackdropConfig } from './effects/types.js';

interface IvySharedState {
  backdrop: LandingBackdropConfig;
  isMusicBarEnabled: boolean;
  musicBarConfig: MusicBarConfig;
  isPreviewingMusicOnScreen: boolean;
  previewMusicConfig: MusicBarConfig | null;
}

const STORAGE_KEY = 'athena.ivy.state.v1';
const CHANNEL_NAME = 'athena-ivy-customisations';

const DEFAULT_STATE: IvySharedState = {
  backdrop: { kind: 'minimal-black' },
  isMusicBarEnabled: false,
  musicBarConfig: DEFAULT_MUSIC_BAR_CONFIG,
  isPreviewingMusicOnScreen: false,
  previewMusicConfig: null,
};

function loadState(): IvySharedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<IvySharedState>;
    return {
      backdrop: parsed.backdrop && typeof parsed.backdrop === 'object' ? parsed.backdrop : DEFAULT_STATE.backdrop,
      isMusicBarEnabled: Boolean(parsed.isMusicBarEnabled),
      musicBarConfig: normalizeMusicBarConfig(parsed.musicBarConfig),
      isPreviewingMusicOnScreen: Boolean(parsed.isPreviewingMusicOnScreen),
      previewMusicConfig: parsed.previewMusicConfig ? normalizeMusicBarConfig(parsed.previewMusicConfig) : null,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function saveState(next: IvySharedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors on very large custom data URLs
  }
}

function isStageActive(state: IvySharedState): boolean {
  return state.backdrop.kind !== 'minimal-black' || state.isMusicBarEnabled || state.isPreviewingMusicOnScreen;
}

function notifyHost(state: IvySharedState): void {
  const active = isStageActive(state);
  window.parent?.postMessage({ type: 'ivy:stageActive', active, kind: state.backdrop.kind }, '*');
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

interface TransformDelta {
  scaleDelta?: number;
  deltaX?: number;
  deltaY?: number;
  reset?: boolean;
}

function patchBackdropTransform(backdrop: LandingBackdropConfig, delta: TransformDelta): LandingBackdropConfig {
  if (backdrop.kind === 'minimal-black') return backdrop;
  if (delta.reset) {
    return { ...backdrop, transform: { ...DEFAULT_BACKDROP_TRANSFORM } };
  }
  const cur = ('transform' in backdrop && backdrop.transform) || DEFAULT_BACKDROP_TRANSFORM;
  const next: BackdropTransform = {
    scale: Math.round(clamp((cur.scale ?? 100) + (delta.scaleDelta ?? 0), 30, 250)),
    offsetX: Number(clamp((cur.offsetX ?? 0) + (delta.deltaX ?? 0), -80, 80).toFixed(2)),
    offsetY: Number(clamp((cur.offsetY ?? 0) + (delta.deltaY ?? 0), -80, 80).toFixed(2)),
  };
  return { ...backdrop, transform: next };
}

function getTransformStyle(transform?: BackdropTransform): React.CSSProperties | undefined {
  if (!transform) return undefined;
  const scale = (transform.scale ?? 100) / 100;
  const x = transform.offsetX ?? 0;
  const y = transform.offsetY ?? 0;
  if (scale === 1 && x === 0 && y === 0) return undefined;
  return {
    transform: `translate(${x}%, ${y}%) scale(${scale})`,
    transformOrigin: 'center center',
  };
}

const sizeBtnStyle: React.CSSProperties = {
  background: 'rgba(255,255,255,0.08)',
  color: 'var(--text-bright, #fff)',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: 4,
  padding: '2px 8px',
  cursor: 'pointer',
  fontSize: 12,
};

const PanelApp: React.FC = () => {
  const [state, setState] = useState<IvySharedState>(() => loadState());
  const persistedRef = useRef<boolean>(state.backdrop.kind !== 'minimal-black');

  useEffect(() => {
    notifyHost(state);
  }, [state]);

  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'ivy:stageTransform' && ev.data.state) {
        setState(ev.data.state);
      }
    };
    return () => ch.close();
  }, []);

  const commit = (updater: (prev: IvySharedState) => IvySharedState, persist = true) => {
    setState((prev) => {
      const next = updater(prev);
      if (persist) {
        persistedRef.current = true;
        saveState(next);
      } else {
        persistedRef.current = false;
      }
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'ivy:state', state: next });
      ch.close();
      return next;
    });
  };

  const adjustTransform = (delta: TransformDelta) => {
    commit((prev) => ({ ...prev, backdrop: patchBackdropTransform(prev.backdrop, delta) }), persistedRef.current);
  };

  const nav = navigator as Navigator & { deviceMemory?: number };
  const systemMetrics = {
    totalMemoryBytes: (nav.deviceMemory ?? 8) * 1024 * 1024 * 1024,
    cpuCores: navigator.hardwareConcurrency || 4,
  };
  const activeScale = 'transform' in state.backdrop && state.backdrop.transform ? state.backdrop.transform.scale : 100;

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-panel)', color: 'var(--text-bright)' }}>
      {state.backdrop.kind !== 'minimal-black' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            fontSize: 11,
            flexShrink: 0,
          }}
        >
          <span style={{ opacity: 0.75, marginRight: 'auto' }}>Design Size</span>
          <button type="button" style={sizeBtnStyle} title="Decrease design size" onClick={() => adjustTransform({ scaleDelta: -10 })}>-</button>
          <span style={{ minWidth: 36, textAlign: 'center' }}>{activeScale}%</span>
          <button type="button" style={sizeBtnStyle} title="Increase design size" onClick={() => adjustTransform({ scaleDelta: 10 })}>+</button>
          <button type="button" style={sizeBtnStyle} title="Autofit & center design" onClick={() => adjustTransform({ reset: true })}>Fit</button>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <CustomisationPanel
          backdrop={state.backdrop}
          isMusicBarEnabled={state.isMusicBarEnabled}
          musicBarConfig={state.musicBarConfig}
          isPreviewingMusicOnScreen={state.isPreviewingMusicOnScreen}
          systemMetrics={systemMetrics}
          onApplyBackdrop={(backdrop, applyToLanding) => {
            commit((prev) => ({ ...prev, backdrop }), Boolean(applyToLanding));
            if (applyToLanding) {
              window.parent?.postMessage({ type: 'ivy:applied', kind: backdrop.kind }, '*');
            }
          }}
          onLoadMusicToLanding={(musicBarConfig) =>
            commit((prev) => ({ ...prev, isMusicBarEnabled: true, musicBarConfig, isPreviewingMusicOnScreen: false }))
          }
          onClearMusicFromLanding={() =>
            commit((prev) => ({ ...prev, isMusicBarEnabled: false, isPreviewingMusicOnScreen: false, previewMusicConfig: null }))
          }
          onPreviewMusicConfig={(previewMusicConfig) =>
            commit((prev) => ({ ...prev, previewMusicConfig }))
          }
          onMusicPreviewChange={(isPreviewingMusicOnScreen) =>
            commit((prev) => ({ ...prev, isPreviewingMusicOnScreen }))
          }
        />
      </div>
    </div>
  );
};

const StageApp: React.FC = () => {
  const [state, setState] = useState<IvySharedState>(() => loadState());

  useEffect(() => {
    notifyHost(state);
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'ivy:state' && ev.data.state) {
        setState(ev.data.state);
      }
    };
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'ivy:pointermove') {
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: ev.data.clientX, clientY: ev.data.clientY }));
      } else if (ev.data?.type === 'ivy:pointerleave') {
        window.dispatchEvent(new MouseEvent('mouseleave'));
      } else if (ev.data?.type === 'ivy:transform') {
        const dxPct = typeof ev.data.dxPx === 'number' ? (ev.data.dxPx / Math.max(1, window.innerWidth)) * 100 : 0;
        const dyPct = typeof ev.data.dyPx === 'number' ? (ev.data.dyPx / Math.max(1, window.innerHeight)) * 100 : 0;
        setState((prev) => {
          const nextBackdrop = patchBackdropTransform(prev.backdrop, {
            scaleDelta: ev.data.scaleDelta,
            deltaX: dxPct,
            deltaY: dyPct,
            reset: Boolean(ev.data.reset),
          });
          if (nextBackdrop === prev.backdrop) return prev;
          const next = { ...prev, backdrop: nextBackdrop };
          const stored = loadState();
          if (stored.backdrop.kind === next.backdrop.kind) {
            saveState(next);
          }
          ch.postMessage({ type: 'ivy:stageTransform', state: next });
          return next;
        });
      }
    };
    window.addEventListener('message', onMsg);
    return () => {
      ch.close();
      window.removeEventListener('message', onMsg);
    };
  }, []);

  const transform = 'transform' in state.backdrop ? state.backdrop.transform : undefined;
  const musicCfg = state.previewMusicConfig ?? state.musicBarConfig;
  const musicActive = state.isMusicBarEnabled || state.isPreviewingMusicOnScreen;

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none', background: 'transparent' }}>
      <div style={{ position: 'absolute', inset: 0, ...getTransformStyle(transform) }}>
        <AddonBackdropStage backdrop={state.backdrop} />
      </div>
      {musicActive && (
        <div
          style={
            musicCfg.placement === 'wallpaper'
              ? { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }
              : { position: 'absolute', left: 16, right: 16, bottom: 16, pointerEvents: 'none' }
          }
        >
          <MusicVisualizerBar
            active
            config={musicCfg}
            previewHeight={musicCfg.placement === 'wallpaper' ? 220 : 68}
          />
        </div>
      )}
    </div>
  );
};

const params = new URLSearchParams(window.location.search);
const mode = params.get('mode') === 'stage' ? 'stage' : 'panel';
const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(mode === 'stage' ? <StageApp /> : <PanelApp />);
}

