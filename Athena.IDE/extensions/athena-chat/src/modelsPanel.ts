/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { AiProviderKind, SavedAiProfile } from './aiModelsView.js';

const AI_PROFILES_KEY = 'athena.aiModels.profiles';
const AI_SECRET_PREFIX = 'athena.aiModels.secret.';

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

export interface McpManagerLike {
	syncFromConfig(config: McpConfigFile, workspaceDir?: string): Promise<McpServerStatus[]>;
	onWorkspaceChanged?(workspaceDir?: string): Promise<McpServerStatus[] | undefined>;
	waitUntilReady?(): Promise<void>;
	getStatuses(): McpServerStatus[];
	getToolCount(): number;
	getOpenAIToolsSchema(): Array<{ type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }>;
	hasTool(namespacedName: string): boolean;
	callTool(namespacedName: string, args: Record<string, unknown>): Promise<string>;
	dispose(): void;
}

export interface AthenaMcpModule {
	McpManager: new () => McpManagerLike;
	getDefaultMcpConfigPath(): string;
	getAntigravityMcpConfigPath(): string;
	loadMcpConfig(configPath?: string): McpConfigFile;
	saveMcpConfig(configPath: string, config: McpConfigFile): void;
	parseMcpConfigJson(raw: string): McpConfigFile;
}

export function loadAthenaMcpModule(): AthenaMcpModule {
	const candidates = [
		path.resolve(__dirname, '../../../../Athena.MCP/out/mcpClient.js'),
		path.resolve(__dirname, '../../../../../../Athena.MCP/out/mcpClient.js'),
	];
	for (const candidate of candidates) {
		if (fs.existsSync(candidate)) {
			// eslint-disable-next-line @typescript-eslint/no-require-imports
			return require(candidate) as AthenaMcpModule;
		}
	}
	throw new Error(`Athena.MCP runtime not found. Checked: ${candidates.join(', ')}`);
}

export interface McpPluginLink {
	id: string;
	name: string;
	location: string;
	addedAt: string;
	content?: string;
	preview?: string;
}

const RECOMMENDED_OLLAMA_MODELS: ReadonlyArray<{ name: string; label: string; sizeHint: string }> = [
	{ name: 'qwen2.5-coder:3b', label: 'Qwen 2.5 Coder 3B (Recommended)', sizeHint: '1.9 GB' },
	{ name: 'qwen2.5-coder:1.5b', label: 'Qwen 2.5 Coder 1.5B (Fast)', sizeHint: '1.0 GB' },
	{ name: 'llama3.2:3b', label: 'Llama 3.2 3B (General)', sizeHint: '2.0 GB' },
	{ name: 'moondream:latest', label: 'Moondream (Vision)', sizeHint: '1.7 GB' },
];

export const MCP_LINKS_KEY = 'athena.models.mcpLinks';

export class AthenaModelsViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'athena.modelsView';
	private view?: vscode.WebviewView;
	private activeApiProfileId = '';
	private activeMcpServer = '';
	private apiLimitProfiles: Record<string, string> = {};

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly mcpManager?: McpManagerLike,
		private readonly mcpConfigPath?: string,
		private readonly onApiKeysChanged?: () => void,
	) {}

	public setRuntimeStatus(status: { activeApiProfileId?: string; activeMcpServer?: string; apiLimitProfiles?: Record<string, string> }): void {
		if (status.activeApiProfileId !== undefined) this.activeApiProfileId = status.activeApiProfileId;
		if (status.activeMcpServer !== undefined) this.activeMcpServer = status.activeMcpServer;
		if (status.apiLimitProfiles !== undefined) this.apiLimitProfiles = status.apiLimitProfiles;
		void this.pushState();
	}

	public resolveWebviewView(webviewView: vscode.WebviewView): void {
		this.view = webviewView;
		webviewView.webview.options = { enableScripts: true };
		webviewView.webview.html = this.getHtml();

		webviewView.webview.onDidReceiveMessage(async msg => {
			await this.handleMessage(msg);
		});

		void this.pushState();
	}

	private getConfigPath(): string {
		return this.mcpConfigPath ?? loadAthenaMcpModule().getDefaultMcpConfigPath();
	}

	private async pushState(): Promise<void> {
		const mcp = loadAthenaMcpModule();
		const ollamaModels = await this.detectOllamaModels();
		const mcpConfig = mcp.loadMcpConfig(this.getConfigPath());
		const mcpServers = this.mcpManager?.getStatuses() ?? [];
		const hasAntigravityConfig = fs.existsSync(mcp.getAntigravityMcpConfigPath());
		const apiProfiles = this.context.globalState.get<SavedAiProfile[]>(AI_PROFILES_KEY, []);
		const apiKeys = await Promise.all(apiProfiles.map(async p => ({
			id: p.id,
			provider: p.provider,
			name: p.name,
			model: p.model,
			baseUrl: p.baseUrl,
			hasKey: Boolean(await this.context.secrets.get(AI_SECRET_PREFIX + p.id)),
			active: this.activeApiProfileId === p.id,
			limitError: this.apiLimitProfiles[p.id] || '',
		})));
		void this.view?.webview.postMessage({
			type: 'state',
			ollamaModels,
			recommendedModels: RECOMMENDED_OLLAMA_MODELS,
			mcpConfigJson: JSON.stringify(mcpConfig, null, 2),
			mcpServers,
			hasAntigravityConfig,
			apiKeys,
			activeMcpServer: this.activeMcpServer,
		});
	}

	private async detectOllamaModels(): Promise<Array<{ name: string; size?: number }>> {
		try {
			const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(2500) });
			if (!res.ok) {
				return [];
			}
			const data = (await res.json()) as { models?: Array<{ name?: string; size?: number }> };
			return (data.models ?? [])
				.filter(m => Boolean(m.name))
				.map(m => ({ name: m.name!, size: m.size }));
		} catch {
			return [];
		}
	}

	private async handleMessage(msg: Record<string, unknown>): Promise<void> {
		switch (msg.type) {
			case 'refresh':
				await this.pushState();
				break;
			case 'pullModel': {
				const modelName = String(msg.modelName || '').trim();
				if (!modelName) {
					return;
				}
				void this.view?.webview.postMessage({ type: 'pullStatus', text: `Pulling ${modelName}...` });
				try {
					const res = await fetch('http://127.0.0.1:11434/api/pull', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ name: modelName, stream: true }),
					});
					if (!res.ok || !res.body) {
						throw new Error(`HTTP ${res.status}`);
					}
					const reader = res.body.getReader();
					const decoder = new TextDecoder();
					let buf = '';
					while (true) {
						const { done, value } = await reader.read();
						if (done) {
							break;
						}
						buf += decoder.decode(value, { stream: true });
						const lines = buf.split('\n');
						buf = lines.pop() ?? '';
						for (const line of lines) {
							if (!line.trim()) {
								continue;
							}
							try {
								const evt = JSON.parse(line) as { status?: string; completed?: number; total?: number; error?: string };
								if (evt.error) {
									throw new Error(evt.error);
								}
								if (evt.total && evt.completed) {
									const pct = Math.min(100, Math.round((evt.completed / evt.total) * 100));
									void this.view?.webview.postMessage({ type: 'pullStatus', text: `Downloading ${modelName}: ${pct}%` });
								} else if (evt.status) {
									void this.view?.webview.postMessage({ type: 'pullStatus', text: `${modelName}: ${evt.status}` });
								}
							} catch (parseErr) {
								if ((parseErr as Error).message && !(parseErr as Error).message.includes('JSON')) {
									throw parseErr;
								}
							}
						}
					}
					void this.view?.webview.postMessage({ type: 'pullStatus', text: `Installed ${modelName}!` });
					await this.pushState();
				} catch (err) {
					void this.view?.webview.postMessage({
						type: 'pullStatus',
						text: `Failed to pull ${modelName}: ${(err as Error).message}`,
					});
				}
				break;
			}
			case 'saveMcpConfig': {
				try {
					const mcp = loadAthenaMcpModule();
					const cfg = mcp.parseMcpConfigJson(String(msg.json || ''));
					mcp.saveMcpConfig(this.getConfigPath(), cfg);
					await this.mcpManager?.syncFromConfig(cfg);
					void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: `Saved & synced ${Object.keys(cfg.mcpServers).length} MCP server(s).` });
				} catch (err) {
					void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: `Invalid MCP JSON: ${(err as Error).message}` });
				}
				await this.pushState();
				break;
			}
			case 'addMcpServer': {
				const mcp = loadAthenaMcpModule();
				const name = String(msg.name || '').trim();
				const command = String(msg.command || '').trim();
				if (!name || !command) {
					void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: 'Server name and command are required.' });
					return;
				}
				const rawArgs = String(msg.args || '').trim();
				let args: string[] = [];
				if (rawArgs) {
					if (rawArgs.startsWith('[')) {
						args = (JSON.parse(rawArgs) as unknown[]).map(a => String(a));
					} else {
						args = rawArgs.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map(s => s.replace(/^["']|["']$/g, '')) ?? [];
					}
				}
				let env: Record<string, string> | undefined;
				const rawEnv = String(msg.env || '').trim();
				if (rawEnv) {
					try {
						const parsed = JSON.parse(rawEnv) as Record<string, unknown>;
						env = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
					} catch {
						void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: 'Env must be valid JSON (e.g. {"KEY":"VAL"}).' });
						return;
					}
				}
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				cfg.mcpServers[name] = { command, args, ...(env ? { env } : {}), disabled: false };
				mcp.saveMcpConfig(this.getConfigPath(), cfg);
				void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: `Connecting to "${name}"...` });
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'toggleMcpServer': {
				const mcp = loadAthenaMcpModule();
				const name = String(msg.name || '');
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				if (cfg.mcpServers[name]) {
					cfg.mcpServers[name].disabled = !cfg.mcpServers[name].disabled;
					mcp.saveMcpConfig(this.getConfigPath(), cfg);
					await this.mcpManager?.syncFromConfig(cfg);
				}
				await this.pushState();
				break;
			}
			case 'removeMcpServer': {
				const mcp = loadAthenaMcpModule();
				const name = String(msg.name || '');
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				delete cfg.mcpServers[name];
				mcp.saveMcpConfig(this.getConfigPath(), cfg);
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'reconnectMcp': {
				const mcp = loadAthenaMcpModule();
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: 'Reconnecting MCP servers...' });
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'importAntigravityMcp': {
				const mcp = loadAthenaMcpModule();
				const agyPath = mcp.getAntigravityMcpConfigPath();
				if (!fs.existsSync(agyPath)) {
					void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: `Not found: ${agyPath}` });
					return;
				}
				const agyCfg = mcp.loadMcpConfig(agyPath);
				const cfg: McpConfigFile = mcp.loadMcpConfig(this.getConfigPath());
				Object.assign(cfg.mcpServers, agyCfg.mcpServers);
				mcp.saveMcpConfig(this.getConfigPath(), cfg);
				void this.view?.webview.postMessage({ type: 'mcpStatusMsg', text: `Imported ${Object.keys(agyCfg.mcpServers).length} server(s) from Antigravity.` });
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'addApiKey': {
				const provider = (String(msg.provider || 'openai').trim() || 'openai') as AiProviderKind;
				const name = String(msg.name || '').trim();
				const model = String(msg.model || '').trim();
				const baseUrl = String(msg.baseUrl || '').trim().replace(/\/+$/, '');
				const apiKey = String(msg.apiKey || '').trim();
				if (!name || !model || !apiKey) {
					void this.view?.webview.postMessage({ type: 'apiStatusMsg', text: 'Label, Model ID, and API Key are required.' });
					return;
				}
				const id = crypto.randomUUID();
				const profiles = [...this.context.globalState.get<SavedAiProfile[]>(AI_PROFILES_KEY, []), { id, provider, name, model, baseUrl }];
				await this.context.secrets.store(AI_SECRET_PREFIX + id, apiKey);
				await this.context.globalState.update(AI_PROFILES_KEY, profiles);
				void this.view?.webview.postMessage({ type: 'apiKeyAdded', text: `Saved API key "${name}" (${model}).` });
				this.onApiKeysChanged?.();
				await this.pushState();
				break;
			}
			case 'removeApiKey': {
				const id = String(msg.id || '').trim();
				if (!id) return;
				const profiles = this.context.globalState.get<SavedAiProfile[]>(AI_PROFILES_KEY, []).filter(p => p.id !== id);
				await this.context.secrets.delete(AI_SECRET_PREFIX + id);
				await this.context.globalState.update(AI_PROFILES_KEY, profiles);
				delete this.apiLimitProfiles[id];
				void this.view?.webview.postMessage({ type: 'apiStatusMsg', text: 'Removed API key.' });
				this.onApiKeysChanged?.();
				await this.pushState();
				break;
			}
		}
	}

	private getHtml(): string {
		return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
	body { font-family: var(--vscode-font-family, system-ui, sans-serif); font-size: 12px; padding: 10px; color: var(--vscode-foreground); }
	h3 { margin: 10px 0 6px; font-size: 12px; text-transform: uppercase; opacity: 0.85; }
	.card { background: var(--vscode-sideBarSectionHeader-background, rgba(128,128,128,0.08)); border: 1px solid var(--vscode-panel-border); border-radius: 5px; padding: 8px; margin-bottom: 10px; }
	input, textarea, select { width: 100%; box-sizing: border-box; padding: 5px 7px; margin: 4px 0; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, #444); border-radius: 3px; font-family: inherit; font-size: 11px; }
	textarea { font-family: monospace; min-height: 110px; resize: vertical; }
	button { padding: 5px 10px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 3px; cursor: pointer; font-size: 11px; }
	button.sec { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	.row { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; padding: 6px 0; border-bottom: 1px solid var(--vscode-panel-border); }
	.row:last-child { border-bottom: none; }
	.badge { display: inline-block; font-size: 10px; padding: 1px 5px; border-radius: 3px; margin-left: 4px; }
	.badge.ok { background: #15803d; color: #fff; }
	.badge.err { background: #b91c1c; color: #fff; }
	.badge.warn { background: #b45309; color: #fff; }
	.badge.active { background: #2563eb; color: #fff; }
	.badge.off { background: rgba(128,128,128,0.25); }
	details.mcp-details { margin-top: 4px; }
	details.mcp-details summary { cursor: pointer; font-size: 11px; opacity: 0.85; user-select: none; }
</style>
</head>
<body>
	<h3>Ollama Models</h3>
	<div class="card">
		<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
			<small>Available &amp; Installed Models</small>
			<button class="sec" onclick="vscode.postMessage({type:'refresh'})">Scan</button>
		</div>
		<div id="pullStatus" style="margin-bottom:6px;font-size:11px;opacity:0.85;"></div>
		<div id="ollamaList">Scanning Ollama...</div>
	</div>

	<h3>MCP Servers (mcp_config.json)</h3>
	<div class="card">
		<div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;">
			<button class="sec" onclick="vscode.postMessage({type:'reconnectMcp'})">Reconnect All</button>
			<button id="importAgyBtn" class="sec" style="display:none;" onclick="vscode.postMessage({type:'importAntigravityMcp'})">Import Antigravity MCP</button>
		</div>
		<div id="mcpStatusMsg" style="font-size:11px;opacity:0.85;margin-bottom:4px;"></div>
		<textarea id="mcpRawJson" spellcheck="false" placeholder='{"mcpServers":{"shadcn":{"command":"npx","args":["shadcn@latest","mcp"]}}}'></textarea>
		<button style="width:100%;margin-top:4px;" onclick="saveRawConfig()">Save &amp; Connect mcp_config.json</button>
		<div id="mcpList" style="margin-top:8px;">No MCP servers configured.</div>
	</div>

	<h3>Api Keys</h3>
	<div class="card">
		<div id="apiStatusMsg" style="font-size:11px;opacity:0.85;margin-bottom:4px;"></div>
		<select id="apiProvider" aria-label="API Provider">
			<option value="openai">OpenAI</option>
			<option value="gemini">Google Gemini</option>
			<option value="anthropic">Anthropic</option>
			<option value="groq">Groq</option>
			<option value="openrouter">OpenRouter</option>
			<option value="custom">Custom OpenAI-Compatible</option>
		</select>
		<input id="apiName" placeholder="Label (e.g. OpenAI GPT-4o)" />
		<input id="apiModel" placeholder="Model ID (e.g. gpt-4o-mini, gemini-2.5-flash)" />
		<input id="apiBaseUrl" placeholder="Base URL (optional for OpenAI/Gemini/Anthropic/Groq/OpenRouter)" />
		<input id="apiKeyInput" type="password" placeholder="API Key (stored securely in VS Code Secrets)" />
		<button style="width:100%;margin-top:4px;" onclick="addApiKey()">Add API Key</button>
		<div id="apiKeyList" style="margin-top:8px;"><small>No API keys added yet.</small></div>
	</div>

<script>
	const vscode = acquireVsCodeApi();
	function pullModelName(name) {
		if (name) vscode.postMessage({ type: 'pullModel', modelName: name });
	}
	function saveRawConfig() {
		vscode.postMessage({ type: 'saveMcpConfig', json: document.getElementById('mcpRawJson').value });
	}
	function addApiKey() {
		vscode.postMessage({
			type: 'addApiKey',
			provider: document.getElementById('apiProvider').value,
			name: document.getElementById('apiName').value,
			model: document.getElementById('apiModel').value,
			baseUrl: document.getElementById('apiBaseUrl').value,
			apiKey: document.getElementById('apiKeyInput').value,
		});
	}
	function esc(s) {
		return String(s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
	}
	window.addEventListener('message', event => {
		const msg = event.data;
		if (msg.type === 'pullStatus') {
			document.getElementById('pullStatus').textContent = msg.text;
		}
		if (msg.type === 'mcpStatusMsg') {
			document.getElementById('mcpStatusMsg').textContent = msg.text;
		}
		if (msg.type === 'apiStatusMsg') {
			document.getElementById('apiStatusMsg').textContent = msg.text;
		}
		if (msg.type === 'apiKeyAdded') {
			document.getElementById('apiStatusMsg').textContent = msg.text;
			document.getElementById('apiName').value = '';
			document.getElementById('apiModel').value = '';
			document.getElementById('apiBaseUrl').value = '';
			document.getElementById('apiKeyInput').value = '';
		}
		if (msg.type === 'state') {
			const ol = msg.ollamaModels || [];
			const installedNames = new Set(ol.map(m => m.name));
			const rec = msg.recommendedModels || [];
			const extraInstalled = ol.filter(m => !rec.some(r => r.name === m.name)).map(m => ({ name: m.name, label: m.name, sizeHint: m.size ? (m.size / 1e9).toFixed(1) + ' GB' : '' }));
			const allRows = [...rec, ...extraInstalled];
			document.getElementById('ollamaList').innerHTML = allRows.map(m => {
				const isInst = installedNames.has(m.name);
				return '<div class="row"><div><strong>' + esc(m.label) + '</strong><br/><small>' + esc(m.name) + (m.sizeHint ? ' • ' + esc(m.sizeHint) : '') + '</small></div>' +
					(isInst ? '<small style="color:var(--vscode-testing-iconPassed,#4caf50);">Installed</small>' : '<button onclick="pullModelName(\\'' + esc(m.name) + '\\')">Install</button>') +
					'</div>';
			}).join('');
			if (typeof msg.mcpConfigJson === 'string') {
				document.getElementById('mcpRawJson').value = msg.mcpConfigJson;
			}
			document.getElementById('importAgyBtn').style.display = msg.hasAntigravityConfig ? 'inline-block' : 'none';
			const srvs = msg.mcpServers || [];
			document.getElementById('mcpList').innerHTML = srvs.length
				? srvs.map(s => {
					const badge = s.status === 'connected'
						? '<span class="badge ok">Connected (' + s.tools.length + ' tools)</span>'
						: (s.status === 'disabled' ? '<span class="badge off">Disabled</span>' : '<span class="badge err">Error</span>');
					const inUseBadge = msg.activeMcpServer === s.name ? '<span class="badge active">&#9889; In Use</span>' : '';
					const cmdLine = '<div><small>' + esc(s.command + ' ' + (s.args || []).join(' ')) + '</small></div>';
					const toolNames = s.tools.length ? '<div><small>Tools: ' + s.tools.map(t => esc(t.name)).join(', ') + '</small></div>' : '';
					const detailsDropdown = '<details class="mcp-details"><summary>Details (' + s.tools.length + ' tools)</summary>' + cmdLine + toolNames + '</details>';
					const errLine = s.error ? '<br/><small style="color:#f87171;">' + esc(s.error) + '</small>' : '';
					return '<div class="row"><div><strong>' + esc(s.name) + '</strong>' + badge + inUseBadge + detailsDropdown + errLine + '</div>' +
						'<div style="display:flex;gap:4px;"><button class="sec" onclick="vscode.postMessage({type:\\'toggleMcpServer\\',name:\\'' + esc(s.name) + '\\'})">' + (s.disabled ? 'Enable' : 'Disable') + '</button><button class="sec" onclick="vscode.postMessage({type:\\'removeMcpServer\\',name:\\'' + esc(s.name) + '\\'})">Remove</button></div></div>';
				}).join('')
				: '<small>No MCP servers configured. Add one above or paste mcp_config.json.</small>';
			const keys = msg.apiKeys || [];
			document.getElementById('apiKeyList').innerHTML = keys.length
				? keys.map(k => {
					const activeBadge = k.active ? '<span class="badge active">&#9679; Active</span>' : '';
					const limitBadge = k.limitError ? '<span class="badge warn" title="' + esc(k.limitError) + '">&#9888; Limit Reached</span>' : '';
					const keyBadge = k.hasKey ? '<span class="badge ok">Key Saved</span>' : '<span class="badge err">Missing Key</span>';
					return '<div class="row"><div><strong>' + esc(k.name) + '</strong>' + keyBadge + activeBadge + limitBadge + '<br/><small>' + esc(k.provider + ' · ' + k.model) + '</small></div>' +
						'<button class="sec" onclick="vscode.postMessage({type:\\'removeApiKey\\',id:\\'' + esc(k.id) + '\\'})">Remove</button></div>';
				}).join('')
				: '<small>No API keys added yet.</small>';
		}
	});
	vscode.postMessage({ type: 'refresh' });
</script>
</body>
</html>`;
	}
}
