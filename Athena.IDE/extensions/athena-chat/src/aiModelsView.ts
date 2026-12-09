/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as crypto from 'crypto';

export type AiProviderKind = 'openai' | 'gemini' | 'anthropic' | 'groq' | 'openrouter' | 'custom';

export interface SavedAiProfile {
	id: string;
	provider: AiProviderKind;
	name: string;
	model: string;
	baseUrl: string;
}

interface ChatMessage {
	role: 'user' | 'assistant';
	content: string;
}

const PROFILES_KEY = 'athena.aiModels.profiles';
const ACTIVE_ID_KEY = 'athena.aiModels.activeId';
const SECRET_PREFIX = 'athena.aiModels.secret.';

export class AthenaAiModelsViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'athena.aiModelsView';
	private view?: vscode.WebviewView;
	private history: ChatMessage[] = [];
	private currentAbort?: AbortController;

	constructor(private readonly context: vscode.ExtensionContext) {}

	public resolveWebviewView(webviewView: vscode.WebviewView): void {
		this.view = webviewView;
		webviewView.webview.options = { enableScripts: true };
		webviewView.webview.html = this.getHtml(webviewView.webview);

		webviewView.webview.onDidReceiveMessage(async (msg) => {
			switch (msg.type) {
				case 'ready':
					this.postProfiles();
					break;
				case 'addModel':
					await this.handleAddModel(msg);
					break;
				case 'selectModel':
					await this.context.globalState.update(ACTIVE_ID_KEY, String(msg.id || ''));
					this.postProfiles();
					break;
				case 'removeModel':
					await this.handleRemoveModel(String(msg.id || ''));
					break;
				case 'newChat':
					this.currentAbort?.abort();
					this.history = [];
					this.post({ type: 'resetChat' });
					break;
				case 'stop':
					this.currentAbort?.abort();
					break;
				case 'send':
					await this.handleSend(String(msg.text || ''));
					break;
			}
		});
	}

	private getProfiles(): SavedAiProfile[] {
		return this.context.globalState.get<SavedAiProfile[]>(PROFILES_KEY, []);
	}

	private getActiveId(profiles: SavedAiProfile[]): string {
		const saved = this.context.globalState.get<string>(ACTIVE_ID_KEY, '');
		if (saved && profiles.some(p => p.id === saved)) {
			return saved;
		}
		return profiles[0]?.id ?? '';
	}

	private postProfiles(): void {
		const profiles = this.getProfiles();
		const activeId = this.getActiveId(profiles);
		this.post({ type: 'profiles', profiles, activeId });
	}

	private post(payload: unknown): void {
		void this.view?.webview.postMessage(payload);
	}

	private async handleAddModel(msg: {
		provider?: AiProviderKind;
		name?: string;
		model?: string;
		baseUrl?: string;
		apiKey?: string;
	}): Promise<void> {
		const provider: AiProviderKind = msg.provider || 'openai';
		const name = (msg.name || '').trim();
		const model = (msg.model || '').trim();
		const baseUrl = (msg.baseUrl || '').trim().replace(/\/+$/, '');
		const apiKey = (msg.apiKey || '').trim();

		if (!name || !model || !apiKey) {
			this.post({ type: 'error', text: 'Please fill in AI Name, Model ID, and API Key.' });
			return;
		}

		const id = crypto.randomUUID();
		const profiles = [...this.getProfiles(), { id, provider, name, model, baseUrl }];
		await this.context.secrets.store(SECRET_PREFIX + id, apiKey);
		await this.context.globalState.update(PROFILES_KEY, profiles);
		await this.context.globalState.update(ACTIVE_ID_KEY, id);
		this.post({ type: 'modelAdded' });
		this.postProfiles();
	}

	private async handleRemoveModel(id: string): Promise<void> {
		if (!id) { return; }
		const profiles = this.getProfiles().filter(p => p.id !== id);
		await this.context.secrets.delete(SECRET_PREFIX + id);
		await this.context.globalState.update(PROFILES_KEY, profiles);
		if (this.context.globalState.get<string>(ACTIVE_ID_KEY) === id) {
			await this.context.globalState.update(ACTIVE_ID_KEY, profiles[0]?.id ?? '');
		}
		this.postProfiles();
	}

	private async handleSend(rawText: string): Promise<void> {
		const text = rawText.trim();
		if (!text) { return; }

		const profiles = this.getProfiles();
		const activeId = this.getActiveId(profiles);
		const profile = profiles.find(p => p.id === activeId);
		if (!profile) {
			this.post({ type: 'openAddModal' });
			return;
		}

		const apiKey = await this.context.secrets.get(SECRET_PREFIX + profile.id);
		if (!apiKey) {
			this.post({ type: 'error', text: `API key missing for ${profile.name}. Please re-add it using +.` });
			return;
		}

		this.history.push({ role: 'user', content: text });
		this.post({ type: 'userMessage', text });
		this.post({ type: 'busy', busy: true, label: `${profile.name} · ${profile.model}` });

		this.currentAbort?.abort();
		this.currentAbort = new AbortController();

		try {
			const reply = await this.callProvider(profile, apiKey, this.history, this.currentAbort.signal);
			this.history.push({ role: 'assistant', content: reply });
			this.post({ type: 'assistantMessage', text: reply, modelLabel: `${profile.name} · ${profile.model}` });
		} catch (err) {
			if (this.currentAbort.signal.aborted) {
				this.post({ type: 'error', text: 'Stopped.' });
			} else {
				const message = err instanceof Error ? err.message : String(err);
				this.post({ type: 'error', text: `${profile.name} error: ${message}` });
			}
		} finally {
			this.post({ type: 'busy', busy: false });
		}
	}

	private async callProvider(
		profile: SavedAiProfile,
		apiKey: string,
		messages: ChatMessage[],
		signal: AbortSignal,
	): Promise<string> {
		if (profile.provider === 'gemini') {
			const base = profile.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
			const url = `${base}/models/${encodeURIComponent(profile.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal,
				body: JSON.stringify({
					contents: messages.map(m => ({
						role: m.role === 'assistant' ? 'model' : 'user',
						parts: [{ text: m.content }],
					})),
				}),
			});
			const data = await res.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; error?: { message?: string } };
			if (!res.ok) {
				throw new Error(data.error?.message || `HTTP ${res.status}`);
			}
			return data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '(empty response)';
		}

		if (profile.provider === 'anthropic') {
			const base = profile.baseUrl || 'https://api.anthropic.com/v1';
			const res = await fetch(`${base}/messages`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'x-api-key': apiKey,
					'anthropic-version': '2023-06-01',
				},
				signal,
				body: JSON.stringify({
					model: profile.model,
					max_tokens: 4096,
					messages: messages.map(m => ({ role: m.role, content: m.content })),
				}),
			});
			const data = await res.json() as { content?: Array<{ text?: string }>; error?: { message?: string } };
			if (!res.ok) {
				throw new Error(data.error?.message || `HTTP ${res.status}`);
			}
			return data.content?.map(c => c.text || '').join('') || '(empty response)';
		}

		// OpenAI-compatible (OpenAI, Groq, OpenRouter, Custom)
		const defaultUrls: Record<string, string> = {
			openai: 'https://api.openai.com/v1',
			groq: 'https://api.groq.com/openai/v1',
			openrouter: 'https://openrouter.ai/api/v1',
		};
		const base = profile.baseUrl || defaultUrls[profile.provider] || 'https://api.openai.com/v1';
		const res = await fetch(`${base}/chat/completions`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${apiKey}`,
			},
			signal,
			body: JSON.stringify({
				model: profile.model,
				messages: messages.map(m => ({ role: m.role, content: m.content })),
			}),
		});
		const data = await res.json() as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } };
		if (!res.ok) {
			throw new Error(data.error?.message || `HTTP ${res.status}`);
		}
		return data.choices?.[0]?.message?.content || '(empty response)';
	}

	private getHtml(webview: vscode.Webview): string {
		const nonce = crypto.randomBytes(16).toString('hex');
		return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
	* { box-sizing: border-box; }
	html, body { height: 100%; margin: 0; padding: 0; background: var(--vscode-sideBar-background); color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: 13px; }
	.root { display: flex; flex-direction: column; height: 100%; }
	.header { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; border-bottom: 1px solid var(--vscode-panel-border); }
	.header .title { font-weight: 600; font-size: 12px; }
	button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 1px solid transparent; border-radius: 4px; padding: 4px 8px; cursor: pointer; font-size: 11.5px; }
	button:hover { background: var(--vscode-button-secondaryHoverBackground); }
	button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
	button.primary:hover { background: var(--vscode-button-hoverBackground); }
	.messages { flex: 1; overflow-y: auto; padding: 12px 10px; display: flex; flex-direction: column; gap: 10px; }
	.empty { margin: auto; text-align: center; opacity: 0.78; max-width: 260px; line-height: 1.5; font-size: 12.5px; }
	.empty h3 { margin: 0 0 6px 0; font-size: 14px; font-weight: 600; }
	.msg { padding: 8px 10px; border-radius: 6px; white-space: pre-wrap; word-break: break-word; line-height: 1.45; }
	.msg.user { background: var(--vscode-input-background); border: 1px solid var(--vscode-panel-border); align-self: flex-end; max-width: 92%; }
	.msg.assistant { background: rgba(255,255,255,0.03); border: 1px solid var(--vscode-panel-border); }
	.msg.error { color: #f87171; border-color: rgba(248,113,113,0.4); background: rgba(248,113,113,0.06); }
	.msg-tag { font-size: 10.5px; opacity: 0.7; margin-bottom: 4px; }
	.add-panel { border-top: 1px solid var(--vscode-panel-border); padding: 10px; background: var(--vscode-editor-background); display: flex; flex-direction: column; gap: 6px; }
	.add-panel[hidden] { display: none; }
	.add-panel input, .add-panel select { width: 100%; padding: 5px 7px; border-radius: 4px; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); background: var(--vscode-input-background); color: var(--vscode-input-foreground); font-size: 12px; }
	.add-row { display: flex; gap: 6px; justify-content: flex-end; margin-top: 2px; }
	.saved-list { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; max-height: 110px; overflow-y: auto; }
	.saved-item { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 6px; border-radius: 4px; background: rgba(255,255,255,0.03); font-size: 11.5px; }
	.composer { margin: 8px 10px 10px; border: 1px solid var(--vscode-focusBorder, var(--vscode-panel-border)); border-radius: 8px; background: var(--vscode-input-background); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
	textarea { width: 100%; resize: none; border: none; outline: none; background: transparent; color: var(--vscode-input-foreground); font-family: inherit; font-size: 12.5px; min-height: 36px; max-height: 140px; }
	.composer-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
	.left-controls { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
	.plus-btn { width: 26px; height: 26px; padding: 0; font-size: 16px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; border-radius: 5px; flex-shrink: 0; }
	.model-tab-btn { background: transparent; border: 1px solid var(--vscode-panel-border); color: var(--vscode-foreground); padding: 4px 8px; border-radius: 5px; font-size: 12px; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
	.model-select { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border); border-radius: 5px; padding: 4px 6px; font-size: 12px; max-width: 100%; min-width: 0; }
	.model-select option { background: var(--vscode-dropdown-background, #1f1f1f); color: var(--vscode-dropdown-foreground, #eee); }
</style>
</head>
<body>
<div class="root">
	<div class="header">
		<span class="title">Ai Models</span>
		<button id="newBtn" title="Start a new chat">New</button>
	</div>
	<div id="messages" class="messages">
		<div class="empty">
			<h3>Ai Models</h3>
			<div>Click <b>+</b> below to add your own AI API keys (OpenAI, Gemini, Claude, Groq, OpenRouter, or Custom). You can add multiple models and switch anytime.</div>
		</div>
	</div>
	<div id="addPanel" class="add-panel" hidden>
		<select id="providerInput" aria-label="Provider">
			<option value="openai">OpenAI</option>
			<option value="gemini">Google Gemini</option>
			<option value="anthropic">Anthropic Claude</option>
			<option value="groq">Groq</option>
			<option value="openrouter">OpenRouter</option>
			<option value="custom">Custom (OpenAI-compatible)</option>
		</select>
		<input id="nameInput" type="text" placeholder="AI Name (e.g. OpenAI, Gemini, Claude)" value="OpenAI" />
		<input id="modelInput" type="text" placeholder="Model ID (e.g. gpt-4o, gemini-2.5-flash)" value="gpt-4o" />
		<input id="baseUrlInput" type="text" placeholder="Base URL (optional for presets)" value="https://api.openai.com/v1" />
		<input id="keyInput" type="password" placeholder="Paste API Key..." />
		<div class="add-row">
			<button id="cancelAddBtn">Close</button>
			<button id="saveAddBtn" class="primary">Save AI</button>
		</div>
		<div id="savedList" class="saved-list"></div>
	</div>
	<div class="composer">
		<textarea id="prompt" rows="2" placeholder="Ask your AI model..."></textarea>
		<div class="composer-bar">
			<div class="left-controls">
				<button id="addBtn" class="plus-btn" title="Add your own AI API key">+</button>
				<button id="addPromptTab" class="model-tab-btn" title="Click to add your own AI">Add your own Ai</button>
				<select id="modelSelect" class="model-select" hidden aria-label="Selected AI Model"></select>
			</div>
			<button id="sendBtn" class="primary" title="Send">&#8593;</button>
		</div>
	</div>
</div>
<script nonce="${nonce}">
	const vscode = acquireVsCodeApi();
	const messagesEl = document.getElementById('messages');
	const promptEl = document.getElementById('prompt');
	const sendBtn = document.getElementById('sendBtn');
	const newBtn = document.getElementById('newBtn');
	const addBtn = document.getElementById('addBtn');
	const addPromptTab = document.getElementById('addPromptTab');
	const modelSelect = document.getElementById('modelSelect');
	const addPanel = document.getElementById('addPanel');
	const providerInput = document.getElementById('providerInput');
	const nameInput = document.getElementById('nameInput');
	const modelInput = document.getElementById('modelInput');
	const baseUrlInput = document.getElementById('baseUrlInput');
	const keyInput = document.getElementById('keyInput');
	const saveAddBtn = document.getElementById('saveAddBtn');
	const cancelAddBtn = document.getElementById('cancelAddBtn');
	const savedList = document.getElementById('savedList');

	const PRESETS = {
		openai: { name: 'OpenAI', model: 'gpt-4o', baseUrl: 'https://api.openai.com/v1' },
		gemini: { name: 'Gemini', model: 'gemini-2.5-flash', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
		anthropic: { name: 'Claude', model: 'claude-3-7-sonnet-latest', baseUrl: 'https://api.anthropic.com/v1' },
		groq: { name: 'Groq', model: 'llama-3.3-70b-versatile', baseUrl: 'https://api.groq.com/openai/v1' },
		openrouter: { name: 'OpenRouter', model: 'openai/gpt-4o-mini', baseUrl: 'https://openrouter.ai/api/v1' },
		custom: { name: 'Custom AI', model: '', baseUrl: '' },
	};

	let isBusy = false;

	function escapeHtml(s) {
		return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	}

	function appendMsg(cls, text, tag) {
		const empty = messagesEl.querySelector('.empty');
		if (empty) { empty.remove(); }
		const div = document.createElement('div');
		div.className = 'msg ' + cls;
		if (tag) {
			div.innerHTML = '<div class="msg-tag">' + escapeHtml(tag) + '</div><div>' + escapeHtml(text) + '</div>';
		} else {
			div.textContent = text;
		}
		messagesEl.appendChild(div);
		messagesEl.scrollTop = messagesEl.scrollHeight;
	}

	function openAddPanel() {
		addPanel.hidden = false;
		keyInput.focus();
	}

	providerInput.addEventListener('change', () => {
		const p = PRESETS[providerInput.value] || PRESETS.custom;
		nameInput.value = p.name;
		modelInput.value = p.model;
		baseUrlInput.value = p.baseUrl;
	});

	addBtn.addEventListener('click', () => {
		addPanel.hidden = !addPanel.hidden;
		if (!addPanel.hidden) { keyInput.focus(); }
	});
	addPromptTab.addEventListener('click', openAddPanel);
	cancelAddBtn.addEventListener('click', () => { addPanel.hidden = true; });

	saveAddBtn.addEventListener('click', () => {
		vscode.postMessage({
			type: 'addModel',
			provider: providerInput.value,
			name: nameInput.value,
			model: modelInput.value,
			baseUrl: baseUrlInput.value,
			apiKey: keyInput.value,
		});
	});

	modelSelect.addEventListener('change', () => {
		vscode.postMessage({ type: 'selectModel', id: modelSelect.value });
	});

	newBtn.addEventListener('click', () => vscode.postMessage({ type: 'newChat' }));

	function send() {
		if (isBusy) {
			vscode.postMessage({ type: 'stop' });
			return;
		}
		const text = promptEl.value.trim();
		if (!text) { return; }
		promptEl.value = '';
		vscode.postMessage({ type: 'send', text });
	}

	sendBtn.addEventListener('click', send);
	promptEl.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
	});

	window.addEventListener('message', (event) => {
		const msg = event.data;
		if (msg.type === 'profiles') {
			const profiles = msg.profiles || [];
			savedList.innerHTML = '';
			modelSelect.innerHTML = '';
			if (profiles.length === 0) {
				addPromptTab.hidden = false;
				modelSelect.hidden = true;
			} else {
				addPromptTab.hidden = true;
				modelSelect.hidden = false;
				for (const p of profiles) {
					const opt = document.createElement('option');
					opt.value = p.id;
					opt.textContent = p.name + ' · ' + p.model;
					if (p.id === msg.activeId) { opt.selected = true; }
					modelSelect.appendChild(opt);

					const row = document.createElement('div');
					row.className = 'saved-item';
					const label = document.createElement('span');
					label.textContent = p.name + ' · ' + p.model;
					const del = document.createElement('button');
					del.textContent = 'Remove';
					del.addEventListener('click', () => vscode.postMessage({ type: 'removeModel', id: p.id }));
					row.appendChild(label);
					row.appendChild(del);
					savedList.appendChild(row);
				}
			}
		} else if (msg.type === 'modelAdded') {
			keyInput.value = '';
			addPanel.hidden = true;
		} else if (msg.type === 'openAddModal') {
			openAddPanel();
		} else if (msg.type === 'userMessage') {
			appendMsg('user', msg.text);
		} else if (msg.type === 'assistantMessage') {
			appendMsg('assistant', msg.text, msg.modelLabel);
		} else if (msg.type === 'error') {
			appendMsg('error', msg.text);
		} else if (msg.type === 'resetChat') {
			messagesEl.innerHTML = '<div class="empty"><h3>Ai Models</h3><div>New conversation started.</div></div>';
		} else if (msg.type === 'busy') {
			isBusy = !!msg.busy;
			sendBtn.textContent = isBusy ? 'Stop' : '↑';
		}
	});

	vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
	}
}

