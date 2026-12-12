"use strict";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.McpManager = exports.McpHttpClient = exports.McpStdioClient = void 0;
exports.getAthenaMcpRoot = getAthenaMcpRoot;
exports.getDefaultMcpConfigPath = getDefaultMcpConfigPath;
exports.getAntigravityMcpConfigPath = getAntigravityMcpConfigPath;
exports.parseMcpConfigJson = parseMcpConfigJson;
exports.loadMcpConfig = loadMcpConfig;
exports.saveMcpConfig = saveMcpConfig;
exports.resolveSecretPlaceholders = resolveSecretPlaceholders;
exports.resolveMcpCwd = resolveMcpCwd;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
function getAthenaMcpRoot() {
    return path.resolve(__dirname, '..');
}
function getDefaultMcpConfigPath() {
    return path.join(getAthenaMcpRoot(), 'mcp_config.json');
}
function getAntigravityMcpConfigPath(homeDir = os.homedir()) {
    return path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json');
}
function parseMcpConfigJson(raw) {
    const parsed = JSON.parse(raw || '{"mcpServers":{}}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('MCP config must be a JSON object with an "mcpServers" map.');
    }
    const obj = parsed;
    const rawServers = obj.mcpServers;
    if (!rawServers || typeof rawServers !== 'object' || Array.isArray(rawServers)) {
        throw new Error('MCP config must contain an "mcpServers" object.');
    }
    const out = {};
    for (const [name, val] of Object.entries(rawServers)) {
        if (!val || typeof val !== 'object' || Array.isArray(val))
            continue;
        const s = val;
        out[name] = {
            ...(typeof s.command === 'string' && s.command.trim() ? { command: s.command } : {}),
            ...(Array.isArray(s.args) ? { args: s.args.map(a => String(a)) } : {}),
            ...(s.env && typeof s.env === 'object' && !Array.isArray(s.env)
                ? { env: Object.fromEntries(Object.entries(s.env).map(([k, v]) => [k, String(v)])) }
                : {}),
            ...(typeof s.cwd === 'string' && s.cwd.trim() ? { cwd: s.cwd.trim() } : {}),
            ...(typeof s.url === 'string' && s.url.trim() ? { url: s.url.trim() } : (typeof s.serverUrl === 'string' && s.serverUrl.trim() ? { url: s.serverUrl.trim() } : {})),
            ...(s.headers && typeof s.headers === 'object' && !Array.isArray(s.headers)
                ? { headers: Object.fromEntries(Object.entries(s.headers).map(([k, v]) => [k, String(v)])) }
                : {}),
            ...(typeof s.disabled === 'boolean' ? { disabled: s.disabled } : {}),
        };
    }
    return { mcpServers: out };
}
function loadMcpConfig(configPath = getDefaultMcpConfigPath()) {
    try {
        if (!fs.existsSync(configPath)) {
            return { mcpServers: {} };
        }
        return parseMcpConfigJson(fs.readFileSync(configPath, 'utf8'));
    }
    catch {
        return { mcpServers: {} };
    }
}
function saveMcpConfig(configPath, config) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
}
function sanitizeIdentifier(raw) {
    return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}
const SECRET_REF_RE = /\$\{(?:secret|apiKey):([^}]+)\}/g;
async function resolveSecretPlaceholders(raw, serverName, resolver, resolvedValues) {
    const matches = [...raw.matchAll(SECRET_REF_RE)];
    if (matches.length === 0) {
        return raw;
    }
    let out = raw;
    for (const m of matches) {
        const keyName = m[1].trim();
        const resolved = resolver ? await resolver(keyName) : undefined;
        if (!resolved) {
            throw new Error(`Missing secret "${keyName}" for MCP server "${serverName}". Save it in Api Keys or VS Code SecretStorage.`);
        }
        resolvedValues?.add(resolved);
        out = out.replace(m[0], resolved);
    }
    return out;
}
function mapMcpTools(serverName, rawTools) {
    const safeServer = sanitizeIdentifier(serverName);
    return (rawTools ?? [])
        .filter(t => typeof t.name === 'string' && t.name.length > 0)
        .map(t => ({
        serverName,
        name: t.name,
        namespacedName: `mcp__${safeServer}__${sanitizeIdentifier(t.name)}`,
        description: t.description || `MCP tool ${t.name} from ${serverName}`,
        inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} },
    }));
}
const MAX_MCP_RESULT_CHARS = 12000;
function formatMcpCallResult(serverName, toolName, res) {
    const raw = Array.isArray(res?.content)
        ? res.content.map(c => c.text ?? JSON.stringify(c)).join('\n')
        : JSON.stringify(res ?? {});
    const text = raw.length > MAX_MCP_RESULT_CHARS
        ? `${raw.slice(0, MAX_MCP_RESULT_CHARS)}\n...[truncated ${raw.length - MAX_MCP_RESULT_CHARS} chars]`
        : raw;
    return res?.isError ? `Error (MCP ${serverName}/${toolName}): ${text}` : text;
}
function resolveMcpCwd(configuredCwd, workspaceDir, serverName = 'mcp') {
    const home = os.homedir();
    const validWorkspace = workspaceDir && fs.existsSync(workspaceDir) && fs.statSync(workspaceDir).isDirectory()
        ? path.resolve(workspaceDir)
        : undefined;
    if (!configuredCwd || !configuredCwd.trim()) {
        return validWorkspace ?? home;
    }
    let raw = configuredCwd.trim();
    if (raw.includes('${workspaceFolder}')) {
        if (!validWorkspace) {
            throw new Error(`MCP server "${serverName}" cwd "${configuredCwd}" requires an open workspace.`);
        }
        raw = raw.replace(/\$\{workspaceFolder\}/g, validWorkspace);
    }
    raw = raw.replace(/\$\{userHome\}/g, home);
    if (raw === '~' || raw.startsWith('~/') || raw.startsWith('~\\')) {
        raw = path.join(home, raw.slice(1));
    }
    const resolved = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(validWorkspace ?? home, raw);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        throw new Error(`Invalid cwd "${resolved}" for MCP server "${serverName}".`);
    }
    return resolved;
}
class McpStdioClient {
    serverName;
    config;
    workspaceDir;
    onUnexpectedExit;
    child;
    nextId = 1;
    buffer = '';
    disposed = false;
    pending = new Map();
    constructor(serverName, config, workspaceDir, onUnexpectedExit) {
        this.serverName = serverName;
        this.config = config;
        this.workspaceDir = workspaceDir;
        this.onUnexpectedExit = onUnexpectedExit;
    }
    async connect() {
        const cmd = this.config.command?.trim();
        if (!cmd) {
            throw new Error(`Server "${this.serverName}" is missing a "command".`);
        }
        let args = this.config.args ?? [];
        if (/^npx(?:\.cmd)?$/i.test(cmd) && !args.some(a => a === '-y' || a === '--yes')) {
            args = ['-y', ...args];
        }
        const cwd = resolveMcpCwd(this.config.cwd, this.workspaceDir, this.serverName);
        const env = { ...process.env, ...(this.config.env ?? {}) };
        this.child = (0, child_process_1.spawn)(cmd, args, {
            cwd,
            env,
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            shell: process.platform === 'win32' && !/\.exe$/i.test(cmd),
        });
        let stderrTail = '';
        this.child.stderr.on('data', (chunk) => {
            stderrTail = (stderrTail + chunk.toString('utf8')).slice(-600);
        });
        this.child.stdout.on('data', (chunk) => {
            this.buffer += chunk.toString('utf8');
            let idx;
            while ((idx = this.buffer.indexOf('\n')) >= 0) {
                const line = this.buffer.slice(0, idx).trim();
                this.buffer = this.buffer.slice(idx + 1);
                if (!line)
                    continue;
                this.handleLine(line);
            }
        });
        this.child.on('exit', code => {
            const err = new Error(`MCP server "${this.serverName}" exited (code ${code ?? 'null'})${stderrTail ? `: ${stderrTail.trim()}` : ''}`);
            for (const [, p] of this.pending) {
                clearTimeout(p.timer);
                p.reject(err);
            }
            this.pending.clear();
            if (!this.disposed) {
                this.onUnexpectedExit?.(err);
            }
        });
        this.child.on('error', err => {
            for (const [, p] of this.pending) {
                clearTimeout(p.timer);
                p.reject(err);
            }
            this.pending.clear();
            if (!this.disposed) {
                this.onUnexpectedExit?.(err);
            }
        });
        await this.request('initialize', {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'Athena.IDE', version: '0.1.0' },
        }, 45000);
        this.notify('notifications/initialized', {});
        const listRes = (await this.request('tools/list', {}, 15000));
        return mapMcpTools(this.serverName, listRes.tools);
    }
    async callTool(toolName, args) {
        const res = (await this.request('tools/call', { name: toolName, arguments: args }, 30000));
        return formatMcpCallResult(this.serverName, toolName, res);
    }
    dispose() {
        this.disposed = true;
        for (const [, p] of this.pending) {
            clearTimeout(p.timer);
            p.reject(new Error('MCP client disposed'));
        }
        this.pending.clear();
        try {
            this.child?.stdin.end();
            this.child?.kill();
        }
        catch {
            // Ignore kill errors
        }
        this.child = undefined;
    }
    notify(method, params) {
        if (!this.child?.stdin.writable)
            return;
        this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    }
    request(method, params, timeoutMs) {
        return new Promise((resolve, reject) => {
            if (!this.child?.stdin.writable) {
                reject(new Error(`MCP server "${this.serverName}" stdin is not writable.`));
                return;
            }
            const id = this.nextId++;
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`MCP ${this.serverName} "${method}" timed out after ${timeoutMs}ms.`));
            }, timeoutMs);
            this.pending.set(id, { resolve, reject, timer });
            this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        });
    }
    handleLine(line) {
        try {
            const msg = JSON.parse(line);
            if (typeof msg.id !== 'number')
                return;
            const entry = this.pending.get(msg.id);
            if (!entry)
                return;
            this.pending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.error) {
                entry.reject(new Error(msg.error.message || 'MCP JSON-RPC error'));
            }
            else {
                entry.resolve(msg.result);
            }
        }
        catch {
            // Ignore non-JSON stdout noise from server startup
        }
    }
}
exports.McpStdioClient = McpStdioClient;
class McpHttpClient {
    serverName;
    config;
    secretResolver;
    nextId = 1;
    sessionId;
    resolvedHeaders = {};
    resolvedSecrets = new Set();
    inFlight = new Set();
    disposed = false;
    constructor(serverName, config, secretResolver) {
        this.serverName = serverName;
        this.config = config;
        this.secretResolver = secretResolver;
    }
    redactSecrets(text) {
        let out = text;
        for (const secret of this.resolvedSecrets) {
            if (secret.length >= 4 && out.includes(secret)) {
                out = out.split(secret).join('[REDACTED]');
            }
        }
        return out;
    }
    async initializeSession() {
        await this.postRpc('initialize', {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'Athena.IDE', version: '0.1.0' },
        }, 30000, true);
        await this.postRpc('notifications/initialized', {}, 10000, false);
    }
    async connect() {
        const rawUrl = this.config.url?.trim();
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
            throw new Error(`MCP server "${this.serverName}" has invalid or missing HTTP "url".`);
        }
        const headers = {};
        for (const [k, v] of Object.entries(this.config.headers ?? {})) {
            headers[k] = await resolveSecretPlaceholders(v, this.serverName, this.secretResolver, this.resolvedSecrets);
        }
        this.resolvedHeaders = headers;
        await this.initializeSession();
        const listRes = (await this.postRpc('tools/list', {}, 15000, true));
        return mapMcpTools(this.serverName, listRes?.tools);
    }
    async callTool(toolName, args) {
        let res;
        try {
            res = (await this.postRpc('tools/call', { name: toolName, arguments: args }, 30000, true));
        }
        catch (err) {
            const msg = err.message || '';
            // Reinitialize once if the remote session expired (HTTP 404/410)
            if (this.sessionId && /^HTTP (?:404|410)\b/.test(msg) && !this.disposed) {
                this.sessionId = undefined;
                await this.initializeSession();
                res = (await this.postRpc('tools/call', { name: toolName, arguments: args }, 30000, true));
            }
            else {
                throw err;
            }
        }
        return this.redactSecrets(formatMcpCallResult(this.serverName, toolName, res));
    }
    dispose() {
        this.disposed = true;
        for (const ac of this.inFlight) {
            ac.abort();
        }
        this.inFlight.clear();
        this.resolvedHeaders = {};
        this.resolvedSecrets.clear();
        this.sessionId = undefined;
    }
    async postRpc(method, params, timeoutMs, expectResponse) {
        if (this.disposed) {
            throw new Error('MCP client disposed');
        }
        const url = this.config.url.trim();
        const id = expectResponse ? this.nextId++ : undefined;
        const payload = id !== undefined
            ? { jsonrpc: '2.0', id, method, params }
            : { jsonrpc: '2.0', method, params };
        const ac = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            ac.abort();
        }, timeoutMs);
        this.inFlight.add(ac);
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json, text/event-stream',
                    ...this.resolvedHeaders,
                    ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
                },
                body: JSON.stringify(payload),
                signal: ac.signal,
            });
            const sid = res.headers.get('mcp-session-id');
            if (sid) {
                this.sessionId = sid;
            }
            if (!res.ok) {
                const errBody = await res.text().catch(() => '');
                throw new Error(this.redactSecrets(`HTTP ${res.status} from MCP "${this.serverName}"${errBody ? `: ${errBody.slice(0, 180)}` : ''}`));
            }
            if (!expectResponse) {
                return undefined;
            }
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('text/event-stream') && res.body) {
                return await this.readSseResponse(res.body, id, method);
            }
            const rawText = await res.text();
            if (!rawText.trim()) {
                return {};
            }
            if (/^data:/m.test(rawText)) {
                return this.extractSseMessage(rawText, id, method);
            }
            const parsed = JSON.parse(rawText);
            const msg = Array.isArray(parsed) ? (parsed.find(m => m.id === id) ?? parsed[0]) : parsed;
            if (!msg) {
                throw new Error(`MCP "${this.serverName}" returned empty JSON response for "${method}".`);
            }
            if (msg.error) {
                throw new Error(this.redactSecrets(msg.error.message || 'MCP JSON-RPC error'));
            }
            return msg.result;
        }
        catch (err) {
            if (this.disposed) {
                throw new Error('MCP client disposed');
            }
            if (timedOut) {
                throw new Error(`MCP ${this.serverName} "${method}" timed out after ${timeoutMs}ms.`);
            }
            throw new Error(this.redactSecrets(err.message || String(err)));
        }
        finally {
            clearTimeout(timer);
            this.inFlight.delete(ac);
        }
    }
    extractSseMessage(rawText, id, method) {
        const messages = [];
        for (const line of rawText.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:'))
                continue;
            const jsonPart = trimmed.slice(5).trim();
            if (!jsonPart || jsonPart === '[DONE]')
                continue;
            try {
                const parsed = JSON.parse(jsonPart);
                messages.push(parsed);
            }
            catch {
                // Ignore non-JSON SSE keepalive comments/events
            }
        }
        const matched = messages.find(m => m.id === id) ?? messages[messages.length - 1];
        if (!matched) {
            throw new Error(`MCP "${this.serverName}" returned empty SSE response for "${method}".`);
        }
        if (matched.error) {
            throw new Error(this.redactSecrets(matched.error.message || 'MCP JSON-RPC error'));
        }
        return matched.result;
    }
    async readSseResponse(body, id, method) {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (value) {
                    buf += decoder.decode(value, { stream: true });
                    const lines = buf.split(/\r?\n/);
                    buf = lines.pop() ?? '';
                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed.startsWith('data:'))
                            continue;
                        const jsonPart = trimmed.slice(5).trim();
                        if (!jsonPart || jsonPart === '[DONE]')
                            continue;
                        try {
                            const msg = JSON.parse(jsonPart);
                            if (msg.id === id || msg.id === undefined) {
                                if (msg.error) {
                                    throw new Error(this.redactSecrets(msg.error.message || 'MCP JSON-RPC error'));
                                }
                                return msg.result;
                            }
                        }
                        catch (parseErr) {
                            if (parseErr.message && !parseErr.message.includes('JSON')) {
                                throw parseErr;
                            }
                        }
                    }
                }
                if (done)
                    break;
            }
            if (buf.trim().startsWith('data:')) {
                return this.extractSseMessage(buf, id, method);
            }
            throw new Error(`MCP "${this.serverName}" SSE stream ended before response for "${method}".`);
        }
        finally {
            void reader.cancel().catch(() => { });
        }
    }
}
exports.McpHttpClient = McpHttpClient;
class McpManager {
    clients = new Map();
    statuses = new Map();
    toolIndex = new Map();
    workspaceDir;
    lastConfig;
    syncPromise;
    secretResolver;
    setSecretResolver(resolver) {
        this.secretResolver = resolver;
    }
    getWorkspaceDir() {
        return this.workspaceDir;
    }
    async waitUntilReady() {
        if (this.syncPromise) {
            await this.syncPromise;
        }
    }
    async onWorkspaceChanged(workspaceDir) {
        const next = workspaceDir && workspaceDir.trim() ? path.resolve(workspaceDir) : undefined;
        if (next === this.workspaceDir) {
            return undefined;
        }
        this.workspaceDir = next;
        if (!this.lastConfig) {
            return undefined;
        }
        return this.syncFromConfig(this.lastConfig, next);
    }
    async syncFromConfig(config, workspaceDir) {
        if (arguments.length >= 2) {
            this.workspaceDir = workspaceDir && workspaceDir.trim() ? path.resolve(workspaceDir) : undefined;
        }
        this.lastConfig = config;
        const run = (async () => {
            this.dispose();
            for (const [name, srv] of Object.entries(config.mcpServers)) {
                const cmd = srv.command ?? '';
                const args = srv.args ?? [];
                const isHttp = Boolean(srv.url && srv.url.trim());
                if (srv.disabled) {
                    this.statuses.set(name, { name, command: cmd, args, cwd: srv.cwd, url: srv.url, disabled: true, status: 'disabled', tools: [] });
                    continue;
                }
                const client = isHttp
                    ? new McpHttpClient(name, srv, this.secretResolver)
                    : new McpStdioClient(name, srv, this.workspaceDir, err => {
                        if (this.clients.get(name) !== client)
                            return;
                        this.clients.delete(name);
                        for (const [toolKey, entry] of this.toolIndex.entries()) {
                            if (entry.client === client)
                                this.toolIndex.delete(toolKey);
                        }
                        const prev = this.statuses.get(name);
                        this.statuses.set(name, {
                            name,
                            command: prev?.command ?? cmd,
                            args: prev?.args ?? args,
                            cwd: prev?.cwd ?? srv.cwd,
                            disabled: false,
                            status: 'error',
                            error: err.message,
                            tools: [],
                        });
                    });
                try {
                    const resolvedCwd = isHttp ? undefined : resolveMcpCwd(srv.cwd, this.workspaceDir, name);
                    const tools = await client.connect();
                    this.clients.set(name, client);
                    for (const tool of tools) {
                        this.toolIndex.set(tool.namespacedName, { client, tool });
                    }
                    this.statuses.set(name, { name, command: cmd, args, cwd: resolvedCwd, url: srv.url, disabled: false, status: 'connected', tools });
                }
                catch (err) {
                    client.dispose();
                    this.statuses.set(name, {
                        name,
                        command: cmd,
                        args,
                        cwd: srv.cwd,
                        url: srv.url,
                        disabled: false,
                        status: 'error',
                        error: err.message,
                        tools: [],
                    });
                }
            }
            return this.getStatuses();
        })();
        this.syncPromise = run;
        try {
            return await run;
        }
        finally {
            if (this.syncPromise === run) {
                this.syncPromise = undefined;
            }
        }
    }
    getStatuses() {
        return [...this.statuses.values()];
    }
    getToolCount() {
        return this.toolIndex.size;
    }
    getOpenAIToolsSchema() {
        return [...this.toolIndex.values()].map(({ tool }) => ({
            type: 'function',
            function: {
                name: tool.namespacedName,
                description: tool.description.slice(0, 200),
                parameters: tool.inputSchema,
            },
        }));
    }
    hasTool(namespacedName) {
        return this.toolIndex.has(namespacedName);
    }
    async callTool(namespacedName, args) {
        const entry = this.toolIndex.get(namespacedName);
        if (!entry) {
            return `Error: MCP tool "${namespacedName}" is not connected.`;
        }
        try {
            return await entry.client.callTool(entry.tool.name, args);
        }
        catch (err) {
            return `Error calling MCP tool "${namespacedName}": ${err.message}`;
        }
    }
    dispose() {
        for (const client of this.clients.values()) {
            client.dispose();
        }
        this.clients.clear();
        this.statuses.clear();
        this.toolIndex.clear();
    }
}
exports.McpManager = McpManager;
