export const ADDON_ID = 'AnshInv.ivy';
export const ADDON_VERSION = '1.0.0';

export { CustomisationPanel, type CustomisationSystemMetrics } from './CustomisationPanel.js';
export { AddonBackdropStage } from './AddonBackdropStage.js';
export { MusicVisualizerBar } from './music/MusicVisualizerBar.js';
export { TempCategoryContextMenu } from './presets/TempCategoryContextMenu.js';
export {
  DEFAULT_MUSIC_BAR_CONFIG,
  clampMusicBarSize,
  computeMusicBars,
  getDeviceAudioStatus,
  MUSIC_BAR_STYLES,
  normalizeMusicBarConfig,
  resolveMusicBarColors,
  startDeviceAudioCapture,
  stopDeviceAudioCapture,
  subscribeDeviceAudioStatus,
  type MusicBarConfig,
} from './music/deviceAudio.js';
export {
  CUSTOM_EFFECTS,
  DEFAULT_BACKDROP_TRANSFORM,
  DEFAULT_EFFECT_OPTIONS,
  DEFAULT_HOVER_REVEAL_OPTIONS,
  type BackdropTransform,
  type LandingBackdropConfig,
} from './effects/types.js';
export {
  ALL_PREMADE_CYCLE,
  EMPTY_TEMP_CATEGORY_EDITS,
  getAllPremadeCategories,
  getPieceCategory,
  getPremadeCycleInfo,
  getPremadeCycleKey,
  getPremadeItems,
  slugifyCustomCategory,
  stepPremadeBackdrop,
  type TempCategoryEdits,
} from './presets/premadeCatalog.js';

