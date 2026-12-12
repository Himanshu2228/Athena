# Fixes Implemented

## 1. Local AI Model Engine (`Athena.IDE/extensions/athena-chat/src/modelDetector.ts`)
- Updated `parseOllamaTagsResponse()` to accept `loadedNames` from `/api/ps` and set `loadedInMemory` and `status: 'running' | 'on-disk'` accurately.
- Added `checkOllamaHealth()` (`/api/version`, `/api/tags`, `/api/ps`) and `inspectOllamaModel()` (`/api/show`) for capability discovery (`tools`, `vision`, `streaming`).
- Added `CustomLocalEndpoint` support to `detectLocalModels()` and `probeRunningServers()`.

## 2. MCP Ecosystem (`Athena.IDE/extensions/athena-chat/src/extension.ts`)
- Intercepted all `mcp__*` tool calls in the agent loop. Unknown `mcp__*` tools no longer fall through to `executeToolCall()`; instead, they return an informative error listing currently available MCP tools so the model can recover.

## 3. Agent Execution Engine (`Athena.IDE/extensions/athena-chat/src/agentTools.ts`)
- Upgraded `runHiddenCommand()` with command-aware timeout policies (180s for installs, 120s for builds/tests, 45s default, or explicit `timeoutMs`), live `onOutput` streaming callbacks, and full process-tree termination (`taskkill /pid <pid> /T /F` on Windows, `process.kill(-pid, 'SIGKILL')` on POSIX).
- Added `inspectProjectPreflight()` to inspect `package.json`, `scripts`, `packageManager` (`npm`/`pnpm`/`yarn`), `node_modules`, `.git`, and git remotes before executing commands.

## 4. Chat & Project Memory (`Athena.IDE/extensions/athena-chat/src/conversationStore.ts`)
- Implemented `ConversationStore` with per-workspace SHA-256 isolation, unique conversation IDs, auto-generated titles, message persistence, search, rename, delete, and execution state tracking.

## 5. Automated Tests (`Athena.IDE/extensions/athena-chat/test/athenaCore.test.ts`)
- Added unit tests covering Ollama `/api/tags` vs `/api/ps` status, `OLLAMA_HOST` resolution, unavailable service health checks, custom OpenAI-compatible endpoints, and `ConversationStore` persistence/isolation.
