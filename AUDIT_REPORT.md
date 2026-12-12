# ATHENA.IDE — Complete Repository Audit Report

## 1. Repository & Component Map

| Component | Path | Purpose | Build / Test Status |
| :--- | :--- | :--- | :--- |
| **Athena.IDE** | `Athena.IDE/` | VS Code fork host application | `node_modules` not installed in root |
| **athena-chat** | `Athena.IDE/extensions/athena-chat/` | Core AI chat, agent runner, local model detector, MCP integration, memory | Fails `tsc --noEmit` (`TS2688: Cannot find type definition file for 'node'`) due to missing `@types/node` in `Athena.IDE/node_modules` |
| **Athena.MCP** | `Athena.MCP/` | Standalone STDIO & Streamable HTTP MCP client and config manager | `npm test` passes (6/6 tests); `tsc --noEmit` fails without `Athena.IDE/node_modules/@types` |
| **Athena.Air** | `Athena.Air/` | Lightweight standalone local AI CLI | `tsc --noEmit` fails without `@types/node` |
| **Athena.Connector** | `Athena.Connector/` | App connector extension | `node_modules` not installed |
| **Athena.Remote** | `Athena.Remote/` | Remote companion | Not yet built |

## 2. Key Architectural & Defect Findings

### 2.1 Build & Dependency Management
- **Missing `node_modules` / `@types/node`**: `Athena.MCP/tsconfig.json` references `../Athena.IDE/node_modules/@types` and `../Athena.Connector/node_modules/@types`. `Athena.IDE/extensions/athena-chat/tsconfig.json` specifies `"types": ["node"]`. Without `node_modules` installed in `Athena.IDE`, `tsc` fails with `TS2688`.
- **No unified build script**: `Athena.MCP` must be compiled before `Athena.IDE/extensions/athena-chat` loads `Athena.MCP/out/mcpClient.js` at runtime via `loadAthenaMcpModule()`.

### 2.2 Local AI Model Engine (`modelDetector.ts`, `extension.ts`)
- **Confusing on-disk vs. loaded-in-memory models**: `parseOllamaTagsResponse()` in `modelDetector.ts` marks every model returned by `/api/tags` as `status: 'running'`. In Ollama, `/api/tags` lists models installed on disk, whereas `/api/ps` lists models currently loaded in memory.
- **Incomplete Ollama lifecycle**: Missing separate health checks for service availability (`/api/version`), model availability (`/api/tags`), model loading (`/api/ps` + `/api/show`), text inference, streaming, tool calling, and vision.
- **No unified provider-adapter interface**: Ollama and OpenAI-compatible endpoints (LM Studio, llama.cpp, Jan, GPT4All, custom) are handled ad-hoc rather than through a consistent provider-adapter interface.

### 2.3 MCP Ecosystem (`Athena.MCP/src/mcpClient.ts`, `mcpLoader.ts`, `extension.ts`)
- **Unknown MCP tool handling**: In `extension.ts` line 1184, `else if (String(tc.name).startsWith('mcp__') && this.mcpManager?.hasTool(tc.name))` — if a model calls an unknown `mcp__*` tool, it falls through to the generic `executeToolCall` (filesystem/terminal executor) instead of returning an informative error with available MCP tools.
- **Configuration duality**: `Athena.MCP/mcp_config.json` vs. VS Code globalStorage managed config need clear authoritative resolution and safe migration.

### 2.4 Agent Execution Engine (`agentTools.ts`, `agentRunner.ts`, `extension.ts`)
- **Hardcoded 30-second timeout in `runHiddenCommand`**: `agentTools.ts` line 1016 has a fixed timeout that kills long-running installs, builds, and dev servers, and lacks process-tree termination and live output streaming.
- **Missing project preflight**: Commands like `npm run build` or `git push` can be attempted without checking `package.json` scripts, `node_modules`, or `.git`/remotes.

### 2.5 Chat & Project Memory (`extension.ts`, `memoryManager.ts`)
- **Single-history-per-workspace**: Current chat history is keyed by workspace path, and "New Chat" clears it rather than creating an independent conversation with its own ID, title, timestamps, and isolated context.
- **Missing Antigravity-style Conversation History UI**: No sidebar/drawer for listing, searching, renaming, deleting, or switching conversations.
