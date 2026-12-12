/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface McpServerConfig {
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	cwd?: string;
	url?: string;
	headers?: Record<string, string>;
	disabled?: boolean;
}

export type McpSecretResolver = (secretName: string) => Promise<string | undefined> | string | undefined;

export interface McpClient {
	readonly serverName: string;
	connect(): Promise<McpToolDef[]>;
	callTool(toolName: string, args: Record<string, unknown>): Promise<string>;
	dispose(): void;
}

export interface McpConfigFile {
	mcpServers: Record<string, McpServerConfig>;
}

export interface McpToolDef {
	serverName: string;
	name: string;
	namespacedName: string;
	description: string;
	inputSchema: Record<string, unknown>;
}

export interface McpServerStatus {
	name: string;
	command: string;
	args: string[];
	cwd?: string;
	url?: string;
	disabled: boolean;
	status: 'connected' | 'error' | 'disabled';
	error?: string;
	tools: McpToolDef[];
}

export function getAthenaMcpRoot(): string {
	return path.resolve(__dirname, '..');
}

export function getDefaultMcpConfigPath(): string {
	return path.join(getAthenaMcpRoot(), 'mcp_config.json');
}

export function getAntigravityMcpConfigPath(homeDir = os.homedir()): string {
	return path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json');
}

export function parseMcpConfigJson(raw: string): McpConfigFile {
	const parsed = JSON.parse(raw || '{"mcpServers":{}}') as unknown;
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('MCP config must be a JSON object with an "mcpServers" map.');
	}
	const obj = parsed as Record<string, unknown>;
	const rawServers = obj.mcpServers;
	if (!rawServers || typeof rawServers !== 'object' || Array.isArray(rawServers)) {
		throw new Error('MCP config must contain an "mcpServers" object.');
	}
	const out: Record<string, McpServerConfig> = {};
	for (const [name, val] of Object.entries(rawServers as Record<string, unknown>)) {
		if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
		const s = val as Record<string, unknown>;
		out[name] = {
			...(typeof s.command === 'string' && s.command.trim() ? { command: s.command } : {}),
			...(Array.isArray(s.args) ? { args: s.args.map(a => String(a)) } : {}),
			...(s.env && typeof s.env === 'object' && !Array.isArray(s.env)
				? { env: Object.fromEntries(Object.entries(s.env as Record<string, unknown>).map(([k, v]) => [k, String(v)])) }
				: {}),
			...(typeof s.cwd === 'string' && s.cwd.trim() ? { cwd: s.cwd.trim() } : {}),
			...(typeof s.url === 'string' && s.url.trim() ? { url: s.url.trim() } : (typeof s.serverUrl === 'string' && s.serverUrl.trim() ? { url: s.serverUrl.trim() } : {})),
			...(s.headers && typeof s.headers === 'object' && !Array.isArray(s.headers)
				? { headers: Object.fromEntries(Object.entries(s.headers as Record<string, unknown>).map(([k, v]) => [k, String(v)])) }
				: {}),
			...(typeof s.disabled === 'boolean' ? { disabled: s.disabled } : {}),
		};
	}
	return { mcpServers: out };
}

export function loadMcpConfig(configPath = getDefaultMcpConfigPath()): McpConfigFile {
	try {
		if (!fs.existsSync(configPath)) {
			return { mcpServers: {} };
		}
		return parseMcpConfigJson(fs.readFileSync(configPath, 'utf8'));
	} catch {
		return { mcpServers: {} };
	}
}

export function saveMcpConfig(configPath: string, config: McpConfigFile): void {
	fs.mkdirSync(path.dirname(configPath), { recursive: true });
	fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
}

function sanitizeIdentifier(raw: string): string {
	return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

const SECRET_REF_RE = /\$\{(?:secret|apiKey):([^}]+)\}/g;

export async function resolveSecretPlaceholders(
	raw: string,
	serverName: string,
	resolver?: McpSecretResolver,
	resolvedValues?: Set<string>,
): Promise<string> {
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

function mapMcpTools(
	serverName: string,
	rawTools: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }> | undefined,
): McpToolDef[] {
	const safeServer = sanitizeIdentifier(serverName);
	return (rawTools ?? [])
		.filter(t => typeof t.name === 'string' && t.name.length > 0)
		.map(t => ({
			serverName,
			name: t.name!,
			namespacedName: `mcp__${safeServer}__${sanitizeIdentifier(t.name!)}`,
			description: t.description || `MCP tool ${t.name} from ${serverName}`,
			inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} },
		}));
}

const MAX_MCP_RESULT_CHARS = 12000;

function formatMcpCallResult(serverName: string, toolName: string, res: { isError?: boolean; content?: Array<{ type?: string; text?: string }> } | undefined): string {
	const raw = Array.isArray(res?.content)
		? res.content.map(c => c.text ?? JSON.stringify(c)).join('\n')
		: JSON.stringify(res ?? {});
	const text = raw.length > MAX_MCP_RESULT_CHARS
		? `${raw.slice(0, MAX_MCP_RESULT_CHARS)}\n...[truncated ${raw.length - MAX_MCP_RESULT_CHARS} chars]`
		: raw;
	return res?.isError ? `Error (MCP ${serverName}/${toolName}): ${text}` : text;
}

export function resolveMcpCwd(configuredCwd: string | undefined, workspaceDir?: string, serverName = 'mcp'): string {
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

export class McpStdioClient {
	private child?: ChildProcessWithoutNullStreams;
	private nextId = 1;
	private buffer = '';
	private disposed = false;
	private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

	constructor(
		public readonly serverName: string,
		private readonly config: McpServerConfig,
		private readonly workspaceDir?: string,
		private readonly onUnexpectedExit?: (err: Error) => void,
	) {}

	public async connect(): Promise<McpToolDef[]> {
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
		this.child = spawn(cmd, args, {
			cwd,
			env,
			windowsHide: true,
			stdio: ['pipe', 'pipe', 'pipe'],
			shell: process.platform === 'win32' && !/\.exe$/i.test(cmd),
		});

		let stderrTail = '';
		this.child.stderr.on('data', (chunk: Buffer) => {
			stderrTail = (stderrTail + chunk.toString('utf8')).slice(-600);
		});
		this.child.stdout.on('data', (chunk: Buffer) => {
			this.buffer += chunk.toString('utf8');
			let idx: number;
			while ((idx = this.buffer.indexOf('\n')) >= 0) {
				const line = this.buffer.slice(0, idx).trim();
				this.buffer = this.buffer.slice(idx + 1);
				if (!line) continue;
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

		const listRes = (await this.request('tools/list', {}, 15000)) as {
			tools?: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }>;
		};
		return mapMcpTools(this.serverName, listRes.tools);
	}

	public async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
		const res = (await this.request('tools/call', { name: toolName, arguments: args }, 30000)) as {
			isError?: boolean;
			content?: Array<{ type?: string; text?: string }>;
		};
		return formatMcpCallResult(this.serverName, toolName, res);
	}

	public dispose(): void {
		this.disposed = true;
		for (const [, p] of this.pending) {
			clearTimeout(p.timer);
			p.reject(new Error('MCP client disposed'));
		}
		this.pending.clear();
		try {
			this.child?.stdin.end();
			this.child?.kill();
		} catch {
			// Ignore kill errors
		}
		this.child = undefined;
	}

	private notify(method: string, params: Record<string, unknown>): void {
		if (!this.child?.stdin.writable) return;
		this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
	}

	private request(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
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

	private handleLine(line: string): void {
		try {
			const msg = JSON.parse(line) as { id?: number; result?: unknown; error?: { message?: string } };
			if (typeof msg.id !== 'number') return;
			const entry = this.pending.get(msg.id);
			if (!entry) return;
			this.pending.delete(msg.id);
			clearTimeout(entry.timer);
			if (msg.error) {
				entry.reject(new Error(msg.error.message || 'MCP JSON-RPC error'));
			} else {
				entry.resolve(msg.result);
			}
		} catch {
			// Ignore non-JSON stdout noise from server startup
		}
	}
}

export class McpHttpClient implements McpClient {
	private nextId = 1;
	private sessionId?: string;
	private resolvedHeaders: Record<string, string> = {};
	private readonly resolvedSecrets = new Set<string>();
	private readonly inFlight = new Set<AbortController>();
	private disposed = false;

	constructor(
		public readonly serverName: string,
		private readonly config: McpServerConfig,
		private readonly secretResolver?: McpSecretResolver,
	) {}

	private redactSecrets(text: string): string {
		let out = text;
		for (const secret of this.resolvedSecrets) {
			if (secret.length >= 4 && out.includes(secret)) {
				out = out.split(secret).join('[REDACTED]');
			}
		}
		return out;
	}

	private async initializeSession(): Promise<void> {
		await this.postRpc('initialize', {
			protocolVersion: '2024-11-05',
			capabilities: {},
			clientInfo: { name: 'Athena.IDE', version: '0.1.0' },
		}, 30000, true);
		await this.postRpc('notifications/initialized', {}, 10000, false);
	}

	public async connect(): Promise<McpToolDef[]> {
		const rawUrl = this.config.url?.trim();
		if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
			throw new Error(`MCP server "${this.serverName}" has invalid or missing HTTP "url".`);
		}
		const headers: Record<string, string> = {};
		for (const [k, v] of Object.entries(this.config.headers ?? {})) {
			headers[k] = await resolveSecretPlaceholders(v, this.serverName, this.secretResolver, this.resolvedSecrets);
		}
		this.resolvedHeaders = headers;

		await this.initializeSession();

		const listRes = (await this.postRpc('tools/list', {}, 15000, true)) as {
			tools?: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }>;
		};
		return mapMcpTools(this.serverName, listRes?.tools);
	}

	public async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
		let res: { isError?: boolean; content?: Array<{ type?: string; text?: string }> };
		try {
			res = (await this.postRpc('tools/call', { name: toolName, arguments: args }, 30000, true)) as typeof res;
		} catch (err) {
			const msg = (err as Error).message || '';
			// Reinitialize once if the remote session expired (HTTP 404/410)
			if (this.sessionId && /^HTTP (?:404|410)\b/.test(msg) && !this.disposed) {
				this.sessionId = undefined;
				await this.initializeSession();
				res = (await this.postRpc('tools/call', { name: toolName, arguments: args }, 30000, true)) as typeof res;
			} else {
				throw err;
			}
		}
		return this.redactSecrets(formatMcpCallResult(this.serverName, toolName, res));
	}

	public dispose(): void {
		this.disposed = true;
		for (const ac of this.inFlight) {
			ac.abort();
		}
		this.inFlight.clear();
		this.resolvedHeaders = {};
		this.resolvedSecrets.clear();
		this.sessionId = undefined;
	}

	private async postRpc(method: string, params: Record<string, unknown>, timeoutMs: number, expectResponse: boolean): Promise<unknown> {
		if (this.disposed) {
			throw new Error('MCP client disposed');
		}
		const url = this.config.url!.trim();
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
				return await this.readSseResponse(res.body, id!, method);
			}
			const rawText = await res.text();
			if (!rawText.trim()) {
				return {};
			}
			if (/^data:/m.test(rawText)) {
				return this.extractSseMessage(rawText, id!, method);
			}
			const parsed = JSON.parse(rawText) as
				| { id?: number; result?: unknown; error?: { message?: string } }
				| Array<{ id?: number; result?: unknown; error?: { message?: string } }>;
			const msg = Array.isArray(parsed) ? (parsed.find(m => m.id === id) ?? parsed[0]) : parsed;
			if (!msg) {
				throw new Error(`MCP "${this.serverName}" returned empty JSON response for "${method}".`);
			}
			if (msg.error) {
				throw new Error(this.redactSecrets(msg.error.message || 'MCP JSON-RPC error'));
			}
			return msg.result;
		} catch (err) {
			if (this.disposed) {
				throw new Error('MCP client disposed');
			}
			if (timedOut) {
				throw new Error(`MCP ${this.serverName} "${method}" timed out after ${timeoutMs}ms.`);
			}
			throw new Error(this.redactSecrets((err as Error).message || String(err)));
		} finally {
			clearTimeout(timer);
			this.inFlight.delete(ac);
		}
	}

	private extractSseMessage(rawText: string, id: number, method: string): unknown {
		const messages: Array<{ id?: number; result?: unknown; error?: { message?: string } }> = [];
		for (const line of rawText.split(/\r?\n/)) {
			const trimmed = line.trim();
			if (!trimmed.startsWith('data:')) continue;
			const jsonPart = trimmed.slice(5).trim();
			if (!jsonPart || jsonPart === '[DONE]') continue;
			try {
				const parsed = JSON.parse(jsonPart) as { id?: number; result?: unknown; error?: { message?: string } };
				messages.push(parsed);
			} catch {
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

	private async readSseResponse(body: ReadableStream<Uint8Array>, id: number, method: string): Promise<unknown> {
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
						if (!trimmed.startsWith('data:')) continue;
						const jsonPart = trimmed.slice(5).trim();
						if (!jsonPart || jsonPart === '[DONE]') continue;
						try {
							const msg = JSON.parse(jsonPart) as { id?: number; result?: unknown; error?: { message?: string } };
							if (msg.id === id || msg.id === undefined) {
								if (msg.error) {
									throw new Error(this.redactSecrets(msg.error.message || 'MCP JSON-RPC error'));
								}
								return msg.result;
							}
						} catch (parseErr) {
							if ((parseErr as Error).message && !(parseErr as Error).message.includes('JSON')) {
								throw parseErr;
							}
						}
					}
				}
				if (done) break;
			}
			if (buf.trim().startsWith('data:')) {
				return this.extractSseMessage(buf, id, method);
			}
			throw new Error(`MCP "${this.serverName}" SSE stream ended before response for "${method}".`);
		} finally {
			void reader.cancel().catch(() => {});
		}
	}
}

export class McpManager {
	private readonly clients = new Map<string, McpClient>();
	private readonly statuses = new Map<string, McpServerStatus>();
	private readonly toolIndex = new Map<string, { client: McpClient; tool: McpToolDef }>();
	private workspaceDir?: string;
	private lastConfig?: McpConfigFile;
	private syncPromise?: Promise<McpServerStatus[]>;
	private secretResolver?: McpSecretResolver;

	public setSecretResolver(resolver?: McpSecretResolver): void {
		this.secretResolver = resolver;
	}

	public getWorkspaceDir(): string | undefined {
		return this.workspaceDir;
	}

	public async waitUntilReady(): Promise<void> {
		if (this.syncPromise) {
			await this.syncPromise;
		}
	}

	public async onWorkspaceChanged(workspaceDir?: string): Promise<McpServerStatus[] | undefined> {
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

	public async syncFromConfig(config: McpConfigFile, workspaceDir?: string): Promise<McpServerStatus[]> {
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
				const client: McpClient = isHttp
					? new McpHttpClient(name, srv, this.secretResolver)
					: new McpStdioClient(name, srv, this.workspaceDir, err => {
						if (this.clients.get(name) !== client) return;
						this.clients.delete(name);
						for (const [toolKey, entry] of this.toolIndex.entries()) {
							if (entry.client === client) this.toolIndex.delete(toolKey);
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
				} catch (err) {
					client.dispose();
					this.statuses.set(name, {
						name,
						command: cmd,
						args,
						cwd: srv.cwd,
						url: srv.url,
						disabled: false,
						status: 'error',
						error: (err as Error).message,
						tools: [],
					});
				}
			}
			return this.getStatuses();
		})();
		this.syncPromise = run;
		try {
			return await run;
		} finally {
			if (this.syncPromise === run) {
				this.syncPromise = undefined;
			}
		}
	}

	public getStatuses(): McpServerStatus[] {
		return [...this.statuses.values()];
	}

	public getToolCount(): number {
		return this.toolIndex.size;
	}

	public getOpenAIToolsSchema(): Array<{
		type: 'function';
		function: { name: string; description: string; parameters: Record<string, unknown> };
	}> {
		return [...this.toolIndex.values()].map(({ tool }) => ({
			type: 'function' as const,
			function: {
				name: tool.namespacedName,
				description: tool.description.slice(0, 200),
				parameters: tool.inputSchema,
			},
		}));
	}

	public hasTool(namespacedName: string): boolean {
		return this.toolIndex.has(namespacedName);
	}

	public async callTool(namespacedName: string, args: Record<string, unknown>): Promise<string> {
		const entry = this.toolIndex.get(namespacedName);
		if (!entry) {
			return `Error: MCP tool "${namespacedName}" is not connected.`;
		}
		try {
			return await entry.client.callTool(entry.tool.name, args);
		} catch (err) {
			return `Error calling MCP tool "${namespacedName}": ${(err as Error).message}`;
		}
	}

	public dispose(): void {
		for (const client of this.clients.values()) {
			client.dispose();
		}
		this.clients.clear();
		this.statuses.clear();
		this.toolIndex.clear();
	}
}
