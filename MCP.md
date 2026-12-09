# Athena — Master Context & Project Workflow (`MCP.md`)

> **Repository Root:** `c:\Developments\Projects\Athena`  
> **Project:** **ATHENA.IDE** — An Offline-First, AI-Powered Intelligent Development Environment & Ecosystem.

---

## 1. High-Level Architecture

Athena is a multi-component monorepo combining a custom VS Code-based desktop IDE, local AI tooling, a mobile companion app, a UI customization addon, a web portal, and release distribution tooling.

```mermaid
flowchart TD
    User([Developer / User]) --> IDE[Athena.IDE\nCore Desktop IDE]
    User --> Air[Athena.Air\nLocal AI CLI & Agent]
    User --> Remote[Athena.Remote\nAndroid Companion]
    User --> Web[Athena.Website\nOfficial Web Portal]

    IDE --> ExtChat[athena-chat]
    IDE --> ExtConn[athena-connector]
    IDE --> ExtTask[athena-task-manager]
    IDE --> Ivy[AnshInv.Ivy\nUI & Music Bars Addon]

    ConnSrc[Athena.Connector\nExtension Source] -->|compiles into| ExtConn
    IDE -->|packaged to| Rel[release/\nAthenaLauncher.exe & v1.150.0]
```

---

## 2. Repository Components

| Directory | Package / Project | Purpose & Tech Stack |
| :--- | :--- | :--- |
| **`Athena.IDE/`** | Core IDE | VS Code-based desktop IDE housing built-in Athena extensions (`athena-chat`, `athena-connector`, `athena-task-manager`). |
| **`Athena.Connector/`** | `athena-connector` | Standalone TypeScript extension source for connecting external apps (WhatsApp, Mail, Meets, Slack, Teams) as tabs inside `Athena.IDE` with background notifications. |
| **`Athena.Air/`** | `athena-air` | Lightweight standalone local AI CLI & memory-optimized agent for Ollama / GGUF models (`out/cli.js`). |
| **`Athena.Remote/`** | `AthenaRemote` | Android companion app built with Gradle (Kotlin DSL, `:app` module). |
| **`Athena.Website/`** | `athena-ide-website` | Official website frontend (React 19, Vite, Three.js, React Router, Vitest). Includes `API_CONTRACT.md`, `FRONTEND_API_CONTRACT.md`, and `RELEASE_DATA_SCHEMA.md`. |
| **`AnshInv.Ivy/`** | `ansh-inv-ivy-customisations` | Standalone UI customization addon module (custom UIs, pre-made UIs, music bars, ASCII art/effects) built with React + Vite. |
| **`release/`** | `v1.150.0` | Windows release metadata (`README.md`, `SHA256SUMS.txt`) and `AthenaLauncher.exe` dev workspace launcher. |

---

## 3. Current Project Workflow

### A. Core IDE & Extensions (`Athena.IDE` & `Athena.Connector`)
1. **Extension Development (`Athena.Connector`):**
   - Source lives in `Athena.Connector/src/`.
   - Running `npm run compile` in `Athena.Connector/` compiles TypeScript to both `Athena.Connector/out/` and `Athena.IDE/extensions/athena-connector/`.
   - Watch mode is available via `npm run watch`.
2. **IDE Built-in Extensions (`Athena.IDE/extensions/`):**
   - `athena-chat` — AI chat integration inside the IDE.
   - `athena-connector` — External app tabs & notifications.
   - `athena-task-manager` — Task management inside the IDE.

### B. Local AI CLI (`Athena.Air`)
1. Source lives in `Athena.Air/src/`.
2. Compile with `npm run compile` (`tsc -p ./`) -> outputs to `Athena.Air/out/cli.js`.
3. Run locally via `npm start` or `athena-air` (`athena-air.cmd` on Windows).

### C. UI Customization Addon (`AnshInv.Ivy`)
1. Source includes `AddonBackdropStage.tsx`, `addonEntry.ts`, `CustomisationPanel.tsx`, `ide-host.tsx`, and assets under `effects/`, `presets/`, `music/`, `ascii-main/`, etc.
2. Typecheck with `npm run typecheck` (`tsc --noEmit`).
3. Build with `npm run build` (`vite build && node scripts/write-manifest.mjs`) -> outputs to `dist/ansh-customisations.js`.

### D. Website (`Athena.Website`)
1. Develop with `npm run dev` (Vite dev server).
2. Test with `npm test` (`vitest run`).
3. Build with `npm run build` (`tsc -b && vite build`) -> outputs to `Athena.Website/dist/`.
4. API & release schemas are documented in `Athena.Website/API_CONTRACT.md`, `Athena.Website/FRONTEND_API_CONTRACT.md`, and `Athena.Website/RELEASE_DATA_SCHEMA.md`.

### E. Android Companion (`Athena.Remote`)
1. Standard Gradle Android project (`settings.gradle.kts`, `build.gradle.kts`, `app/`).
2. Build/run via Android Studio or Gradle wrapper (`./gradlew assembleDebug`).

### F. Release & Distribution (`release/`)
1. Full Windows binaries (`Athena.IDE-Setup-win32-x64-1.150.0.exe`, `Athena.IDE-win32-x64-1.150.0.zip`) exceed GitHub's 100 MB limit and are hosted on GitHub Releases (`v1.150.0`).
2. `release/AthenaLauncher.exe` serves as the in-repo dev workspace launcher.
3. Checksums for all release assets are tracked in `release/SHA256SUMS.txt`.
