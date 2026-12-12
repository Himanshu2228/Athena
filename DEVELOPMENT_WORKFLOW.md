# Athena.IDE — Live Development Workflow

This repository supports running an isolated **Development** instance of Athena.IDE directly from source without overwriting or modifying your installed **Production** Athena.IDE.

## Environment Isolation

| Environment | User Data Directory | Extensions Directory | Source |
| :--- | :--- | :--- | :--- |
| **Production** | `C:\Users\Admin\.athena-ide` | Production install | Installed app (untouched) |
| **Development** | `C:\Users\Admin\.athena-ide-dev` | `C:\Users\Admin\.athena-ide-extensions-dev` | `C:\Developments\Athena\Athena.IDE` |

## One-Time Setup

Run once (or after pulling major dependency updates):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-athena-dev.ps1
```

This checks `node`, `pnpm`, `git`, installs `Athena.IDE` dependencies if missing, builds `Athena.MCP`, verifies `athena-chat`, and creates the isolated dev directories.

## Daily Live Development

### Start
Double-click **`START-ATHENA-DEV.bat`** (or run from PowerShell):
- Opens a **Athena.IDE Dev Watchers** terminal running `scripts/watch-athena-dev.ps1` (`Athena.MCP` TypeScript watch + `Athena.IDE` root `pnpm run watch`).
- Launches Athena.IDE from source via `Athena.IDE/scripts/code.bat` with `--user-data-dir "C:\Users\Admin\.athena-ide-dev"` and `--extensions-dir "C:\Users\Admin\.athena-ide-extensions-dev"`.

### Stop
Double-click **`STOP-ATHENA-DEV.bat`**:
- Stops only the dev watcher processes (`watch-pids.json`) and Electron processes using `.athena-ide-dev`.
- Leaves Production Athena.IDE and unrelated Node processes untouched.

## What Requires Reload vs. Restart

| Change Type | Action Needed |
| :--- | :--- |
| `athena-chat` TypeScript (`src/*.ts`) | Auto-compiled by watcher → run **Developer: Reload Window** (`Ctrl+R`) |
| `Athena.MCP` (`src/mcpClient.ts`) | Auto-compiled by watcher → run **Developer: Reload Window** (`Ctrl+R`) |
| Extension webview HTML/CSS/JS | Run **Developer: Reload Window** (`Ctrl+R`) |
| VS Code workbench TypeScript | Auto-compiled by `watch-client-transpile` → **Developer: Reload Window** |
| Electron main-process / native modules / `package.json` | Full **Application Restart** (`STOP-ATHENA-DEV.bat` then `START-ATHENA-DEV.bat`) |
