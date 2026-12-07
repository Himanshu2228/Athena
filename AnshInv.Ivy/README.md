# AnshInv.ivy — Standalone Customisations Addon

Self-contained React + TypeScript + Vite addon module containing all Customisation features extracted from `ATHENA.IDE`:

- **`addonEntry.ts` & `AddonBackdropStage.tsx`** — Single ESM addon entry point shared across host Electron/web apps via `globalThis.__ANSH_INV_HOST__`
- **`CustomisationPanel.tsx`** — Sidebar UI for Make your own UI, Use Pre-made UI, and Music Bar controls
- **`effects/`** — 30-effect canvas & shader engine (`CustomBackdropCanvas.tsx`, `imageEffects.ts`, `extraEffects.ts`, `types.ts`)
- **`presets/`** — Pre-made UIs (`PremadePieceBackdrop.tsx`, `HoverRevealBackdrop.tsx`, `AthenaEyes.tsx`, `premadeCatalog.ts`, `pieceCategories.ts`, `TempCategoryContextMenu.tsx`)
- **`music/`** — Device loopback audio engine + 17 visualizer styles (`deviceAudio.ts`, `MusicVisualizerBar.tsx`)
- **`knight-maiden-ascii/`**, **`ascii-main/`**, **`ascii-magic-art-main/`**, **`eye_within_words.py`**

## Build Compiled Addon Package (No Raw Source Exposed)

```bash
npm install
npm run typecheck
npm run build
```

This outputs the compiled ESM bundle (`dist/ansh-customisations.js`, `dist/chunks/*`, and `dist/manifest.json`), which can be zipped into `AnshInv.ivy-addon.zip` and distributed via your website while keeping this source repo private.
Installing the `.zip` into `%LOCALAPPDATA%\AnshInv.ivy\` auto-integrates it into `ATHENA.IDE` and compatible desktop apps.
