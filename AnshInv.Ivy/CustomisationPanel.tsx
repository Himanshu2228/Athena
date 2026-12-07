import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Sparkles,
  Check,
  RotateCcw,
  RotateCw,
  Eye,
  Palette,
  Cpu,
  Film,
  Search,
  Terminal,
  Wand2,
  Plus,
  Minus,
  Image as ImageIcon,
  Music,
  Trash2,
} from 'lucide-react';
import {
  CUSTOM_EFFECTS,
  DEFAULT_EFFECT_OPTIONS,
  DEFAULT_HOVER_REVEAL_OPTIONS,
  type CustomEffectOptions,
  type EffectColorMode,
  type HoverRevealOptions,
  type LandingBackdropConfig,
} from './effects/types.js';
import {
  CustomBackdropCanvas,
  createBuiltInSampleImage,
  readUploadedImageAsDataUrl,
} from './effects/CustomBackdropCanvas.js';
import {
  ALL_PREMADE_CYCLE,
  getAllPremadeCategories,
  getPieceCategory,
  getPremadeCycleKey,
  getPremadeItems,
  type TempCategoryEdits,
} from './presets/premadeCatalog.js';
import {
  clampMusicBarSize,
  DEFAULT_MUSIC_BAR_CONFIG,
  getDeviceAudioStatus,
  MUSIC_BAR_STYLES,
  startDeviceAudioCapture,
  subscribeDeviceAudioStatus,
  type DeviceAudioStatus,
  type MusicBarConfig,
} from './music/deviceAudio.js';
import { MusicVisualizerBar } from './music/MusicVisualizerBar.js';

export interface CustomisationSystemMetrics {
  totalMemoryBytes: number;
  cpuCores: number;
}

interface CustomisationPanelProps {
  backdrop: LandingBackdropConfig;
  premadeFilter?: string;
  tempCategoryEdits?: TempCategoryEdits;
  onChangePremadeFilter?: (filter: string) => void;
  onOpenCategoryMenu?: (x: number, y: number, itemKey: string, itemTitle?: string) => void;
  onDeletePremadeItem?: (itemKey: string) => void;
  onRestorePremadeItem?: (itemKey: string) => void;
  isMusicBarEnabled?: boolean;
  musicBarConfig?: MusicBarConfig;
  isPreviewingMusicOnScreen?: boolean;
  onLoadMusicToLanding?: (cfg: MusicBarConfig) => void;
  onClearMusicFromLanding?: () => void;
  onPreviewMusicConfig?: (cfg: MusicBarConfig | null) => void;
  onMusicPreviewChange?: (active: boolean) => void;
  systemMetrics?: CustomisationSystemMetrics | null;
  onApplyBackdrop: (config: LandingBackdropConfig, closeSidebar?: boolean) => void;
}

const COLOR_SWATCHES: Array<{ id: EffectColorMode; label: string; color: string }> = [
  { id: 'original', label: 'Original', color: 'linear-gradient(135deg, #38bdf8, #f472b6)' },
  { id: 'cyan', label: 'Cyan', color: '#38bdf8' },
  { id: 'emerald', label: 'Emerald', color: '#34d399' },
  { id: 'violet', label: 'Violet', color: '#a78bfa' },
  { id: 'mono', label: 'Mono', color: '#e4e4e7' },
];

export const CustomisationPanel: React.FC<CustomisationPanelProps> = ({
  backdrop,
  premadeFilter: controlledPremadeFilter,
  tempCategoryEdits,
  onChangePremadeFilter,
  onOpenCategoryMenu,
  onDeletePremadeItem,
  onRestorePremadeItem,
  isMusicBarEnabled = false,
  musicBarConfig = DEFAULT_MUSIC_BAR_CONFIG,
  isPreviewingMusicOnScreen = false,
  onLoadMusicToLanding,
  onClearMusicFromLanding,
  onPreviewMusicConfig,
  onMusicPreviewChange,
  systemMetrics = null,
  onApplyBackdrop,
}) => {
  const ramGb = systemMetrics ? Math.round(systemMetrics.totalMemoryBytes / (1024 * 1024 * 1024)) : null;
  const cpuCores = systemMetrics?.cpuCores ?? null;
  const [section, setSection] = useState<'custom' | 'premade' | 'music'>('custom');
  const [localPremadeFilter, setLocalPremadeFilter] = useState<string>('all');
  const premadeFilter = controlledPremadeFilter ?? localPremadeFilter;
  const setPremadeFilter = (next: string) => {
    setLocalPremadeFilter(next);
    onChangePremadeFilter?.(next);
  };
  const [premadeSearch, setPremadeSearch] = useState('');
  const [draftMusicConfig, setDraftMusicConfig] = useState<MusicBarConfig>(musicBarConfig);
  const [audioStatus, setAudioStatus] = useState<DeviceAudioStatus>(getDeviceAudioStatus);
  const [draftImage, setDraftImage] = useState<string>(() =>
    backdrop.kind === 'custom' || backdrop.kind === 'wallpaper' ? backdrop.imageDataUrl : ''
  );
  const [draftImageName, setDraftImageName] = useState<string>(() =>
    backdrop.kind === 'custom' || backdrop.kind === 'wallpaper' ? backdrop.imageName : ''
  );
  const [isRawWallpaper, setIsRawWallpaper] = useState<boolean>(() => backdrop.kind === 'wallpaper');
  const [draftOptions, setDraftOptions] = useState<CustomEffectOptions>(() =>
    backdrop.kind === 'custom' ? backdrop.options : DEFAULT_EFFECT_OPTIONS
  );
  const [draftHover, setDraftHover] = useState<HoverRevealOptions>(() =>
    backdrop.kind === 'hover-reveal' ? backdrop.options : DEFAULT_HOVER_REVEAL_OPTIONS
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const hoverBottomInputRef = useRef<HTMLInputElement | null>(null);
  const hoverTopInputRef = useRef<HTMLInputElement | null>(null);
  const premadeListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeDeviceAudioStatus(setAudioStatus), []);

  useEffect(() => {
    onMusicPreviewChange?.(section === 'music');
    if (section !== 'music') onPreviewMusicConfig?.(null);
    return () => {
      onMusicPreviewChange?.(false);
      onPreviewMusicConfig?.(null);
    };
  }, [section, onMusicPreviewChange, onPreviewMusicConfig]);

  const updateDraftMusicConfig = (updater: (prev: MusicBarConfig) => MusicBarConfig) => {
    const next = updater(draftMusicConfig);
    setDraftMusicConfig(next);
    onPreviewMusicConfig?.(next);
  };

  useEffect(() => {
    const container = premadeListRef.current;
    if (!container) return;
    const activeEl = container.querySelector('[data-active-premade="true"]');
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [backdrop]);

  const buildCustomOrWallpaper = (
    dataUrl: string,
    name: string,
    opts: CustomEffectOptions,
    raw: boolean
  ): LandingBackdropConfig =>
    raw
      ? {
          kind: 'wallpaper',
          imageDataUrl: dataUrl,
          imageName: name || 'Custom Background',
          fitMode: opts.fitMode ?? 'cover',
          rotation: opts.rotation ?? 0,
          transform: backdrop.kind === 'wallpaper' || backdrop.kind === 'custom' ? backdrop.transform : undefined,
        }
      : {
          kind: 'custom',
          imageDataUrl: dataUrl,
          imageName: name || 'Custom Image',
          options: opts,
          transform: backdrop.kind === 'custom' || backdrop.kind === 'wallpaper' ? backdrop.transform : undefined,
        };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await readUploadedImageAsDataUrl(file);
      setDraftImage(dataUrl);
      setDraftImageName(file.name);
      onApplyBackdrop(buildCustomOrWallpaper(dataUrl, file.name, draftOptions, isRawWallpaper));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load image');
    }
  };

  const handleWallpaperUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await readUploadedImageAsDataUrl(file);
      setDraftImage(dataUrl);
      setDraftImageName(file.name);
      setIsRawWallpaper(true);
      onApplyBackdrop({
        kind: 'wallpaper',
        imageDataUrl: dataUrl,
        imageName: file.name,
        fitMode: 'cover',
        rotation: 0,
        transform: backdrop.kind === 'wallpaper' ? backdrop.transform : undefined,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load background');
    }
  };

  const updateOption = <K extends keyof CustomEffectOptions>(
    key: K,
    value: CustomEffectOptions[K],
    forceEffect = false
  ) => {
    const next = { ...draftOptions, [key]: value };
    const nextRaw = forceEffect ? false : isRawWallpaper;
    if (forceEffect) setIsRawWallpaper(false);
    setDraftOptions(next);
    if (draftImage && (backdrop.kind === 'custom' || backdrop.kind === 'wallpaper' || forceEffect)) {
      onApplyBackdrop(buildCustomOrWallpaper(draftImage, draftImageName, next, nextRaw));
    }
  };

  const handleUseSample = () => {
    setUploadError(null);
    const sampleUrl = createBuiltInSampleImage();
    setDraftImage(sampleUrl);
    setDraftImageName('Athena Sample');
    onApplyBackdrop(buildCustomOrWallpaper(sampleUrl, 'Athena Sample', draftOptions, isRawWallpaper));
  };

  const handleApplyCustom = () => {
    if (!draftImage) return;
    onApplyBackdrop(buildCustomOrWallpaper(draftImage, draftImageName, draftOptions, isRawWallpaper), true);
  };

  const cycleRotation = () => {
    const current = draftOptions.rotation ?? 0;
    const next = ((current + 90) % 360) as 0 | 90 | 180 | 270;
    updateOption('rotation', next);
  };

  const currentTransform = backdrop.kind === 'minimal-black' ? undefined : backdrop.transform;

  const updateHover = (patch: Partial<HoverRevealOptions>) => {
    const next = { ...draftHover, ...patch };
    setDraftHover(next);
    onApplyBackdrop({
      kind: 'hover-reveal',
      options: next,
      transform: backdrop.kind === 'hover-reveal' ? currentTransform : undefined,
    });
  };

  const handleHoverFileChange = async (slot: 'bottom' | 'top', file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await readUploadedImageAsDataUrl(file);
      if (slot === 'bottom') {
        updateHover({ bottomImageDataUrl: dataUrl, bottomImageName: file.name });
      } else {
        updateHover({ topImageDataUrl: dataUrl, topImageName: file.name });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load image');
    }
  };

  const allCategories = useMemo(
    () => getAllPremadeCategories(tempCategoryEdits),
    [tempCategoryEdits]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const cat of allCategories) {
      counts[cat.id] = 0;
    }
    for (const item of ALL_PREMADE_CYCLE) {
      const cat = getPieceCategory(item.key, tempCategoryEdits);
      counts[cat] = (counts[cat] ?? 0) + 1;
      if (cat !== 'pd') counts.all += 1;
    }
    return counts;
  }, [allCategories, tempCategoryEdits]);

  const filteredLibraryPieces = useMemo(
    () => getPremadeItems(premadeFilter, premadeSearch, tempCategoryEdits),
    [premadeFilter, premadeSearch, tempCategoryEdits]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '2px' }}>
      {/* Top Section Switcher: Make your own UI | Use Pre-made UI, plus Music below */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          background: 'var(--bg-app)',
          padding: '3px',
          borderRadius: '6px',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '4px',
          }}
        >
          <button
            type="button"
            onClick={() => setSection('custom')}
            style={{
              padding: '5px 4px',
              fontSize: '11px',
              fontWeight: 500,
              background: section === 'custom' ? 'var(--accent-primary)' : 'transparent',
              color: section === 'custom' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            Make your own UI
          </button>
          <button
            type="button"
            onClick={() => setSection('premade')}
            style={{
              padding: '5px 4px',
              fontSize: '11px',
              fontWeight: 500,
              background: section === 'premade' ? 'var(--accent-primary)' : 'transparent',
              color: section === 'premade' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            Use Pre-made UI
          </button>
        </div>
        <button
          type="button"
          onClick={() => setSection('music')}
          style={{
            width: '100%',
            padding: '5px 6px',
            fontSize: '11px',
            fontWeight: 500,
            background: section === 'music' ? 'var(--accent-primary)' : 'transparent',
            color: section === 'music' ? '#ffffff' : 'var(--text-secondary)',
          }}
        >
          <Music size={12} />
          <span>Music</span>
        </button>
      </div>

      {section === 'music' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div
                style={{
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: '6px',
                  padding: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-bright)' }}>
                    <Music size={12} color="var(--accent-cyan)" />
                    Device Sound Music Bar
                  </span>
                  <span
                    style={{
                      padding: '2px 7px',
                      fontSize: '9.5px',
                      fontWeight: 600,
                      borderRadius: '999px',
                      background: isPreviewingMusicOnScreen
                        ? 'rgba(56, 189, 248, 0.16)'
                        : isMusicBarEnabled
                          ? 'rgba(46, 160, 67, 0.16)'
                          : 'var(--bg-app)',
                      border: `1px solid ${
                        isPreviewingMusicOnScreen
                          ? 'var(--accent-cyan)'
                          : isMusicBarEnabled
                            ? 'var(--success)'
                            : 'var(--border-subtle)'
                      }`,
                      color: isPreviewingMusicOnScreen
                        ? 'var(--accent-cyan)'
                        : isMusicBarEnabled
                          ? 'var(--success)'
                          : 'var(--text-muted)',
                    }}
                  >
                    {isPreviewingMusicOnScreen
                      ? 'Previewing'
                      : isMusicBarEnabled
                        ? musicBarConfig.placement === 'wallpaper'
                          ? 'Loaded: Wallpaper'
                          : 'Loaded: Bar'
                        : 'Landing: None'}
                  </span>
                </div>

                <div
                  style={{
                    background: '#000000',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '5px',
                    padding: '6px 8px',
                  }}
                >
                  <MusicVisualizerBar active config={draftMusicConfig} preview previewHeight={46} />
                </div>

                {/* 1. Sound Bar Design Picker (Plain default + CSS/JS + Python/ASCII patterns) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
                    Bar Design ({MUSIC_BAR_STYLES.length})
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', maxHeight: '132px', overflowY: 'auto', paddingRight: '2px' }}>
                    {MUSIC_BAR_STYLES.map((styleOpt) => {
                      const active = draftMusicConfig.style === styleOpt.id;
                      return (
                        <button
                          key={styleOpt.id}
                          type="button"
                          onClick={() => updateDraftMusicConfig((prev) => ({ ...prev, style: styleOpt.id }))}
                          style={{
                            padding: '4px 6px',
                            fontSize: '10px',
                            fontWeight: active ? 600 : 400,
                            background: active ? 'var(--bg-active-item)' : 'var(--bg-app)',
                            border: `1px solid ${active ? 'var(--accent-cyan)' : 'var(--border-subtle)'}`,
                            color: active ? 'var(--text-bright)' : 'var(--text-secondary)',
                          }}
                        >
                          {styleOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Black & White default + up to 3 custom colors */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
                      Color ({draftMusicConfig.colors.length === 0 ? 'B&W' : `${draftMusicConfig.colors.length}/3 Colors`})
                    </span>
                    {draftMusicConfig.colors.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateDraftMusicConfig((prev) => ({ ...prev, colors: [] }))}
                        style={{ fontSize: '9.5px', color: 'var(--text-muted)', padding: '1px 5px' }}
                      >
                        Reset B&W
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '5px' }}>
                    <button
                      type="button"
                      onClick={() => updateDraftMusicConfig((prev) => ({ ...prev, colors: [] }))}
                      style={{
                        padding: '3px 7px',
                        fontSize: '10px',
                        fontWeight: draftMusicConfig.colors.length === 0 ? 600 : 400,
                        background: draftMusicConfig.colors.length === 0 ? '#ffffff' : 'var(--bg-app)',
                        color: draftMusicConfig.colors.length === 0 ? '#000000' : 'var(--text-secondary)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      B&W
                    </button>

                    {draftMusicConfig.colors.map((hex, idx) => (
                      <div
                        key={`color-slot-${idx}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          padding: '1px 4px',
                          borderRadius: '4px',
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <input
                          type="color"
                          aria-label={`Music bar color ${idx + 1}`}
                          value={hex}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            updateDraftMusicConfig((prev) => {
                              const nextColors = [...prev.colors];
                              nextColors[idx] = nextVal;
                              return { ...prev, colors: nextColors };
                            });
                          }}
                          style={{ width: '18px', height: '18px', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                        />
                        <button
                          type="button"
                          aria-label={`Remove color ${idx + 1}`}
                          onClick={() =>
                            updateDraftMusicConfig((prev) => ({
                              ...prev,
                              colors: prev.colors.filter((_, cIdx) => cIdx !== idx),
                            }))
                          }
                          style={{ fontSize: '10px', color: 'var(--text-muted)', padding: '0 2px' }}
                        >
                          ×
                        </button>
                      </div>
                    ))}

                    {draftMusicConfig.colors.length < 3 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDraftMusicConfig((prev) => {
                            const presets = ['#38bdf8', '#a78bfa', '#f472b6'];
                            const next = presets[prev.colors.length] ?? '#38bdf8';
                            return { ...prev, colors: [...prev.colors, next] };
                          })
                        }
                        style={{
                          padding: '3px 7px',
                          fontSize: '10px',
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-subtle)',
                          color: 'var(--accent-cyan)',
                        }}
                      >
                        <Plus size={10} />
                        <span>Add Color</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 3. Placement (Add-on Bottom Bar vs Full-Screen Wallpaper) & Resize */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                    {([
                      { id: 'bar', label: 'Bottom Bar' },
                      { id: 'wallpaper', label: 'As Wallpaper' },
                    ] as const).map((modeOpt) => {
                      const active = draftMusicConfig.placement === modeOpt.id;
                      return (
                        <button
                          key={modeOpt.id}
                          type="button"
                          onClick={() => updateDraftMusicConfig((prev) => ({ ...prev, placement: modeOpt.id }))}
                          style={{
                            padding: '4px 6px',
                            fontSize: '10.5px',
                            fontWeight: active ? 600 : 400,
                            background: active ? 'var(--accent-primary)' : 'var(--bg-app)',
                            border: `1px solid ${active ? 'var(--accent-cyan)' : 'var(--border-subtle)'}`,
                            color: active ? '#ffffff' : 'var(--text-secondary)',
                          }}
                        >
                          {modeOpt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>Size</span>
                    <button
                      type="button"
                      aria-label="Reduce music bar size"
                      onClick={() =>
                        updateDraftMusicConfig((prev) => ({
                          ...prev,
                          sizePct: clampMusicBarSize(prev.sizePct - 10),
                        }))
                      }
                      style={{ padding: '2px 4px', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)' }}
                    >
                      <Minus size={10} />
                    </button>
                    <input
                      type="range"
                      min={40}
                      max={200}
                      step={5}
                      value={draftMusicConfig.sizePct}
                      onChange={(e) =>
                        updateDraftMusicConfig((prev) => ({
                          ...prev,
                          sizePct: clampMusicBarSize(Number(e.target.value)),
                        }))
                      }
                      style={{ flex: 1, padding: 0, border: 'none', background: 'transparent' }}
                    />
                    <button
                      type="button"
                      aria-label="Enlarge music bar size"
                      onClick={() =>
                        updateDraftMusicConfig((prev) => ({
                          ...prev,
                          sizePct: clampMusicBarSize(prev.sizePct + 10),
                        }))
                      }
                      style={{ padding: '2px 4px', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)' }}
                    >
                      <Plus size={10} />
                    </button>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)', minWidth: '30px', textAlign: 'right' }}>
                      {draftMusicConfig.sizePct}%
                    </span>
                  </div>
                </div>

                {/* Manual Load to Landing Page or Choose None */}
                <div style={{ display: 'flex', gap: '5px', marginTop: '2px' }}>
                  <button
                    type="button"
                    onClick={() => onLoadMusicToLanding?.(draftMusicConfig)}
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                      background: 'var(--accent-primary)',
                      color: '#ffffff',
                    }}
                  >
                    <Sparkles size={12} />
                    <span>Load to Landing Page</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onClearMusicFromLanding?.()}
                    disabled={!isMusicBarEnabled && !isPreviewingMusicOnScreen}
                    title="Keep none on landing page"
                    style={{
                      padding: '6px 9px',
                      fontSize: '10.5px',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-strong)',
                      color: isMusicBarEnabled || isPreviewingMusicOnScreen ? 'var(--text-primary)' : 'var(--text-muted)',
                      opacity: isMusicBarEnabled || isPreviewingMusicOnScreen ? 1 : 0.6,
                    }}
                  >
                    None
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', color: 'var(--text-muted)' }}>
                  <span>
                    {audioStatus.state === 'listening'
                      ? 'Synced to system device audio (Spotify, browser, apps)'
                      : audioStatus.state === 'starting'
                        ? 'Connecting to device audio loopback...'
                        : audioStatus.state === 'error'
                          ? audioStatus.error || 'Unable to sync device audio'
                          : 'Preview reacts to device sound before loading'}
                  </span>
                  {audioStatus.state === 'error' && (
                    <button
                      type="button"
                      onClick={() => void startDeviceAudioCapture()}
                      style={{ fontSize: '10px', color: 'var(--accent-cyan)', padding: '1px 6px' }}
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            </div>
      ) : section === 'custom' ? (
        <>
          {/* Upload Image Box */}
          <div
            style={{
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-strong)',
              borderRadius: '6px',
              padding: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
            />

            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{
                  flex: 1,
                  padding: '7px 8px',
                  fontSize: '12px',
                  fontWeight: 500,
                  background: 'var(--accent-primary)',
                  color: '#ffffff',
                }}
              >
                <Upload size={13} />
                <span>{draftImage ? 'Change Image' : 'Upload Image'}</span>
              </button>

              <button
                type="button"
                onClick={handleUseSample}
                title="Load built-in sample image to test effects"
                style={{
                  padding: '7px 8px',
                  fontSize: '11px',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                Sample
              </button>
            </div>

            {draftImageName && (
              <span style={{ fontSize: '11px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Image: {draftImageName}
              </span>
            )}
            {uploadError && (
              <span style={{ fontSize: '11px', color: 'var(--danger)' }}>{uploadError}</span>
            )}

            {/* Live Effect Preview */}
            <div
              style={{
                position: 'relative',
                width: '100%',
                aspectRatio: '16 / 9',
                borderRadius: '5px',
                overflow: 'hidden',
                border: '1px solid var(--border-subtle)',
                background: '#000000',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {draftImage ? (
                isRawWallpaper ? (
                  <img
                    src={draftImage}
                    alt={draftImageName || 'Plain background preview'}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: draftOptions.fitMode ?? 'contain',
                      transform: draftOptions.rotation ? `rotate(${draftOptions.rotation}deg)` : undefined,
                    }}
                  />
                ) : (
                  <CustomBackdropCanvas
                    imageDataUrl={draftImage}
                    options={draftOptions}
                    maxSampleWidth={280}
                  />
                )
              ) : (
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '12px', textAlign: 'center' }}>
                  Upload an image (or click Sample) to preview effects
                </span>
              )}
            </div>
          </div>

          {/* 15 Grainrad-style Effects List */}
          <div
            style={{
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '8px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-bright)' }}>
                Effects ({CUSTOM_EFFECTS.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextRaw = !isRawWallpaper;
                  setIsRawWallpaper(nextRaw);
                  if (draftImage) {
                    onApplyBackdrop(buildCustomOrWallpaper(draftImage, draftImageName, draftOptions, nextRaw));
                  }
                }}
                title="Use uploaded image cleanly as a wallpaper without filters"
                style={{
                  fontSize: '10px',
                  padding: '2px 7px',
                  background: isRawWallpaper ? 'var(--accent-primary)' : 'var(--bg-app)',
                  border: `1px solid ${isRawWallpaper ? 'var(--accent-cyan)' : 'var(--border-subtle)'}`,
                  color: isRawWallpaper ? '#ffffff' : 'var(--text-secondary)',
                }}
              >
                No Filter (Raw)
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
              {CUSTOM_EFFECTS.map((ef) => {
                const isSelected = !isRawWallpaper && draftOptions.effect === ef.id;
                return (
                  <button
                    key={ef.id}
                    type="button"
                    title={ef.description}
                    onClick={() => updateOption('effect', ef.id, true)}
                    style={{
                      justifyContent: 'flex-start',
                      padding: '4px 5px',
                      gap: '4px',
                      fontSize: '10.5px',
                      background: isSelected ? 'var(--bg-active-item)' : 'var(--bg-app)',
                      border: `1px solid ${isSelected ? 'var(--accent-cyan)' : 'var(--border-subtle)'}`,
                      color: isSelected ? 'var(--text-bright)' : 'var(--text-secondary)',
                      overflow: 'hidden',
                    }}
                  >
                    <span
                      style={{
                        width: '5px',
                        height: '5px',
                        borderRadius: '999px',
                        flexShrink: 0,
                        background: isSelected ? 'var(--accent-cyan)' : 'var(--text-muted)',
                      }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {ef.label}
                    </span>
                    {ef.animated && (
                      <span
                        title="Live animated effect"
                        style={{
                          marginLeft: 'auto',
                          fontSize: '8.5px',
                          color: 'var(--success)',
                          fontWeight: 700,
                          flexShrink: 0,
                        }}
                      >
                        LIVE
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Effect Tuning Controls */}
          <div
            style={{
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '2px' }}>
                <span>Image Size</span>
                <span style={{ color: 'var(--text-muted)' }}>{draftOptions.imageZoom ?? 100}%</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <button
                  type="button"
                  title="Decrease image size"
                  aria-label="Decrease image size"
                  onClick={() => updateOption('imageZoom', Math.max(40, (draftOptions.imageZoom ?? 100) - 5))}
                  style={{ padding: '2px 5px', background: 'var(--bg-app)', border: '1px solid var(--border-strong)' }}
                >
                  <Minus size={11} />
                </button>
                <input
                  type="range"
                  min={40}
                  max={200}
                  step={5}
                  value={draftOptions.imageZoom ?? 100}
                  onChange={(e) => updateOption('imageZoom', Number(e.target.value))}
                  style={{ flex: 1, padding: 0, border: 'none', background: 'transparent' }}
                />
                <button
                  type="button"
                  title="Increase image size"
                  aria-label="Increase image size"
                  onClick={() => updateOption('imageZoom', Math.min(200, (draftOptions.imageZoom ?? 100) + 5))}
                  style={{ padding: '2px 5px', background: 'var(--bg-app)', border: '1px solid var(--border-strong)' }}
                >
                  <Plus size={11} />
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={cycleRotation}
                title="Rotate image 90 degrees clockwise"
                style={{
                  flex: 1,
                  padding: '5px 8px',
                  fontSize: '11px',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-strong)',
                }}
              >
                <RotateCw size={12} />
                <span>Rotate ({draftOptions.rotation ?? 0}°)</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  updateOption('fitMode', (draftOptions.fitMode ?? 'contain') === 'contain' ? 'cover' : 'contain')
                }
                title="Switch between Fit (full image) and Fill (crop to screen)"
                style={{
                  padding: '5px 10px',
                  fontSize: '11px',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-strong)',
                }}
              >
                {(draftOptions.fitMode ?? 'contain') === 'contain' ? 'Fit' : 'Fill'}
              </button>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '2px' }}>
                <span>Scale / Detail</span>
                <span style={{ color: 'var(--text-muted)' }}>{draftOptions.scale}</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={draftOptions.scale}
                onChange={(e) => updateOption('scale', Number(e.target.value))}
                style={{ width: '100%', padding: 0, border: 'none', background: 'transparent' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '2px' }}>
                <span>Intensity / Threshold</span>
                <span style={{ color: 'var(--text-muted)' }}>{draftOptions.intensity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={draftOptions.intensity}
                onChange={(e) => updateOption('intensity', Number(e.target.value))}
                style={{ width: '100%', padding: 0, border: 'none', background: 'transparent' }}
              />
            </div>

            <div>
              <span style={{ display: 'block', fontSize: '11px', marginBottom: '4px' }}>Color Tone</span>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                {COLOR_SWATCHES.map((sw) => {
                  const active = draftOptions.colorMode === sw.id;
                  return (
                    <button
                      key={sw.id}
                      type="button"
                      title={sw.label}
                      aria-label={`Color mode ${sw.label}`}
                      onClick={() => updateOption('colorMode', sw.id)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '999px',
                        padding: 0,
                        background: sw.color,
                        border: active ? '2px solid #ffffff' : '1px solid var(--border-strong)',
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Apply / Reset Actions */}
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              disabled={!draftImage}
              onClick={handleApplyCustom}
              style={{
                flex: 1,
                padding: '7px 8px',
                fontSize: '12px',
                fontWeight: 500,
                background: draftImage ? 'var(--accent-primary)' : 'var(--bg-surface-elevated)',
                color: draftImage ? '#ffffff' : 'var(--text-muted)',
                opacity: draftImage ? 1 : 0.65,
              }}
            >
              <Sparkles size={13} />
              <span>Apply to Landing</span>
            </button>

            <button
              type="button"
              title="Reset to Eyes placeholder"
              onClick={() => onApplyBackdrop({ kind: 'eyes' })}
              style={{
                padding: '7px 10px',
                fontSize: '11px',
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </>
      ) : (
        /* Use Pre-made UI Section */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div
            style={{
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '7px 9px',
              fontSize: '11px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--text-secondary)' }}>
              <Cpu size={12} color="var(--accent-cyan)" />
              {ramGb !== null && cpuCores !== null
                ? `${ramGb} GB RAM · ${cpuCores} Cores`
                : 'Device check ready'}
            </span>
            <span
              style={{
                fontSize: '10px',
                color:
                  ramGb === null || (ramGb >= 4 && (cpuCores ?? 2) >= 2)
                    ? 'var(--success)'
                    : 'var(--warning)',
                fontWeight: 600,
              }}
            >
              {ramGb === null || (ramGb >= 4 && (cpuCores ?? 2) >= 2) ? 'Capable' : 'Use Light'}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              background: 'var(--bg-app)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '4px 7px',
            }}
          >
            <Search size={12} color="var(--text-muted)" />
            <input
              type="text"
              value={premadeSearch}
              onChange={(e) => setPremadeSearch(e.target.value)}
              placeholder={`Search ${ALL_PREMADE_CYCLE.length} designs...`}
              style={{
                flex: 1,
                border: 'none',
                background: 'transparent',
                padding: 0,
                fontSize: '11px',
                color: 'var(--text-primary)',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
            {[
              { id: 'all', label: 'All' },
              ...allCategories.map((c) => ({
                id: c.id,
                label: c.label,
              })),
            ].map((tab) => {
              const active = premadeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  title={tab.id === 'pd' ? 'Deleted wallpapers — restore anytime' : tab.label}
                  onClick={() => setPremadeFilter(tab.id)}
                  style={{
                    padding: '4px 6px',
                    fontSize: '10px',
                    fontWeight: active ? 600 : 400,
                    background: active ? 'var(--bg-active-item)' : 'var(--bg-app)',
                    border: `1px solid ${active ? 'var(--accent-cyan)' : 'var(--border-subtle)'}`,
                    color: active ? 'var(--text-bright)' : 'var(--text-secondary)',
                  }}
                >
                  {tab.label} ({categoryCounts[tab.id] ?? 0})
                </button>
              );
            })}
          </div>

          <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between' }}>
            <span>Right-click any poster to move category</span>
            {tempCategoryEdits && Object.keys(tempCategoryEdits.overrides).length > 0 && (
              <span style={{ color: 'var(--accent-cyan)', fontWeight: 600 }}>
                {Object.keys(tempCategoryEdits.overrides).length} moved
              </span>
            )}
          </div>

          <div ref={premadeListRef} style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '300px', overflowY: 'auto', overflowX: 'hidden', paddingRight: '4px', width: '100%' }}>
            <input
              ref={wallpaperInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => void handleWallpaperUpload(e.target.files?.[0])}
            />

            {premadeFilter === 'all' && !premadeSearch.trim() && (
              <div
                style={{
                  width: '100%',
                  padding: '8px 9px',
                  borderRadius: '5px',
                  background: backdrop.kind === 'wallpaper' ? 'var(--bg-active-item)' : 'var(--bg-surface-elevated)',
                  border: `1px solid ${backdrop.kind === 'wallpaper' ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '11.5px', color: 'var(--text-bright)' }}>
                    <ImageIcon size={12} color="var(--accent-cyan)" />
                    Own Background Photo
                  </span>
                  {backdrop.kind === 'wallpaper' && <Check size={12} color="var(--accent-cyan)" />}
                </div>
                <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
                  {backdrop.kind === 'wallpaper' ? `Active: ${backdrop.imageName}` : 'Upload any photo cleanly with no effect filter.'}
                </span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={() => wallpaperInputRef.current?.click()}
                    style={{ flex: 1, fontSize: '10.5px', padding: '4px 6px', background: 'var(--accent-primary)', color: '#ffffff' }}
                  >
                    <Upload size={11} />
                    <span>{backdrop.kind === 'wallpaper' ? 'Change Photo' : 'Upload Background'}</span>
                  </button>
                  {backdrop.kind === 'wallpaper' && (
                    <button
                      type="button"
                      onClick={() =>
                        onApplyBackdrop({
                          ...backdrop,
                          rotation: (((backdrop.rotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
                        })
                      }
                      title="Rotate background 90 degrees"
                      style={{ fontSize: '10.5px', padding: '4px 7px', background: 'var(--bg-app)', border: '1px solid var(--border-strong)' }}
                    >
                      <RotateCw size={11} />
                      <span>{backdrop.rotation ?? 0}°</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {premadeFilter === 'all' && !premadeSearch.trim() && (
              <button
                type="button"
                onClick={() => onApplyBackdrop({ kind: 'minimal-black' })}
                style={{
                  width: '100%',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  padding: '8px 9px',
                  background: backdrop.kind === 'minimal-black' ? 'var(--bg-active-item)' : 'var(--bg-surface-elevated)',
                  border: `1px solid ${backdrop.kind === 'minimal-black' ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                  gap: '3px',
                }}
              >
                <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '11.5px', color: 'var(--text-bright)' }}>
                    <Palette size={12} color="var(--text-secondary)" />
                    Minimal Pure Black
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>LIGHT</span>
                    {backdrop.kind === 'minimal-black' && <Check size={12} color="var(--accent-cyan)" />}
                  </div>
                </div>
                <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)', textAlign: 'left' }}>
                  Lightweight distraction-free obsidian black landing screen.
                </span>
              </button>
            )}

            {filteredLibraryPieces.map((item) => {
              const activeKey = getPremadeCycleKey(backdrop);
              const isSelected = activeKey === item.key;
              const itemCatId = getPieceCategory(item.key, tempCategoryEdits);
              const itemCatLabel = allCategories.find((c) => c.id === itemCatId)?.label ?? itemCatId;
              const isDeletedItem = itemCatId === 'pd';
              const applyItem = () => {
                if (item.key === 'hover-reveal') {
                  onApplyBackdrop({
                    kind: 'hover-reveal',
                    options: draftHover,
                    transform: isSelected ? currentTransform : undefined,
                  });
                  return;
                }
                const nextCfg = item.createConfig();
                if (nextCfg.kind !== 'minimal-black' && isSelected && currentTransform) {
                  onApplyBackdrop({ ...nextCfg, transform: currentTransform });
                } else {
                  onApplyBackdrop(nextCfg);
                }
              };
              const itemIcon =
                item.key === 'knight-maiden' ? (
                  <Film size={12} color="var(--accent-cyan)" />
                ) : item.key === 'hover-reveal' ? (
                  <Wand2 size={12} color="#facc15" />
                ) : item.key === 'eyes' ? (
                  <Eye size={12} color="var(--accent-cyan)" />
                ) : (
                  <Terminal size={11} color={item.source === 'ascii-rest' ? '#38bdf8' : '#a78bfa'} />
                );
              return (
                <div
                  key={item.key}
                  role="button"
                  tabIndex={0}
                  data-active-premade={isSelected ? 'true' : undefined}
                  onClick={applyItem}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      applyItem();
                    }
                  }}
                  onContextMenu={(e) => {
                    if (!onOpenCategoryMenu) return;
                    e.preventDefault();
                    onOpenCategoryMenu(e.clientX, e.clientY, item.key, item.title);
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '7px 9px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    background: isSelected ? 'var(--bg-active-item)' : 'var(--bg-surface-elevated)',
                    border: `1px solid ${isSelected ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                    gap: '2px',
                  }}
                >
                  <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 600, fontSize: '11.5px', color: 'var(--text-bright)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {itemIcon}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</span>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                      {premadeFilter === 'all' && (
                        <span
                          style={{
                            fontSize: '8.5px',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            background: 'rgba(56, 189, 248, 0.14)',
                            border: '1px solid rgba(56, 189, 248, 0.28)',
                            color: 'var(--accent-cyan)',
                            fontWeight: 600,
                          }}
                        >
                          {itemCatLabel}
                        </span>
                      )}
                      <span style={{ fontSize: '9px', color: item.key === 'hover-reveal' ? 'var(--warning)' : 'var(--success)', fontWeight: 700 }}>
                        {item.key === 'hover-reveal' ? 'INTERACTIVE' : 'LIVE'}
                      </span>
                      {isSelected && <Check size={12} color="var(--accent-cyan)" />}
                      {isDeletedItem && onRestorePremadeItem ? (
                        <button
                          type="button"
                          aria-label={`Restore ${item.title}`}
                          title="Restore wallpaper"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestorePremadeItem(item.key);
                          }}
                          style={{
                            padding: '2px 5px',
                            fontSize: '9.5px',
                            color: 'var(--accent-cyan)',
                            background: 'rgba(56, 189, 248, 0.12)',
                            border: '1px solid rgba(56, 189, 248, 0.3)',
                            borderRadius: '4px',
                          }}
                        >
                          <RotateCcw size={10} />
                          <span>Restore</span>
                        </button>
                      ) : onDeletePremadeItem ? (
                        <button
                          type="button"
                          aria-label={`Delete ${item.title}`}
                          title="Move to Delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeletePremadeItem(item.key);
                          }}
                          style={{
                            width: '20px',
                            height: '20px',
                            padding: 0,
                            borderRadius: '4px',
                            color: 'var(--text-muted)',
                            background: 'transparent',
                          }}
                        >
                          <Trash2 size={11} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', textAlign: 'left' }}>
                    {item.subtitle}
                  </span>
                </div>
              );
            })}

            <span style={{ fontSize: '10px', color: 'var(--text-muted)', textAlign: 'center', padding: '4px 0' }}>
              Showing all {filteredLibraryPieces.length} designs
            </span>
          </div>

          {backdrop.kind === 'hover-reveal' && (
            <div
              style={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: '6px',
                padding: '8px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-bright)' }}>
                  2 Images & Text
                </span>
                <button
                  type="button"
                  onClick={() => updateHover(DEFAULT_HOVER_REVEAL_OPTIONS)}
                  style={{ fontSize: '10px', padding: '2px 6px', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)' }}
                >
                  Example
                </button>
              </div>

              <input
                ref={hoverBottomInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => void handleHoverFileChange('bottom', e.target.files?.[0])}
              />
              <input
                ref={hoverTopInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => void handleHoverFileChange('top', e.target.files?.[0])}
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                <button
                  type="button"
                  onClick={() => hoverBottomInputRef.current?.click()}
                  style={{ fontSize: '10.5px', padding: '5px 6px', background: 'var(--bg-app)', border: '1px solid var(--border-strong)' }}
                >
                  <Upload size={11} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {draftHover.bottomImageName || 'Base Photo'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => hoverTopInputRef.current?.click()}
                  style={{ fontSize: '10.5px', padding: '5px 6px', background: 'var(--bg-app)', border: '1px solid var(--border-strong)' }}
                >
                  <Upload size={11} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {draftHover.topImageName || 'Reveal Photo'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateHover({
                      bottomRotation: (((draftHover.bottomRotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
                    })
                  }
                  style={{ fontSize: '10px', padding: '4px 6px', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)' }}
                >
                  <RotateCw size={10} />
                  <span>Rotate Base ({draftHover.bottomRotation ?? 0}°)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateHover({
                      topRotation: (((draftHover.topRotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
                    })
                  }
                  style={{ fontSize: '10px', padding: '4px 6px', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)' }}
                >
                  <RotateCw size={10} />
                  <span>Rotate Reveal ({draftHover.topRotation ?? 0}°)</span>
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10.5px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={draftHover.showText}
                    onChange={(e) => updateHover({ showText: e.target.checked })}
                  />
                  <span>Show Text</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    updateHover({
                      bottomImageDataUrl: draftHover.topImageDataUrl,
                      bottomImageName: draftHover.topImageName,
                      bottomRotation: draftHover.topRotation,
                      topImageDataUrl: draftHover.bottomImageDataUrl,
                      topImageName: draftHover.bottomImageName,
                      topRotation: draftHover.bottomRotation,
                    })
                  }
                  style={{ fontSize: '10px', padding: '2px 6px', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)' }}
                >
                  Swap Photos
                </button>
              </div>

              {draftHover.showText && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <input
                    type="text"
                    value={draftHover.topTitle}
                    onChange={(e) => updateHover({ topTitle: e.target.value })}
                    placeholder="Top Title"
                    style={{ fontSize: '11px', padding: '4px 6px' }}
                  />
                  <input
                    type="text"
                    value={draftHover.topTag}
                    onChange={(e) => updateHover({ topTag: e.target.value })}
                    placeholder="Top Tagline"
                    style={{ fontSize: '11px', padding: '4px 6px' }}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                    <input
                      type="text"
                      value={draftHover.leftEyebrow}
                      onChange={(e) => updateHover({ leftEyebrow: e.target.value })}
                      placeholder="Left Eyebrow"
                      style={{ fontSize: '10.5px', padding: '4px 6px' }}
                    />
                    <input
                      type="text"
                      value={draftHover.rightEyebrow}
                      onChange={(e) => updateHover({ rightEyebrow: e.target.value })}
                      placeholder="Right Eyebrow"
                      style={{ fontSize: '10.5px', padding: '4px 6px' }}
                    />
                    <input
                      type="text"
                      value={draftHover.leftTitle}
                      onChange={(e) => updateHover({ leftTitle: e.target.value })}
                      placeholder="Left Title"
                      style={{ fontSize: '10.5px', padding: '4px 6px' }}
                    />
                    <input
                      type="text"
                      value={draftHover.rightTitle}
                      onChange={(e) => updateHover({ rightTitle: e.target.value })}
                      placeholder="Right Title"
                      style={{ fontSize: '10.5px', padding: '4px 6px' }}
                    />
                  </div>
                  <input
                    type="text"
                    value={draftHover.leftDesc}
                    onChange={(e) => updateHover({ leftDesc: e.target.value })}
                    placeholder="Left Description"
                    style={{ fontSize: '10.5px', padding: '4px 6px' }}
                  />
                  <input
                    type="text"
                    value={draftHover.rightDesc}
                    onChange={(e) => updateHover({ rightDesc: e.target.value })}
                    placeholder="Right Description"
                    style={{ fontSize: '10.5px', padding: '4px 6px' }}
                  />
                </div>
              )}
              {uploadError && (
                <span style={{ fontSize: '10.5px', color: 'var(--danger)' }}>{uploadError}</span>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
            <button
              type="button"
              onClick={() => onApplyBackdrop(backdrop, true)}
              style={{
                flex: 1,
                padding: '7px 8px',
                fontSize: '12px',
                fontWeight: 500,
                background: 'var(--accent-primary)',
                color: '#ffffff',
              }}
            >
              <Sparkles size={13} />
              <span>Apply to Landing</span>
            </button>

            <button
              type="button"
              title="Reset to Eyes placeholder"
              onClick={() => onApplyBackdrop({ kind: 'eyes' })}
              style={{
                padding: '7px 10px',
                fontSize: '11px',
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

