interface HostLucide {
  LucideReact: Record<string, unknown>;
}

const host = (globalThis as { __ANSH_INV_HOST__?: HostLucide }).__ANSH_INV_HOST__;
if (!host?.LucideReact) {
  throw new Error('AnshInv.ivy addon requires host runtime __ANSH_INV_HOST__.LucideReact before loading.');
}

const L = host.LucideReact;
export const Upload = L.Upload;
export const Sparkles = L.Sparkles;
export const Check = L.Check;
export const RotateCcw = L.RotateCcw;
export const RotateCw = L.RotateCw;
export const Eye = L.Eye;
export const Palette = L.Palette;
export const Cpu = L.Cpu;
export const Film = L.Film;
export const Search = L.Search;
export const Terminal = L.Terminal;
export const Wand2 = L.Wand2;
export const Plus = L.Plus;
export const Minus = L.Minus;
export const Image = L.Image;
export const Music = L.Music;
export const Trash2 = L.Trash2;
export const FolderPlus = L.FolderPlus;
export const ArrowRight = L.ArrowRight;

