# Root Cause Analysis

1. **Ollama On-Disk vs. Loaded-in-Memory Confusion**: `parseOllamaTagsResponse()` in `Athena.IDE/extensions/athena-chat/src/modelDetector.ts` previously hardcoded `status: 'running'` for every model returned by `/api/tags`, which lists installed models on disk rather than models loaded in memory (`/api/ps`).
2. **Unknown MCP Tool Fallthrough**: In `Athena.IDE/extensions/athena-chat/src/extension.ts`, tool calls prefixed with `mcp__` only entered the MCP branch if `this.mcpManager?.hasTool(tc.name)` was true; unknown `mcp__*` tools fell through to `executeToolCall()` (the generic filesystem/terminal executor).
3. **Hardcoded 30s Command Timeout & Process-Tree Leaks**: `runHiddenCommand()` in `Athena.IDE/extensions/athena-chat/src/agentTools.ts` used a fixed 30,000 ms timeout and `child.kill()`, which does not terminate child process trees on Windows (`powershell.exe` sub-processes) and prematurely kills `npm install` / `npm run build` commands.
4. **Missing Multi-Conversation Persistence**: Chat history was previously keyed only by workspace path, with "New Chat" clearing the active history rather than creating isolated, persistent conversation records.
5. **Missing `node_modules` / `@types/node` in `Athena.IDE`**: `tsc --noEmit` fails with `TS2688: Cannot find type definition file for 'node'` until `Athena.IDE` dependencies are installed.
