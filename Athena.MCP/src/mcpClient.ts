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
	disabled?: boolean;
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
			...(typeof s.command === 'string' ? { command: s.command } : {}),
			...(Array.isArray(s.args) ? { args: s.args.map(a => String(a)) } : {}),
			...(s.env && typeof s.env === 'object' && !Array.isArray(s.env)
				? { env: Object.fromEntries(Object.entries(s.env as Record<string, unknown>).map(([k, v]) => [k, String(v)])) }
				: {}),
			...(typeof s.cwd === 'string' && s.cwd.trim() ? { cwd: s.cwd.trim() } : {}),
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
		const safeServer = sanitizeIdentifier(this.serverName);
		return (listRes.tools ?? [])
			.filter(t => typeof t.name === 'string' && t.name.length > 0)
			.map(t => ({
				serverName: this.serverName,
				name: t.name!,
				namespacedName: `mcp__${safeServer}__${sanitizeIdentifier(t.name!)}`,
				description: t.description || `MCP tool ${t.name} from ${this.serverName}`,
				inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} },
			}));
	}

	public async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
		const res = (await this.request('tools/call', { name: toolName, arguments: args }, 30000)) as {
			isError?: boolean;
			content?: Array<{ type?: string; text?: string }>;
		};
		const text = Array.isArray(res?.content)
			? res.content.map(c => c.text ?? JSON.stringify(c)).join('\n')
			: JSON.stringify(res ?? {});
		return res?.isError ? `Error (MCP ${this.serverName}/${toolName}): ${text}` : text;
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

export class McpManager {
	private readonly clients = new Map<string, McpStdioClient>();
	private readonly statuses = new Map<string, McpServerStatus>();
	private readonly toolIndex = new Map<string, { client: McpStdioClient; tool: McpToolDef }>();
	private workspaceDir?: string;
	private lastConfig?: McpConfigFile;
	private syncPromise?: Promise<McpServerStatus[]>;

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
				if (srv.disabled) {
					this.statuses.set(name, { name, command: cmd, args, cwd: srv.cwd, disabled: true, status: 'disabled', tools: [] });
					continue;
				}
				const client = new McpStdioClient(name, srv, this.workspaceDir, err => {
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
					const resolvedCwd = resolveMcpCwd(srv.cwd, this.workspaceDir, name);
					const tools = await client.connect();
					this.clients.set(name, client);
					for (const tool of tools) {
						this.toolIndex.set(tool.namespacedName, { client, tool });
					}
					this.statuses.set(name, { name, command: cmd, args, cwd: resolvedCwd, disabled: false, status: 'connected', tools });
				} catch (err) {
					client.dispose();
					this.statuses.set(name, {
						name,
						command: cmd,
						args,
						cwd: srv.cwd,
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
