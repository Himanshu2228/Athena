import { load as asciiRestLoad, names as asciiRestNames } from '../ascii-main/src/library.ts';
import type { Piece } from '../ascii-main/src/types.ts';
import {
  DEFAULT_HOVER_REVEAL_OPTIONS,
  type LandingBackdropConfig,
} from '../effects/types.js';
import {
  PIECE_CATEGORY_MAP,
  PREMADE_CATEGORIES,
  REMOVED_PIECE_IDS,
  REMOVED_PIECE_KEYS,
  SCENERY_SORT_RANK,
  type PremadeCategoryId,
} from './pieceCategories.js';

export { PREMADE_CATEGORIES, type PremadeCategoryId };

export interface AsciiMagicFrame {
  text: string;
  color?: string;
}

export interface AsciiMagicPieceModule {
  meta: {
    slug?: string;
    name?: string;
    category?: string;
    note?: string;
    cols?: number;
    rows?: number;
    fps?: number;
    ground?: string;
    palette?: Record<string, string>;
  };
  default: () => (t: number) => string | AsciiMagicFrame;
}

// Per ascii-magic-art-main/NOTICE, exclude ocean-sunset and starry-ridge (Unsplash photo terms) so only MIT pieces are bundled.
const EXCLUDED_ASCII_MAGIC_SLUGS = new Set(['ocean-sunset', 'starry-ridge']);

const rawAsciiMagicModules = import.meta.glob([
  '../ascii-magic-art-main/pieces/*.js',
  '!../ascii-magic-art-main/pieces/ocean-sunset.js',
  '!../ascii-magic-art-main/pieces/starry-ridge.js',
]);

export const ASCII_MAGIC_LOADERS: Record<string, () => Promise<AsciiMagicPieceModule>> = {};
for (const [fullPath, loader] of Object.entries(rawAsciiMagicModules)) {
  const match = fullPath.match(/\/([^/]+)\.js$/);
  if (!match) continue;
  const slug = match[1];
  if (
    EXCLUDED_ASCII_MAGIC_SLUGS.has(slug) ||
    REMOVED_PIECE_IDS.has(slug) ||
    REMOVED_PIECE_KEYS.has(`ascii-magic:${slug}`)
  ) {
    continue;
  }
  ASCII_MAGIC_LOADERS[slug] = loader as () => Promise<AsciiMagicPieceModule>;
}

export const ASCII_REST_IDS: readonly string[] = asciiRestNames.filter(
  (id) => !REMOVED_PIECE_IDS.has(id) && !REMOVED_PIECE_KEYS.has(`ascii-rest:${id}`)
);
export const ASCII_MAGIC_IDS: readonly string[] = Object.keys(ASCII_MAGIC_LOADERS).sort();

export interface TempCategoryEdits {
  customCategories: Array<{ id: string; label: string }>;
  overrides: Record<string, string>;
}

export const EMPTY_TEMP_CATEGORY_EDITS: TempCategoryEdits = {
  customCategories: [],
  overrides: {},
};

export function slugifyCustomCategory(label: string): string {
  const clean = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean ? `custom-${clean}` : '';
}

export function getAllPremadeCategories(
  edits?: TempCategoryEdits
): ReadonlyArray<{ id: string; label: string }> {
  if (!edits || edits.customCategories.length === 0) return PREMADE_CATEGORIES;
  const seen = new Set<string>(PREMADE_CATEGORIES.map((c) => c.id));
  const extra = edits.customCategories.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
  return [...PREMADE_CATEGORIES, ...extra];
}

export function getPieceCategory(key: string, edits?: TempCategoryEdits): string {
  const override = edits?.overrides[key];
  if (override) {
    if (override === 'logos') return 'custom-programming';
    if (override !== 'logical' && override !== 'sports') return override;
  }
  return PIECE_CATEGORY_MAP[key] ?? 'pd';
}

export const FEATURED_ASCII_REST_IDS: readonly string[] = [
  'night-coast',
  'aurora-fjord',
  'earthrise',
  'kyoto-dusk',
  'taj-dawn',
  'tokyo-rain',
  'lantern-lake',
  'cherry-blossom',
  'jellyfish',
  'butterfly',
  'fractal-tree',
  'black-hole',
  'galaxy',
  'donut',
  'torus-knot',
  'synthwave',
  'matrix-rain',
  'fireflies',
  'pond-ripples',
  'varanasi-ghats',
].filter((id) => Object.hasOwn(asciiRestLoad, id));

const PREFERRED_ASCII_MAGIC_IDS = [
  'moonlit-sea',
  'neon-rain',
  'spinning-torus',
  'sleeping-cat',
  'cyber-city',
  'cherry-tree',
  'rainy-window',
  'campfire-night',
  'lava-lamp',
  'starfield',
  'northern-lights',
  'ocean-waves',
];

export const FEATURED_ASCII_MAGIC_IDS: readonly string[] = Array.from(
  new Set([
    ...PREFERRED_ASCII_MAGIC_IDS.filter((id) => Boolean(ASCII_MAGIC_LOADERS[id])),
    ...ASCII_MAGIC_IDS.slice(0, 12),
  ])
);

export function formatPieceTitle(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function loadAsciiRestPiece(pieceId: string): Promise<Piece> | null {
  if (REMOVED_PIECE_IDS.has(pieceId) || REMOVED_PIECE_KEYS.has(`ascii-rest:${pieceId}`)) {
    return null;
  }
  const loader = (asciiRestLoad as Record<string, (() => Promise<Piece>) | undefined>)[pieceId];
  return loader ? loader() : null;
}

export function loadAsciiMagicPiece(slug: string): Promise<AsciiMagicPieceModule> | null {
  if (REMOVED_PIECE_IDS.has(slug) || REMOVED_PIECE_KEYS.has(`ascii-magic:${slug}`)) {
    return null;
  }
  const loader = ASCII_MAGIC_LOADERS[slug];
  return loader ? loader() : null;
}

export interface PremadeCycleItem {
  key: string;
  title: string;
  subtitle: string;
  source: 'builtin' | 'ascii-rest' | 'ascii-magic';
  category: PremadeCategoryId;
  createConfig: () => LandingBackdropConfig;
}

const RAW_PREMADE_ITEMS: PremadeCycleItem[] = [
  {
    key: 'knight-maiden',
    title: 'Knight & Maiden',
    subtitle: '16:9 ASCII landscape scene (muted loop).',
    source: 'builtin',
    category: 'sceneries',
    createConfig: () => ({ kind: 'knight-maiden' }),
  },
  {
    key: 'hover-reveal',
    title: 'Comet Hover Reveal',
    subtitle: 'Dual-image comet trail example — upload 2 photos & edit text.',
    source: 'builtin',
    category: 'basic-uis',
    createConfig: () => ({ kind: 'hover-reveal', options: DEFAULT_HOVER_REVEAL_OPTIONS }),
  },
  {
    key: 'eyes',
    title: 'Eye Within Words',
    subtitle: 'Dual-eye generative typography backdrop.',
    source: 'builtin',
    category: 'basic-uis',
    createConfig: () => ({ kind: 'eyes' }),
  },
  ...ASCII_REST_IDS.map((id): PremadeCycleItem => ({
    key: `ascii-rest:${id}`,
    title: formatPieceTitle(id),
    subtitle: 'ascii.rest · MIT (@bas3line)',
    source: 'ascii-rest',
    category: PIECE_CATEGORY_MAP[`ascii-rest:${id}`] ?? 'pd',
    createConfig: () => ({ kind: 'ascii-rest', pieceId: id }),
  })),
  ...ASCII_MAGIC_IDS.map((slug): PremadeCycleItem => ({
    key: `ascii-magic:${slug}`,
    title: formatPieceTitle(slug),
    subtitle: 'ASCII Magic · MIT (ascii-magic.com)',
    source: 'ascii-magic',
    category: PIECE_CATEGORY_MAP[`ascii-magic:${slug}`] ?? 'pd',
    createConfig: () => ({ kind: 'ascii-magic', slug }),
  })),
];

const CATEGORY_SECTION_ORDER: Record<PremadeCategoryId, number> = {
  sceneries: 0,
  'basic-uis': 1,
  'custom-game': 2,
  'custom-programming': 3,
  'custom-favourite': 4,
  pd: 5,
};

const PINNED_TOP_ORDER: Readonly<Record<string, number>> = {
  'knight-maiden': 0,
  'hover-reveal': 1,
};

// Keep one canonical order so the sidebar list and Next/Prev arrows always match 1:1.
export const ALL_PREMADE_CYCLE: readonly PremadeCycleItem[] = [...RAW_PREMADE_ITEMS].sort((a, b) => {
  const pinA = PINNED_TOP_ORDER[a.key] ?? 99;
  const pinB = PINNED_TOP_ORDER[b.key] ?? 99;
  if (pinA !== pinB) return pinA - pinB;
  const catDiff = CATEGORY_SECTION_ORDER[a.category] - CATEGORY_SECTION_ORDER[b.category];
  if (catDiff !== 0) return catDiff;
  if (a.category === 'sceneries') {
    const rankA = SCENERY_SORT_RANK[a.key] ?? 99999;
    const rankB = SCENERY_SORT_RANK[b.key] ?? 99999;
    if (rankA !== rankB) return rankA - rankB;
  }
  return a.title.localeCompare(b.title);
});

export function getPremadeItems(
  filter = 'all',
  search = '',
  edits?: TempCategoryEdits
): readonly PremadeCycleItem[] {
  const q = search.trim().toLowerCase();
  return ALL_PREMADE_CYCLE.filter((item) => {
    const cat = getPieceCategory(item.key, edits);
    if (filter === 'all') {
      if (cat === 'pd') return false;
    } else if (cat !== filter) {
      return false;
    }
    if (q && !item.key.toLowerCase().includes(q) && !item.title.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });
}

export function getPremadeCycleKey(backdrop: LandingBackdropConfig): string | null {
  if (backdrop.kind === 'knight-maiden') return 'knight-maiden';
  if (backdrop.kind === 'hover-reveal') return 'hover-reveal';
  if (backdrop.kind === 'eyes') return 'eyes';
  if (backdrop.kind === 'ascii-rest') return `ascii-rest:${backdrop.pieceId}`;
  if (backdrop.kind === 'ascii-magic') return `ascii-magic:${backdrop.slug}`;
  return null;
}

export function getPremadeCycleInfo(
  backdrop: LandingBackdropConfig,
  filter = 'all',
  edits?: TempCategoryEdits
): { index: number; total: number; title: string } | null {
  const list = getPremadeItems(filter, '', edits);
  const key = getPremadeCycleKey(backdrop);
  if (!key || list.length === 0) return null;
  const idx = list.findIndex((item) => item.key === key);
  if (idx < 0) return null;
  return {
    index: idx + 1,
    total: list.length,
    title: list[idx].title,
  };
}

export function stepPremadeBackdrop(
  current: LandingBackdropConfig,
  delta: -1 | 1,
  filter = 'all',
  edits?: TempCategoryEdits
): LandingBackdropConfig {
  const list = getPremadeItems(filter, '', edits);
  const total = list.length;
  if (total === 0) return current;
  const key = getPremadeCycleKey(current);
  const currentIdx = key ? list.findIndex((item) => item.key === key) : -1;
  const nextIdx =
    currentIdx < 0
      ? delta > 0
        ? 0
        : total - 1
      : (currentIdx + delta + total) % total;
  return list[nextIdx].createConfig();
}

