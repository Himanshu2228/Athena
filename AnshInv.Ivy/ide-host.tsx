import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CustomisationPanel } from './CustomisationPanel.js';
import { AddonBackdropStage } from './AddonBackdropStage.js';
import { MusicVisualizerBar } from './music/MusicVisualizerBar.js';
import {
  DEFAULT_MUSIC_BAR_CONFIG,
  normalizeMusicBarConfig,
  type MusicBarConfig,
} from './music/deviceAudio.js';
import type { BackdropTransform, LandingBackdropConfig } from './effects/types.js';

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

const PanelApp: React.FC = () => {
  const [state, setState] = useState<IvySharedState>(() => loadState());

  useEffect(() => {
    notifyHost(state);
  }, [state]);

  const commit = (updater: (prev: IvySharedState) => IvySharedState, persist = true) => {
    setState((prev) => {
      const next = updater(prev);
      if (persist) {
        saveState(next);
      }
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'ivy:state', state: next });
      ch.close();
      return next;
    });
  };

  const nav = navigator as Navigator & { deviceMemory?: number };
  const systemMetrics = {
    totalMemoryBytes: (nav.deviceMemory ?? 8) * 1024 * 1024 * 1024,
    cpuCores: navigator.hardwareConcurrency || 4,
  };

  return (
    <div style={{ height: '100vh', overflowY: 'auto', background: 'var(--bg-panel)', color: 'var(--text-bright)' }}>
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

