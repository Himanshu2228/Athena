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
  stageFit?: 'contain' | 'cover';
  isMusicBarEnabled: boolean;
  musicBarConfig: MusicBarConfig;
  isPreviewingMusicOnScreen: boolean;
  previewMusicConfig: MusicBarConfig | null;
}

const STORAGE_KEY = 'athena.ivy.state.v1';
const CHANNEL_NAME = 'athena-ivy-customisations';

const DEFAULT_STATE: IvySharedState = {
  backdrop: { kind: 'minimal-black' },
  stageFit: 'contain',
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
      stageFit: parsed.stageFit === 'cover' ? 'cover' : 'contain',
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
  const stateRef = useRef<IvySharedState>(state);
  stateRef.current = state;
  const channelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = ch;
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'ivy:stageTransform' && ev.data.state) {
        stateRef.current = ev.data.state;
        setState(ev.data.state);
      }
    };
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'ivy:panelEditing' && ev.data.editing === false) {
        // Leaving Customisations discards un-applied preview changes so original saved design stays.
        const saved = loadState();
        stateRef.current = saved;
        setState(saved);
        ch.postMessage({ type: 'ivy:endPreview' });
      }
    };
    window.addEventListener('message', onMsg);
    return () => {
      window.removeEventListener('message', onMsg);
      ch.close();
      channelRef.current = null;
    };
  }, []);

  const broadcast = (type: 'ivy:preview' | 'ivy:commit', next: IvySharedState) => {
    if (channelRef.current) {
      channelRef.current.postMessage({ type, state: next });
      return;
    }
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage({ type, state: next });
    ch.close();
  };

  const commit = (updater: (prev: IvySharedState) => IvySharedState, persist = true) => {
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
    if (persist) {
      saveState(next);
      broadcast('ivy:commit', next);
    } else {
      broadcast('ivy:preview', next);
    }
  };

  const adjustTransform = (delta: TransformDelta, stageFit?: 'contain' | 'cover') => {
    // Size/Fit edits while choosing remain a preview until the user clicks "Apply to Landing".
    commit((prev) => ({
      ...prev,
      stageFit: stageFit ?? prev.stageFit,
      backdrop: patchBackdropTransform(prev.backdrop, delta),
    }), false);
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
            gap: 5,
            padding: '6px 10px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            fontSize: 11,
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ opacity: 0.75, marginRight: 'auto' }} title="Drag empty landing background to reposition">Design</span>
          <button type="button" style={sizeBtnStyle} title="Decrease design size" onClick={() => adjustTransform({ scaleDelta: -10 })}>-</button>
          <span style={{ minWidth: 34, textAlign: 'center' }}>{activeScale}%</span>
          <button type="button" style={sizeBtnStyle} title="Increase design size" onClick={() => adjustTransform({ scaleDelta: 10 })}>+</button>
          <button type="button" style={sizeBtnStyle} title="Fit whole design inside screen" onClick={() => adjustTransform({ reset: true }, 'contain')}>Fit</button>
          <button type="button" style={sizeBtnStyle} title="Fill full screen edge-to-edge" onClick={() => adjustTransform({ reset: true }, 'cover')}>Fill</button>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
        <CustomisationPanel
          backdrop={state.backdrop}
          isMusicBarEnabled={state.isMusicBarEnabled}
          musicBarConfig={state.musicBarConfig}
          isPreviewingMusicOnScreen={state.isPreviewingMusicOnScreen}
          systemMetrics={systemMetrics}
          onApplyBackdrop={(backdrop, applyToLanding) => {
            commit((prev) => {
              const nextBackdrop = applyToLanding && prev.backdrop.kind === backdrop.kind && 'transform' in prev.backdrop && prev.backdrop.transform
                ? { ...backdrop, transform: prev.backdrop.transform }
                : backdrop;
              return { ...prev, backdrop: nextBackdrop };
            }, Boolean(applyToLanding));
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
            commit((prev) => ({ ...prev, previewMusicConfig }), false)
          }
          onMusicPreviewChange={(isPreviewingMusicOnScreen) =>
            commit((prev) => ({ ...prev, isPreviewingMusicOnScreen }), false)
          }
        />
      </div>
    </div>
  );
};

const StageApp: React.FC = () => {
  const [committed, setCommitted] = useState<IvySharedState>(() => loadState());
  const [preview, setPreview] = useState<IvySharedState | null>(null);
  const activeState = preview ?? committed;

  useEffect(() => {
    notifyHost(activeState);
  }, [activeState]);

  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'ivy:preview' && ev.data.state) {
        setPreview(ev.data.state);
      } else if (ev.data?.type === 'ivy:commit' && ev.data.state) {
        setCommitted(ev.data.state);
        setPreview(null);
      } else if (ev.data?.type === 'ivy:endPreview') {
        setPreview(null);
        setCommitted(loadState());
      } else if (ev.data?.type === 'ivy:state' && ev.data.state) {
        setPreview(ev.data.state);
      }
    };
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'ivy:pointermove') {
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: ev.data.clientX, clientY: ev.data.clientY }));
      } else if (ev.data?.type === 'ivy:pointerleave') {
        window.dispatchEvent(new MouseEvent('mouseleave'));
      } else if (ev.data?.type === 'ivy:panelEditing' && ev.data.editing === false) {
        setPreview(null);
        setCommitted(loadState());
      } else if (ev.data?.type === 'ivy:transform') {
        const dxPct = typeof ev.data.dxPx === 'number' ? (ev.data.dxPx / Math.max(1, window.innerWidth)) * 100 : 0;
        const dyPct = typeof ev.data.dyPx === 'number' ? (ev.data.dyPx / Math.max(1, window.innerHeight)) * 100 : 0;
        setPreview((prevPreview) => {
          const base = prevPreview ?? loadState();
          const nextBackdrop = patchBackdropTransform(base.backdrop, {
            scaleDelta: ev.data.scaleDelta,
            deltaX: dxPct,
            deltaY: dyPct,
            reset: Boolean(ev.data.reset),
          });
          if (nextBackdrop === base.backdrop) return prevPreview;
          const next = { ...base, backdrop: nextBackdrop };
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

  const transform = 'transform' in activeState.backdrop ? activeState.backdrop.transform : undefined;
  const musicCfg = activeState.previewMusicConfig ?? activeState.musicBarConfig;
  const musicActive = activeState.isMusicBarEnabled || activeState.isPreviewingMusicOnScreen;

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none', background: 'transparent' }}>
      <div style={{ position: 'absolute', inset: 0, ...getTransformStyle(transform) }}>
        <AddonBackdropStage backdrop={activeState.backdrop} stageFit={activeState.stageFit} />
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

