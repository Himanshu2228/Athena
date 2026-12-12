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
exports.McpManager = exports.McpStdioClient = void 0;
exports.getAthenaMcpRoot = getAthenaMcpRoot;
exports.getDefaultMcpConfigPath = getDefaultMcpConfigPath;
exports.getAntigravityMcpConfigPath = getAntigravityMcpConfigPath;
exports.parseMcpConfigJson = parseMcpConfigJson;
exports.loadMcpConfig = loadMcpConfig;
exports.saveMcpConfig = saveMcpConfig;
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
            ...(typeof s.command === 'string' ? { command: s.command } : {}),
            ...(Array.isArray(s.args) ? { args: s.args.map(a => String(a)) } : {}),
            ...(s.env && typeof s.env === 'object' && !Array.isArray(s.env)
                ? { env: Object.fromEntries(Object.entries(s.env).map(([k, v]) => [k, String(v)])) }
                : {}),
            ...(typeof s.cwd === 'string' && s.cwd.trim() ? { cwd: s.cwd.trim() } : {}),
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
        const safeServer = sanitizeIdentifier(this.serverName);
        return (listRes.tools ?? [])
            .filter(t => typeof t.name === 'string' && t.name.length > 0)
            .map(t => ({
            serverName: this.serverName,
            name: t.name,
            namespacedName: `mcp__${safeServer}__${sanitizeIdentifier(t.name)}`,
            description: t.description || `MCP tool ${t.name} from ${this.serverName}`,
            inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} },
        }));
    }
    async callTool(toolName, args) {
        const res = (await this.request('tools/call', { name: toolName, arguments: args }, 30000));
        const text = Array.isArray(res?.content)
            ? res.content.map(c => c.text ?? JSON.stringify(c)).join('\n')
            : JSON.stringify(res ?? {});
        return res?.isError ? `Error (MCP ${this.serverName}/${toolName}): ${text}` : text;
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
class McpManager {
    clients = new Map();
    statuses = new Map();
    toolIndex = new Map();
    workspaceDir;
    lastConfig;
    syncPromise;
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
                if (srv.disabled) {
                    this.statuses.set(name, { name, command: cmd, args, cwd: srv.cwd, disabled: true, status: 'disabled', tools: [] });
                    continue;
                }
                const client = new McpStdioClient(name, srv, this.workspaceDir, err => {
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
                    const resolvedCwd = resolveMcpCwd(srv.cwd, this.workspaceDir, name);
                    const tools = await client.connect();
                    this.clients.set(name, client);
                    for (const tool of tools) {
                        this.toolIndex.set(tool.namespacedName, { client, tool });
                    }
                    this.statuses.set(name, { name, command: cmd, args, cwd: resolvedCwd, disabled: false, status: 'connected', tools });
                }
                catch (err) {
                    client.dispose();
                    this.statuses.set(name, {
                        name,
                        command: cmd,
                        args,
                        cwd: srv.cwd,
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
