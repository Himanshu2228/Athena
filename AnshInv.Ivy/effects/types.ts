export type CustomEffectId =
  | 'ascii'
  | 'dithering'
  | 'halftone'
  | 'matrix-rain'
  | 'dots'
  | 'contour'
  | 'pixel-sort'
  | 'blockify'
  | 'threshold'
  | 'edge-detection'
  | 'crosshatch'
  | 'noise-field'
  | 'vhs'
  | 'prism-pulse'
  | 'cyber-glitch'
  | 'neon-pulse'
  | 'ripple-wave'
  | 'blueprint'
  | 'duotone-pop'
  | 'oil-mosaic'
  | 'thermal-ir'
  | 'crt-phosphor'
  | 'origami-fold'
  | 'bokeh-bloom'
  | 'chrono-echo'
  | 'ink-lattice'
  | 'quantum-fold'
  | 'bio-lichen'
  | 'solar-eclipse'
  | 'liquid-mercury';

export type EffectColorMode = 'original' | 'cyan' | 'emerald' | 'violet' | 'mono';

export interface CustomEffectDefinition {
  id: CustomEffectId;
  label: string;
  description: string;
  animated?: boolean;
}

export interface CustomEffectOptions {
  effect: CustomEffectId;
  /** Detail / cell size control (1 = finest, 10 = boldest). */
  scale: number;
  /** Effect strength / threshold (0 - 100). */
  intensity: number;
  colorMode: EffectColorMode;
  /** Image zoom percentage (40 - 200). Default: 100. */
  imageZoom?: number;
  /** Clockwise rotation in degrees. Default: 0. */
  rotation?: 0 | 90 | 180 | 270;
  /** How the image fits the screen ('cover' fills, 'contain' fits whole photo). */
  fitMode?: 'cover' | 'contain';
}

export interface BackdropTransform {
  /** Backdrop size percentage (40 - 200). Default: 100. */
  scale: number;
  /** Horizontal offset percentage (-60 to 60). Default: 0. */
  offsetX: number;
  /** Vertical offset percentage (-60 to 60). Default: 0. */
  offsetY: number;
}

export const DEFAULT_BACKDROP_TRANSFORM: BackdropTransform = {
  scale: 100,
  offsetX: 0,
  offsetY: 0,
};

export interface HoverRevealOptions {
  /** Image shown at rest across the screen (empty uses built-in example art). */
  bottomImageDataUrl?: string;
  bottomImageName?: string;
  bottomRotation?: 0 | 90 | 180 | 270;
  /** Image revealed inside the cursor comet trail (empty uses built-in example art). */
  topImageDataUrl?: string;
  topImageName?: string;
  topRotation?: 0 | 90 | 180 | 270;
  showText: boolean;
  topTitle: string;
  topTag: string;
  leftEyebrow: string;
  leftTitle: string;
  leftDesc: string;
  rightEyebrow: string;
  rightTitle: string;
  rightDesc: string;
}

export const DEFAULT_HOVER_REVEAL_OPTIONS: HoverRevealOptions = {
  showText: true,
  topTitle: 'ATHENA',
  topTag: 'DUAL LAYER · HOVER REVEAL',
  leftEyebrow: 'Base Canvas',
  leftTitle: 'FIRST\nLAYER',
  leftDesc: 'Move your cursor across the screen to sweep away darkness and awaken the hidden layer beneath.',
  rightEyebrow: 'Awakened Layer',
  rightTitle: 'SECOND\nVISION',
  rightDesc: 'Upload any two photos and customize every title and caption on this canvas to make it yours.',
};

export type LandingBackdropConfig =
  | { kind: 'eyes'; transform?: BackdropTransform }
  | { kind: 'minimal-black' }
  | { kind: 'knight-maiden'; transform?: BackdropTransform }
  | { kind: 'hover-reveal'; options: HoverRevealOptions; transform?: BackdropTransform }
  | {
      kind: 'wallpaper';
      imageDataUrl: string;
      imageName: string;
      fitMode?: 'cover' | 'contain';
      rotation?: 0 | 90 | 180 | 270;
      transform?: BackdropTransform;
    }
  | { kind: 'ascii-rest'; pieceId: string; transform?: BackdropTransform }
  | { kind: 'ascii-magic'; slug: string; transform?: BackdropTransform }
  | {
      kind: 'custom';
      imageDataUrl: string;
      imageName: string;
      options: CustomEffectOptions;
      transform?: BackdropTransform;
    };

export const CUSTOM_EFFECTS: CustomEffectDefinition[] = [
  { id: 'ascii', label: 'ASCII', description: 'Character density grid rendered from luminance' },
  { id: 'dithering', label: 'Dithering', description: 'Floyd-Steinberg error-diffused retro raster' },
  { id: 'halftone', label: 'Halftone', description: 'Variable-radius print screen dot matrix' },
  { id: 'matrix-rain', label: 'Matrix Rain', description: 'Animated glyph streams sculpted by image brightness', animated: true },
  { id: 'dots', label: 'Dots', description: 'Stippled circular dot field sampled from pixels' },
  { id: 'contour', label: 'Contour', description: 'Topographic luminance band isolines' },
  { id: 'pixel-sort', label: 'Pixel Sort', description: 'Threshold-sorted horizontal luminance streaks' },
  { id: 'blockify', label: 'Blockify', description: 'Crisp mosaic pixel-averaged tiles' },
  { id: 'threshold', label: 'Threshold', description: 'High-contrast two-tone luminance cutoff' },
  { id: 'edge-detection', label: 'Edge Detection', description: '3x3 Sobel gradient edge extraction' },
  { id: 'crosshatch', label: 'Crosshatch', description: 'Multi-angle ink hatching driven by shading' },
  { id: 'noise-field', label: 'Noise Field', description: 'Flow-field vector strokes modulated by image tone' },
  { id: 'vhs', label: 'VHS', description: 'RGB chromatic split, scanlines, and tape jitter', animated: true },
  { id: 'prism-pulse', label: 'Prism Pulse', description: 'Live iridescent chromatic wave rings', animated: true },
  { id: 'cyber-glitch', label: 'Cyber Glitch', description: 'Live horizontal slice tears and RGB desync', animated: true },
  { id: 'neon-pulse', label: 'Neon Pulse', description: 'Live breathing neon edge glow over dark silhouette', animated: true },
  { id: 'ripple-wave', label: 'Ripple Wave', description: 'Live concentric water refraction wave', animated: true },
  { id: 'blueprint', label: 'Blueprint', description: 'Architectural CAD blueprint grid and drafting lines' },
  { id: 'duotone-pop', label: 'Duotone Pop', description: 'Smooth two-ink editorial gradient map' },
  { id: 'oil-mosaic', label: 'Oil Paint', description: 'Painterly Kuwahara smoothed brush regions' },
  { id: 'thermal-ir', label: 'Thermal IR', description: 'Infrared heat-map color spectrum' },
  { id: 'crt-phosphor', label: 'CRT Phosphor', description: 'RGB aperture grille sub-pixel phosphor mask' },
  { id: 'origami-fold', label: 'Origami Fold', description: 'Alternating low-poly triangular facet mesh' },
  { id: 'bokeh-bloom', label: 'Bokeh Bloom', description: 'Soft luminous bokeh discs over bright highlights' },
  { id: 'chrono-echo', label: 'Chrono Echo', description: 'Live counter-rotating orbital spacetime rings', animated: true },
  { id: 'ink-lattice', label: 'Ink Lattice', description: 'Live neural diamond weave with traveling pulses', animated: true },
  { id: 'quantum-fold', label: 'Quantum Fold', description: 'Crystalline prism mirror-fold refraction' },
  { id: 'bio-lichen', label: 'Bio-Lichen', description: 'Live bioluminescent branching gradient tendrils', animated: true },
  { id: 'solar-eclipse', label: 'Solar Eclipse', description: 'Live coronal plasma disc with inverted shadow core', animated: true },
  { id: 'liquid-mercury', label: 'Liquid Mercury', description: 'Live 3D normal-mapped molten chrome relief', animated: true },
];

export const DEFAULT_EFFECT_OPTIONS: CustomEffectOptions = {
  effect: 'dithering',
  scale: 4,
  intensity: 55,
  colorMode: 'cyan',
  imageZoom: 100,
  rotation: 0,
  fitMode: 'contain',
};

