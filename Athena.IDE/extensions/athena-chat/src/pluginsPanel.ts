/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ATHENA_INTEGRATIONS_CATALOG } from './integrationsCatalog.js';
import {
	API_KEY_SECRET_PREFIX,
	API_KEYS_LIST_KEY,
	DISABLED_SKILLS_KEY,
	loadAthenaMcpModule,
	McpManagerLike,
	SavedApiKeyEntry,
} from './modelsPanel.js';
import { discoverAgentSkills } from './skillsManager.js';

export class AthenaPluginsPanel {
	private static instance?: AthenaPluginsPanel;
	private panel?: vscode.WebviewPanel;
	private activeApiProfileId = '';
	private activeMcpServer = '';
	private apiLimitProfiles: Record<string, string> = {};

	private constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly mcpManager?: McpManagerLike,
		private readonly mcpConfigPath?: string,
		private readonly onApiKeysChanged?: () => void,
	) {}

	public static createOrShow(
		context: vscode.ExtensionContext,
		mcpManager?: McpManagerLike,
		mcpConfigPath?: string,
		onApiKeysChanged?: () => void,
		initialTab: 'mcps' | 'apis' = 'mcps',
	): AthenaPluginsPanel {
		if (!AthenaPluginsPanel.instance) {
			AthenaPluginsPanel.instance = new AthenaPluginsPanel(context, mcpManager, mcpConfigPath, onApiKeysChanged);
		}
		AthenaPluginsPanel.instance.show(initialTab);
		return AthenaPluginsPanel.instance;
	}

	public static getInstance(): AthenaPluginsPanel | undefined {
		return AthenaPluginsPanel.instance;
	}

	public setRuntimeStatus(status: { activeApiProfileId?: string; activeMcpServer?: string; apiLimitProfiles?: Record<string, string> }): void {
		if (status.activeApiProfileId !== undefined) this.activeApiProfileId = status.activeApiProfileId;
		if (status.activeMcpServer !== undefined) this.activeMcpServer = status.activeMcpServer;
		if (status.apiLimitProfiles !== undefined) this.apiLimitProfiles = status.apiLimitProfiles;
		if (this.panel) {
			void this.pushState();
		}
	}

	public show(initialTab: 'mcps' | 'apis' = 'mcps'): void {
		if (this.panel) {
			this.panel.reveal(vscode.ViewColumn.One);
			void this.panel.webview.postMessage({ type: 'switchTab', tab: initialTab });
			void this.pushState();
			return;
		}
		this.panel = vscode.window.createWebviewPanel(
			'athena.pluginsTab',
			'Athena.Plugins',
			vscode.ViewColumn.One,
			{ enableScripts: true, retainContextWhenHidden: true },
		);
		this.panel.webview.html = this.getHtml(initialTab);
		this.panel.onDidDispose(() => {
			this.panel = undefined;
		});
		this.panel.webview.onDidReceiveMessage(async msg => {
			await this.handleMessage(msg as Record<string, unknown>);
		});
		void this.pushState();
	}

	private getConfigPath(): string {
		return this.mcpConfigPath ?? loadAthenaMcpModule().getDefaultMcpConfigPath();
	}

	private async pushState(): Promise<void> {
		if (!this.panel) return;
		const mcp = loadAthenaMcpModule();
		const mcpConfig = mcp.loadMcpConfig(this.getConfigPath());
		const mcpServers = this.mcpManager?.getStatuses() ?? [];
		const hasAntigravityConfig = fs.existsSync(mcp.getAntigravityMcpConfigPath());
		const apiEntries = this.context.globalState.get<SavedApiKeyEntry[]>(API_KEYS_LIST_KEY, []);
		const apiKeys = await Promise.all(apiEntries.map(async e => ({
			id: e.id,
			nameTag: e.nameTag,
			modelName: e.modelName || '',
			hasKey: Boolean(await this.context.secrets.get(API_KEY_SECRET_PREFIX + e.id)),
			active: this.activeApiProfileId === e.id,
			limitError: this.apiLimitProfiles[e.id] || '',
		})));
		const disabledSkills = new Set(this.context.globalState.get<string[]>(DISABLED_SKILLS_KEY, []));
		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const skills = discoverAgentSkills(workspaceRoot, disabledSkills).map(s => ({
			id: s.id,
			name: s.name,
			description: s.description,
			source: s.source,
			enabled: s.enabled,
		}));
		const statusByName = new Map(mcpServers.map(s => [s.name.toLowerCase(), s]));
		const catalog = ATHENA_INTEGRATIONS_CATALOG.map(item => {
			const srv = item.mcpServerName ? statusByName.get(item.mcpServerName.toLowerCase()) : undefined;
			const configured = Boolean(item.mcpServerName && mcpConfig.mcpServers[item.mcpServerName]);
			return {
				...item,
				configured,
				connectionStatus: srv?.status ?? (configured ? 'disconnected' : 'available'),
				toolCount: srv?.tools.length ?? 0,
				error: srv?.error ?? '',
			};
		});
		void this.panel.webview.postMessage({
			type: 'state',
			mcpConfigJson: JSON.stringify(mcpConfig, null, 2),
			mcpServers,
			hasAntigravityConfig,
			apiKeys,
			catalog,
			skills,
			activeMcpServer: this.activeMcpServer,
		});
	}

	private async handleMessage(msg: Record<string, unknown>): Promise<void> {
		const mcp = loadAthenaMcpModule();
		switch (msg.type) {
			case 'refresh':
				await this.pushState();
				break;
			case 'pickMcpJsonFile': {
				const picked = await vscode.window.showOpenDialog({
					canSelectMany: false,
					filters: { 'JSON Files': ['json'] },
					openLabel: 'Select MCP JSON File',
				});
				if (!picked?.length) return;
				try {
					const raw = fs.readFileSync(picked[0].fsPath, 'utf8');
					const baseName = path.basename(picked[0].fsPath, '.json');
					void this.panel?.webview.postMessage({ type: 'pickedMcpJson', json: raw, suggestedName: baseName });
				} catch (err) {
					void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: `Failed to read JSON file: ${(err as Error).message}` });
				}
				break;
			}
			case 'addNewMcp': {
				const name = String(msg.name || '').trim();
				const rawJson = String(msg.json || '').trim();
				if (!rawJson) {
					void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: 'Provide MCP JSON or choose a JSON file.' });
					return;
				}
				try {
					const parsed = JSON.parse(rawJson) as Record<string, unknown>;
					const cfg = mcp.loadMcpConfig(this.getConfigPath());
					if (parsed.mcpServers && typeof parsed.mcpServers === 'object' && !Array.isArray(parsed.mcpServers)) {
						const imported = mcp.parseMcpConfigJson(rawJson);
						const entries = Object.entries(imported.mcpServers);
						if (entries.length === 0) {
							void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: 'No servers found inside mcpServers.' });
							return;
						}
						if (name && entries.length === 1) cfg.mcpServers[name] = entries[0][1];
						else Object.assign(cfg.mcpServers, imported.mcpServers);
					} else if (typeof parsed.command === 'string' || typeof parsed.url === 'string' || typeof parsed.serverUrl === 'string') {
						if (!name) {
							void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: 'Enter an MCP name.' });
							return;
						}
						const normalized = mcp.parseMcpConfigJson(JSON.stringify({ mcpServers: { [name]: parsed } }));
						cfg.mcpServers[name] = normalized.mcpServers[name];
					} else {
						void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: 'JSON must contain "command", "url", or "mcpServers".' });
						return;
					}
					mcp.saveMcpConfig(this.getConfigPath(), cfg);
					void this.panel?.webview.postMessage({ type: 'mcpAdded', text: `Added MCP${name ? ` "${name}"` : ''}. Connecting...` });
					await this.mcpManager?.syncFromConfig(cfg);
					await this.pushState();
				} catch (err) {
					void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: `Invalid MCP JSON: ${(err as Error).message}` });
				}
				break;
			}
			case 'saveMcpConfig': {
				try {
					const cfg = mcp.parseMcpConfigJson(String(msg.json || ''));
					mcp.saveMcpConfig(this.getConfigPath(), cfg);
					await this.mcpManager?.syncFromConfig(cfg);
					void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: `Saved & synced ${Object.keys(cfg.mcpServers).length} MCP server(s).` });
				} catch (err) {
					void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: `Invalid MCP JSON: ${(err as Error).message}` });
				}
				await this.pushState();
				break;
			}
			case 'toggleMcpServer': {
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
				const name = String(msg.name || '');
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				delete cfg.mcpServers[name];
				mcp.saveMcpConfig(this.getConfigPath(), cfg);
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'reconnectMcp': {
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: 'Reconnecting MCP servers...' });
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'importAntigravityMcp': {
				const agyPath = mcp.getAntigravityMcpConfigPath();
				if (!fs.existsSync(agyPath)) {
					void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: `Not found: ${agyPath}` });
					return;
				}
				const agyCfg = mcp.loadMcpConfig(agyPath);
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				Object.assign(cfg.mcpServers, agyCfg.mcpServers);
				mcp.saveMcpConfig(this.getConfigPath(), cfg);
				void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: `Imported ${Object.keys(agyCfg.mcpServers).length} server(s).` });
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'installCatalogMcp': {
				const id = String(msg.id || '').trim();
				const item = ATHENA_INTEGRATIONS_CATALOG.find(c => c.id === id);
				if (!item || !item.mcpServerName || !item.defaultMcpConfig) return;
				const cfg = mcp.loadMcpConfig(this.getConfigPath());
				cfg.mcpServers[item.mcpServerName] = { ...item.defaultMcpConfig, disabled: false };
				mcp.saveMcpConfig(this.getConfigPath(), cfg);
				void this.panel?.webview.postMessage({ type: 'mcpStatusMsg', text: `Installed "${item.name}". Connecting...` });
				await this.mcpManager?.syncFromConfig(cfg);
				await this.pushState();
				break;
			}
			case 'toggleSkill': {
				const id = String(msg.id || '').trim();
				if (!id) return;
				const disabled = new Set(this.context.globalState.get<string[]>(DISABLED_SKILLS_KEY, []));
				if (disabled.has(id)) disabled.delete(id);
				else disabled.add(id);
				await this.context.globalState.update(DISABLED_SKILLS_KEY, [...disabled]);
				await this.pushState();
				break;
			}
			case 'addApiKey': {
				const nameTag = String(msg.nameTag || '').trim();
				const modelName = String(msg.modelName || '').trim();
				const apiKey = String(msg.apiKey || '').trim();
				if (!nameTag || !apiKey) {
					void this.panel?.webview.postMessage({ type: 'apiStatusMsg', text: 'Name tag and API key are required.' });
					return;
				}
				const id = crypto.randomUUID();
				const entry: SavedApiKeyEntry = { id, nameTag, ...(modelName ? { modelName } : {}) };
				const entries = [...this.context.globalState.get<SavedApiKeyEntry[]>(API_KEYS_LIST_KEY, []), entry];
				await this.context.secrets.store(API_KEY_SECRET_PREFIX + id, apiKey);
				await this.context.globalState.update(API_KEYS_LIST_KEY, entries);
				void this.panel?.webview.postMessage({ type: 'apiKeyAdded', text: `Saved API key "${nameTag}".` });
				this.onApiKeysChanged?.();
				await this.pushState();
				break;
			}
			case 'removeApiKey': {
				const id = String(msg.id || '').trim();
				if (!id) return;
				const entries = this.context.globalState.get<SavedApiKeyEntry[]>(API_KEYS_LIST_KEY, []).filter(e => e.id !== id);
				await this.context.secrets.delete(API_KEY_SECRET_PREFIX + id);
				await this.context.globalState.update(API_KEYS_LIST_KEY, entries);
				delete this.apiLimitProfiles[id];
				void this.panel?.webview.postMessage({ type: 'apiStatusMsg', text: 'Removed API key.' });
				this.onApiKeysChanged?.();
				await this.pushState();
				break;
			}
		}
	}

	private getHtml(initialTab: 'mcps' | 'apis'): string {
		return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
	body { font-family: var(--vscode-font-family, system-ui, sans-serif); font-size: 13px; padding: 18px 24px; color: var(--vscode-foreground); max-width: 960px; margin: 0 auto; }
	.top-bar { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 10px; margin-bottom: 16px; }
	.top-bar h2 { margin: 0; font-size: 18px; }
	.tabs { display: inline-flex; border: 1px solid var(--vscode-panel-border); border-radius: 6px; overflow: hidden; }
	.tab-btn { padding: 7px 18px; border: none; background: transparent; color: var(--vscode-foreground); cursor: pointer; font-size: 12px; font-weight: 600; }
	.tab-btn.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
	.tab-divider { width: 1px; background: var(--vscode-panel-border); }
	.panel { display: none; }
	.panel.active { display: block; }
	.card { background: var(--vscode-sideBarSectionHeader-background, rgba(128,128,128,0.08)); border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 12px; margin-bottom: 14px; }
	input, textarea { width: 100%; box-sizing: border-box; padding: 6px 8px; margin: 4px 0; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, #444); border-radius: 4px; font-family: inherit; font-size: 12px; }
	textarea { font-family: monospace; min-height: 110px; resize: vertical; }
	button { padding: 6px 12px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 4px; cursor: pointer; font-size: 12px; }
	button.sec { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	.row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--vscode-panel-border); }
	.row:last-child { border-bottom: none; }
	.badge { display: inline-block; font-size: 10px; padding: 2px 6px; border-radius: 3px; margin-left: 6px; }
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
	<div class="top-bar">
		<h2>Athena.Plugins</h2>
		<div class="tabs" role="tablist">
			<button id="tabBtnMcps" class="tab-btn ${initialTab === 'mcps' ? 'active' : ''}" onclick="switchTab('mcps')">MCPs</button>
			<div class="tab-divider"></div>
			<button id="tabBtnApis" class="tab-btn ${initialTab === 'apis' ? 'active' : ''}" onclick="switchTab('apis')">APIs</button>
		</div>
	</div>

	<div id="panelMcps" class="panel ${initialTab === 'mcps' ? 'active' : ''}">
		<div class="card">
			<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
				<button onclick="toggleAddMcp()">+ Add New MCP</button>
				<button class="sec" onclick="vscode.postMessage({type:'reconnectMcp'})">Reconnect All</button>
				<button id="importAgyBtn" class="sec" style="display:none;" onclick="vscode.postMessage({type:'importAntigravityMcp'})">Import Antigravity MCP</button>
			</div>
			<div id="mcpStatusMsg" style="font-size:12px;opacity:0.85;margin-bottom:6px;"></div>
			<div id="addMcpBox" style="display:none;border:1px solid var(--vscode-panel-border);border-radius:4px;padding:10px;margin-bottom:10px;">
				<input id="newMcpName" placeholder="MCP Name (e.g. github, filesystem, 21st)" />
				<div style="margin:4px 0;"><button class="sec" onclick="vscode.postMessage({type:'pickMcpJsonFile'})">Choose JSON File...</button></div>
				<textarea id="newMcpJson" spellcheck="false" placeholder='Paste server JSON: {"command":"npx","args":["-y","..."]} or {"url":"https://..."}'></textarea>
				<div style="display:flex;gap:6px;margin-top:6px;">
					<button onclick="submitNewMcp()">Save &amp; Connect MCP</button>
					<button class="sec" onclick="toggleAddMcp(false)">Cancel</button>
				</div>
			</div>
			<div id="mcpList">Loading MCP servers...</div>
			<details class="mcp-details" style="margin-top:10px;">
				<summary>Edit raw mcp_config.json</summary>
				<textarea id="mcpRawJson" spellcheck="false"></textarea>
				<button style="margin-top:4px;" onclick="saveRawConfig()">Save &amp; Connect mcp_config.json</button>
			</details>
		</div>

		<div class="card">
			<strong>Integrations &amp; Skills Directory</strong>
			<div id="catalogList" style="margin-top:8px;"></div>
			<div id="skillsList" style="margin-top:10px;"></div>
		</div>
	</div>

	<div id="panelApis" class="panel ${initialTab === 'apis' ? 'active' : ''}">
		<div class="card">
			<strong>Add API Key</strong>
			<div id="apiStatusMsg" style="font-size:12px;opacity:0.85;margin:6px 0;"></div>
			<input id="apiNameTag" placeholder="Name tag (e.g. Stripe, GitHub, 21st)" />
			<input id="apiModelName" placeholder="Model name (optional)" />
			<input id="apiKeyInput" type="password" placeholder="API key (stored securely in VS Code Secrets)" />
			<button style="margin-top:6px;" onclick="addApiKey()">Add API Key</button>
		</div>
		<div class="card">
			<strong>Saved API Keys</strong>
			<div id="apiKeyList" style="margin-top:8px;"><small>No API keys added yet.</small></div>
		</div>
	</div>

<script>
	const vscode = acquireVsCodeApi();
	function switchTab(tab) {
		document.getElementById('tabBtnMcps').classList.toggle('active', tab === 'mcps');
		document.getElementById('tabBtnApis').classList.toggle('active', tab === 'apis');
		document.getElementById('panelMcps').classList.toggle('active', tab === 'mcps');
		document.getElementById('panelApis').classList.toggle('active', tab === 'apis');
	}
	function toggleAddMcp(force) {
		const box = document.getElementById('addMcpBox');
		const show = typeof force === 'boolean' ? force : box.style.display === 'none';
		box.style.display = show ? 'block' : 'none';
	}
	function submitNewMcp() {
		vscode.postMessage({ type: 'addNewMcp', name: document.getElementById('newMcpName').value, json: document.getElementById('newMcpJson').value });
	}
	function saveRawConfig() {
		vscode.postMessage({ type: 'saveMcpConfig', json: document.getElementById('mcpRawJson').value });
	}
	function addApiKey() {
		vscode.postMessage({
			type: 'addApiKey',
			nameTag: document.getElementById('apiNameTag').value,
			modelName: document.getElementById('apiModelName').value,
			apiKey: document.getElementById('apiKeyInput').value,
		});
	}
	function esc(s) {
		return String(s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
	}
	window.addEventListener('message', event => {
		const msg = event.data;
		if (msg.type === 'switchTab') switchTab(msg.tab || 'mcps');
		if (msg.type === 'mcpStatusMsg') document.getElementById('mcpStatusMsg').textContent = msg.text;
		if (msg.type === 'pickedMcpJson') {
			document.getElementById('newMcpJson').value = msg.json || '';
			if (!document.getElementById('newMcpName').value && msg.suggestedName && msg.suggestedName !== 'mcp_config') {
				document.getElementById('newMcpName').value = msg.suggestedName;
			}
		}
		if (msg.type === 'mcpAdded') {
			document.getElementById('mcpStatusMsg').textContent = msg.text;
			document.getElementById('newMcpName').value = '';
			document.getElementById('newMcpJson').value = '';
			toggleAddMcp(false);
		}
		if (msg.type === 'apiStatusMsg') document.getElementById('apiStatusMsg').textContent = msg.text;
		if (msg.type === 'apiKeyAdded') {
			document.getElementById('apiStatusMsg').textContent = msg.text;
			document.getElementById('apiNameTag').value = '';
			document.getElementById('apiModelName').value = '';
			document.getElementById('apiKeyInput').value = '';
		}
		if (msg.type === 'state') {
			if (typeof msg.mcpConfigJson === 'string') document.getElementById('mcpRawJson').value = msg.mcpConfigJson;
			document.getElementById('importAgyBtn').style.display = msg.hasAntigravityConfig ? 'inline-block' : 'none';
			const srvs = msg.mcpServers || [];
			document.getElementById('mcpList').innerHTML = srvs.length
				? srvs.map(s => {
					const badge = s.status === 'connected'
						? '<span class="badge ok">Connected (' + s.tools.length + ' tools)</span>'
						: (s.status === 'disabled' ? '<span class="badge off">Disabled</span>' : '<span class="badge err">Error</span>');
					const inUseBadge = msg.activeMcpServer === s.name ? '<span class="badge active">&#9889; In Use</span>' : '';
					const endpointText = s.url ? s.url : (s.command + ' ' + (s.args || []).join(' '));
					const cmdLine = '<div><small>' + esc(endpointText) + '</small></div>';
					const toolNames = s.tools.length ? '<div><small>Tools: ' + s.tools.map(t => esc(t.name)).join(', ') + '</small></div>' : '';
					const detailsDropdown = '<details class="mcp-details"><summary>Details (' + s.tools.length + ' tools)</summary>' + cmdLine + toolNames + '</details>';
					const errLine = s.error ? '<br/><small style="color:#f87171;">' + esc(s.error) + '</small>' : '';
					return '<div class="row"><div><strong>' + esc(s.name) + '</strong>' + badge + inUseBadge + detailsDropdown + errLine + '</div>' +
						'<div style="display:flex;gap:6px;"><button class="sec" onclick="vscode.postMessage({type:\\'toggleMcpServer\\',name:\\'' + esc(s.name) + '\\'})">' + (s.disabled ? 'Enable' : 'Disable') + '</button><button class="sec" onclick="vscode.postMessage({type:\\'removeMcpServer\\',name:\\'' + esc(s.name) + '\\'})">Remove</button></div></div>';
				}).join('')
				: '<small>No MCP servers configured. Click + Add New MCP above.</small>';
			const cat = msg.catalog || [];
			document.getElementById('catalogList').innerHTML = cat.map(c => {
				const stBadge = c.connectionStatus === 'connected'
					? '<span class="badge ok">Connected (' + c.toolCount + ')</span>'
					: (c.connectionStatus === 'error' ? '<span class="badge err">Error</span>' : (c.configured ? '<span class="badge off">Configured</span>' : '<span class="badge off">' + esc(c.type) + '</span>'));
				const locBadge = '<span class="badge off">' + esc(c.location) + '</span>';
				const installBtn = c.defaultMcpConfig && !c.configured ? '<button onclick="vscode.postMessage({type:\\'installCatalogMcp\\',id:\\'' + esc(c.id) + '\\'})">Install</button>' : '';
				const det = '<details class="mcp-details"><summary>Details</summary><small>' + esc(c.description) + '<br/>Auth: ' + esc(c.authRequirement) + '<br/>Repo: <a href="' + esc(c.repoUrl) + '">' + esc(c.repoUrl) + '</a>' + (c.error ? '<br/><span style="color:#f87171;">Error: ' + esc(c.error) + '</span>' : '') + '</small></details>';
				return '<div class="row"><div><strong>' + esc(c.name) + '</strong>' + stBadge + locBadge + det + '</div>' + installBtn + '</div>';
			}).join('');
			const skills = msg.skills || [];
			document.getElementById('skillsList').innerHTML = skills.length
				? '<div style="font-size:12px;opacity:0.85;margin-bottom:4px;">Active &amp; Discovered Skills:</div>' + skills.map(sk => {
					const badge = sk.enabled ? '<span class="badge ok">Enabled</span>' : '<span class="badge off">Disabled</span>';
					return '<div class="row"><div><strong>' + esc(sk.name) + '</strong>' + badge + '<br/><small>' + esc(sk.source + ' · ' + sk.description) + '</small></div>' +
						'<button class="sec" onclick="vscode.postMessage({type:\\'toggleSkill\\',id:\\'' + esc(sk.id) + '\\'})">' + (sk.enabled ? 'Disable' : 'Enable') + '</button></div>';
				}).join('')
				: '';
			const keys = msg.apiKeys || [];
			document.getElementById('apiKeyList').innerHTML = keys.length
				? keys.map(k => {
					const activeBadge = k.active ? '<span class="badge active">&#9679; Active</span>' : '';
					const limitBadge = k.limitError ? '<span class="badge warn" title="' + esc(k.limitError) + '">&#9888; Limit Reached</span>' : '';
					const keyBadge = k.hasKey ? '<span class="badge ok">Saved</span>' : '<span class="badge err">Missing</span>';
					const modelLine = k.modelName ? '<br/><small>Model: ' + esc(k.modelName) + '</small>' : '';
					return '<div class="row"><div><strong>' + esc(k.nameTag) + '</strong>' + keyBadge + activeBadge + limitBadge + modelLine + '</div>' +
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

