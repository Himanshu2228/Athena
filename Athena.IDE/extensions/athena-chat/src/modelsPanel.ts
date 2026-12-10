/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

export interface McpPluginLink {
	id: string;
	name: string;
	location: string;
	addedAt: string;
	content?: string;
	preview?: string;
}

const RECOMMENDED_OLLAMA_MODELS: ReadonlyArray<{ name: string; label: string; sizeHint: string }> = [
	{ name: 'qwen2.5-coder:1.5b', label: 'Qwen 2.5 Coder 1.5B (Fast)', sizeHint: '1.0 GB' },
	{ name: 'qwen2.5-coder:7b', label: 'Qwen 2.5 Coder 7B (Balanced)', sizeHint: '4.7 GB' },
	{ name: 'llama3.2:3b', label: 'Llama 3.2 3B (General)', sizeHint: '2.0 GB' },
	{ name: 'deepseek-r1:7b', label: 'DeepSeek R1 7B (Reasoning)', sizeHint: '4.7 GB' },
	{ name: 'codellama:7b', label: 'CodeLlama 7B', sizeHint: '3.8 GB' },
	{ name: 'llava:7b', label: 'LLaVA 7B (Vision)', sizeHint: '4.7 GB' },
];

export const MCP_LINKS_KEY = 'athena.models.mcpLinks';

export class AthenaModelsViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'athena.modelsView';
	private view?: vscode.WebviewView;

	constructor(private readonly context: vscode.ExtensionContext) {}

	public resolveWebviewView(webviewView: vscode.WebviewView): void {
		this.view = webviewView;
		webviewView.webview.options = { enableScripts: true };
		webviewView.webview.html = this.getHtml();

		webviewView.webview.onDidReceiveMessage(async msg => {
			await this.handleMessage(msg);
		});

		void this.pushState();
	}

	private async pushState(): Promise<void> {
		const ollamaModels = await this.detectOllamaModels();
		const mcpLinks = this.context.globalState.get<McpPluginLink[]>(MCP_LINKS_KEY, []);
		void this.view?.webview.postMessage({
			type: 'state',
			ollamaModels,
			recommendedModels: RECOMMENDED_OLLAMA_MODELS,
			mcpLinks,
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
			case 'addMcpLink': {
				const location = String(msg.location || '').trim();
				if (!location) {
					return;
				}
				const name = String(msg.name || '').trim() || path.basename(location) || 'MCP Plugin';
				let content = '';
				try {
					if (/^https?:\/\//i.test(location)) {
						const r = await fetch(location, { signal: AbortSignal.timeout(8000) });
						if (r.ok) {
							content = (await r.text()).slice(0, 16000);
						}
					} else if (fs.existsSync(location)) {
						content = fs.readFileSync(location, 'utf8').slice(0, 16000);
					}
				} catch {
					// Keep link even if fetch fails
				}
				const existing = this.context.globalState.get<McpPluginLink[]>(MCP_LINKS_KEY, []);
				const next: McpPluginLink[] = [
					{
						id: `${Date.now()}`,
						name,
						location,
						addedAt: new Date().toISOString(),
						content,
						preview: content.slice(0, 200),
					},
					...existing,
				];
				await this.context.globalState.update(MCP_LINKS_KEY, next);
				await this.pushState();
				break;
			}
			case 'removeMcpLink': {
				const id = String(msg.id || '');
				const existing = this.context.globalState.get<McpPluginLink[]>(MCP_LINKS_KEY, []);
				await this.context.globalState.update(
					MCP_LINKS_KEY,
					existing.filter(l => l.id !== id),
				);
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
	input { width: 100%; box-sizing: border-box; padding: 5px 7px; margin: 4px 0; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, #444); border-radius: 3px; }
	button { padding: 5px 10px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 3px; cursor: pointer; font-size: 11px; }
	button.sec { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	.row { display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border-bottom: 1px solid var(--vscode-panel-border); }
	.row:last-child { border-bottom: none; }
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

	<h3>MCP Plugins &amp; Reference Links</h3>
	<div class="card">
		<input id="mcpName" placeholder="Plugin / Reference Name (e.g. Athena MCP)" />
		<input id="mcpLoc" placeholder="Path or URL to MCP file (e.g. C:\\...\\MCP.md)" />
		<button style="width:100%;margin-top:4px;" onclick="addMcp()">Connect MCP Link</button>
		<div id="mcpList" style="margin-top:8px;">No MCP links connected.</div>
	</div>

<script>
	const vscode = acquireVsCodeApi();
	function pullModelName(name) {
		if (name) vscode.postMessage({ type: 'pullModel', modelName: name });
	}
	function addMcp() {
		const name = document.getElementById('mcpName').value.trim();
		const location = document.getElementById('mcpLoc').value.trim();
		if (location) {
			vscode.postMessage({ type: 'addMcpLink', name, location });
			document.getElementById('mcpName').value = '';
			document.getElementById('mcpLoc').value = '';
		}
	}
	function removeMcp(id) {
		vscode.postMessage({ type: 'removeMcpLink', id });
	}
	window.addEventListener('message', event => {
		const msg = event.data;
		if (msg.type === 'pullStatus') {
			document.getElementById('pullStatus').textContent = msg.text;
		}
		if (msg.type === 'state') {
			const ol = msg.ollamaModels || [];
			const installedNames = new Set(ol.map(m => m.name));
			const rec = msg.recommendedModels || [];
			const extraInstalled = ol.filter(m => !rec.some(r => r.name === m.name)).map(m => ({ name: m.name, label: m.name, sizeHint: m.size ? (m.size / 1e9).toFixed(1) + ' GB' : '' }));
			const allRows = [...rec, ...extraInstalled];
			document.getElementById('ollamaList').innerHTML = allRows.map(m => {
				const isInst = installedNames.has(m.name);
				return '<div class="row"><div><strong>' + m.label + '</strong><br/><small>' + m.name + (m.sizeHint ? ' • ' + m.sizeHint : '') + '</small></div>' +
					(isInst ? '<small style="color:var(--vscode-testing-iconPassed,#4caf50);">Installed</small>' : '<button onclick="pullModelName(\\'' + m.name + '\\')">Install</button>') +
					'</div>';
			}).join('');
			const links = msg.mcpLinks || [];
			document.getElementById('mcpList').innerHTML = links.length
				? links.map(l => '<div class="row"><div><strong>' + l.name + '</strong><br/><small>' + l.location + '</small></div><button class="sec" onclick="removeMcp(\\'' + l.id + '\\')">Remove</button></div>').join('')
				: '<small>No MCP links connected.</small>';
		}
	});
	vscode.postMessage({ type: 'refresh' });
</script>
</body>
</html>`;
	}
}
