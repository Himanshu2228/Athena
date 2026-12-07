/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { detectLocalModels, LocalModel } from './modelDetector.js';

interface ChatMessage {
	role: 'user' | 'assistant';
	content: string;
}

export function activate(context: vscode.ExtensionContext): void {
	const provider = new AthenaChatViewProvider();

	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider(AthenaChatViewProvider.viewType, provider, {
			webviewOptions: { retainContextWhenHidden: true },
		}),
		vscode.commands.registerCommand('athena.openChat', () => {
			vscode.commands.executeCommand('athena.chatView.focus');
		}),
		vscode.commands.registerCommand('athena.refreshLocalModels', () => {
			provider.refreshModels();
		})
	);

	// Open Athena Chat on the right side on startup
	void vscode.commands.executeCommand('athena.chatView.focus');
}

export function deactivate(): void { }

class AthenaChatViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'athena.chatView';

	private view?: vscode.WebviewView;
	private models: LocalModel[] = [];
	private abortController?: AbortController;

	public resolveWebviewView(webviewView: vscode.WebviewView): void {
		this.view = webviewView;
		webviewView.webview.options = { enableScripts: true };
		webviewView.webview.html = this.getHtml(webviewView.webview);

		webviewView.webview.onDidReceiveMessage(async message => {
			switch (message?.type) {
				case 'ready':
				case 'refreshModels':
					await this.refreshModels();
					break;
				case 'loadModel':
					await this.loadOllamaModel(message.modelName);
					break;
				case 'send':
					await this.handleSend(message.modelId, message.messages);
					break;
				case 'stop':
					this.abortController?.abort();
					break;
			}
		});
	}

	public async refreshModels(selectName?: string): Promise<void> {
		this.post({ type: 'modelsLoading', loading: true });
		this.models = await detectLocalModels();
		this.post({ type: 'models', models: this.models, selectName });
	}

	private async loadOllamaModel(rawName?: string): Promise<void> {
		const modelName = (rawName?.trim()) || await vscode.window.showInputBox({
			title: 'Load Ollama Model',
			prompt: 'Enter an Ollama model name to load (e.g. llama3.2, qwen2.5-coder:7b, mistral)',
			placeHolder: 'llama3.2',
		});
		if (!modelName) {
			return;
		}
		this.post({ type: 'status', text: `Loading Ollama model "${modelName}"...` });
		try {
			const res = await fetch('http://127.0.0.1:11434/api/generate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ model: modelName, prompt: '', keep_alive: '10m', stream: false }),
				signal: AbortSignal.timeout(30000),
			});
			if (!res.ok) {
				throw new Error(`Ollama returned HTTP ${res.status}. Make sure Ollama is running and "${modelName}" is pulled.`);
			}
			await this.refreshModels(modelName);
		} catch (err) {
			this.post({ type: 'error', message: (err as Error).message || `Failed to load "${modelName}" in Ollama.` });
		}
	}

	private post(payload: unknown): void {
		this.view?.webview.postMessage(payload);
	}

	private async handleSend(modelId: string, messages: ChatMessage[]): Promise<void> {
		const model = this.models.find(m => m.id === modelId);
		if (!model) {
			this.post({ type: 'error', message: 'Select a detected local AI model first.' });
			return;
		}
		if (model.status !== 'running' || !model.endpoint) {
			const hint = model.provider === 'ollama'
				? `Start Ollama and run: ollama run ${model.name}`
				: `Load "${model.name}" in a local server (e.g. LM Studio or llama.cpp) and click Refresh.`;
			this.post({ type: 'error', message: `${model.name} was found on disk (${model.providerLabel}), not running. ${hint}` });
			return;
		}

		this.abortController?.abort();
		this.abortController = new AbortController();

		try {
			if (model.provider === 'ollama') {
				await this.streamOllama(model.endpoint, model.name, messages, this.abortController.signal);
			} else {
				await this.streamOpenAI(model.endpoint, model.name, messages, this.abortController.signal);
			}
		} catch (err) {
			if ((err as Error).name !== 'AbortError') {
				this.post({ type: 'error', message: (err as Error).message || 'Request failed.' });
			}
		} finally {
			this.post({ type: 'done' });
		}
	}

	private async streamOllama(endpoint: string, model: string, messages: ChatMessage[], signal: AbortSignal): Promise<void> {
		const res = await fetch(`${endpoint}/api/chat`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ model, messages, stream: true }),
			signal,
		});
		if (!res.ok || !res.body) {
			throw new Error(`Ollama returned HTTP ${res.status}`);
		}
		await this.readLines(res.body, line => {
			const chunk = JSON.parse(line) as { message?: { content?: string } };
			if (chunk.message?.content) {
				this.post({ type: 'token', text: chunk.message.content });
			}
		});
	}

	private async streamOpenAI(endpoint: string, model: string, messages: ChatMessage[], signal: AbortSignal): Promise<void> {
		const res = await fetch(`${endpoint}/v1/chat/completions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ model, messages, stream: true }),
			signal,
		});
		if (!res.ok || !res.body) {
			throw new Error(`Local server returned HTTP ${res.status}`);
		}
		await this.readLines(res.body, line => {
			if (!line.startsWith('data:')) {
				return;
			}
			const data = line.slice(5).trim();
			if (!data || data === '[DONE]') {
				return;
			}
			const chunk = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
			const text = chunk.choices?.[0]?.delta?.content;
			if (text) {
				this.post({ type: 'token', text });
			}
		});
	}

	private async readLines(body: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
		const reader = body.getReader();
		const decoder = new TextDecoder();
		let buffer = '';
		while (true) {
			const { value, done } = await reader.read();
			if (done) {
				break;
			}
			buffer += decoder.decode(value, { stream: true });
			let idx: number;
			while ((idx = buffer.indexOf('\n')) >= 0) {
				const line = buffer.slice(0, idx).trim();
				buffer = buffer.slice(idx + 1);
				if (line) {
					try {
						onLine(line);
					} catch {
						// Ignore malformed partial JSON lines
					}
				}
			}
		}
	}

	private getHtml(webview: vscode.Webview): string {
		const nonce = crypto.randomBytes(16).toString('hex');
		return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
	* { box-sizing: border-box; }
	html, body {
		margin: 0; padding: 0; height: 100%; width: 100%;
		background: var(--vscode-sideBar-background);
		color: var(--vscode-foreground);
		font-family: var(--vscode-font-family);
		font-size: var(--vscode-font-size);
	}
	.root { display: flex; flex-direction: column; height: 100%; min-width: 0; }
	.header {
		display: flex; align-items: center; justify-content: space-between; gap: 6px;
		padding: 8px 10px; border-bottom: 1px solid var(--vscode-panel-border);
		flex-wrap: wrap;
	}
	.title { font-weight: 600; font-size: 12px; letter-spacing: 0.2px; }
	.actions { display: flex; gap: 4px; align-items: center; }
	button {
		background: var(--vscode-button-secondaryBackground);
		color: var(--vscode-button-secondaryForeground);
		border: 1px solid transparent; border-radius: 4px;
		padding: 4px 8px; font-size: 11px; cursor: pointer;
	}
	button:hover { background: var(--vscode-button-secondaryHoverBackground); }
	button.primary {
		background: var(--vscode-button-background);
		color: var(--vscode-button-foreground);
	}
	button.primary:hover { background: var(--vscode-button-hoverBackground); }
	button:disabled { opacity: 0.5; cursor: default; }
	.messages {
		flex: 1; overflow-y: auto; padding: 10px;
		display: flex; flex-direction: column; gap: 10px; min-height: 0;
	}
	.empty {
		margin: auto; text-align: center; opacity: 0.75; padding: 16px;
		max-width: 280px; line-height: 1.5; font-size: 12px;
	}
	.msg {
		padding: 8px 10px; border-radius: 6px; line-height: 1.45;
		white-space: pre-wrap; word-break: break-word; font-size: 12.5px;
	}
	.msg.user {
		align-self: flex-end; max-width: 90%;
		background: var(--vscode-button-background);
		color: var(--vscode-button-foreground);
	}
	.msg.assistant {
		align-self: stretch;
		background: var(--vscode-editor-background);
		border: 1px solid var(--vscode-panel-border);
	}
	.msg.error {
		align-self: stretch;
		background: var(--vscode-inputValidation-errorBackground);
		border: 1px solid var(--vscode-inputValidation-errorBorder);
	}
	.composer {
		border-top: 1px solid var(--vscode-panel-border);
		padding: 8px 10px; display: flex; flex-direction: column; gap: 6px;
	}
	.model-row { display: flex; gap: 6px; align-items: center; min-width: 0; }
	select {
		flex: 1; min-width: 0;
		background: var(--vscode-dropdown-background);
		color: var(--vscode-dropdown-foreground);
		border: 1px solid var(--vscode-dropdown-border);
		border-radius: 4px; padding: 4px 6px; font-size: 11px;
	}
	.input-row { display: flex; gap: 6px; align-items: flex-end; }
	textarea {
		flex: 1; min-width: 0; min-height: 54px; max-height: 160px; resize: vertical;
		background: var(--vscode-input-background);
		color: var(--vscode-input-foreground);
		border: 1px solid var(--vscode-input-border);
		border-radius: 4px; padding: 6px 8px;
		font-family: var(--vscode-font-family); font-size: 12px;
	}
	textarea:focus, select:focus { outline: 1px solid var(--vscode-focusBorder); }
	.status { font-size: 11px; opacity: 0.75; }
</style>
</head>
<body>
<div class="root">
	<div class="header">
		<span class="title">Athena Chat</span>
		<div class="actions">
			<button id="refreshBtn" title="Scan for local AI models">Scan Models</button>
			<button id="loadBtn" title="Load an Ollama model">Load Model</button>
			<button id="newBtn" title="Start a new chat">New</button>
		</div>
	</div>
	<div id="messages" class="messages">
		<div class="empty">Ask anything. Select a detected local AI model below (Ollama, LM Studio, llama.cpp, or local GGUF).</div>
	</div>
	<div class="composer">
		<div class="model-row">
			<select id="modelSelect" aria-label="Local AI Model"></select>
		</div>
		<div id="status" class="status">Scanning local models...</div>
		<div class="input-row">
			<textarea id="prompt" placeholder="Ask Athena... (Enter to send, Shift+Enter for newline)"></textarea>
			<button id="sendBtn" class="primary">Send</button>
		</div>
	</div>
</div>
<script nonce="${nonce}">
	const vscode = acquireVsCodeApi();
	const messagesEl = document.getElementById('messages');
	const modelSelect = document.getElementById('modelSelect');
	const statusEl = document.getElementById('status');
	const promptEl = document.getElementById('prompt');
	const sendBtn = document.getElementById('sendBtn');
	const refreshBtn = document.getElementById('refreshBtn');
	const loadBtn = document.getElementById('loadBtn');
	const newBtn = document.getElementById('newBtn');

	let history = [];
	let streaming = false;
	let activeAssistantEl = null;

	function renderMessages() {
		messagesEl.innerHTML = '';
		if (!history.length) {
			const empty = document.createElement('div');
			empty.className = 'empty';
			empty.textContent = 'Ask anything. Select a detected local AI model below (Ollama, LM Studio, llama.cpp, or local GGUF).';
			messagesEl.appendChild(empty);
			return;
		}
		for (const m of history) {
			const el = document.createElement('div');
			el.className = 'msg ' + m.role;
			el.textContent = m.content;
			messagesEl.appendChild(el);
		}
		messagesEl.scrollTop = messagesEl.scrollHeight;
	}

	function setStreaming(active) {
		streaming = active;
		sendBtn.textContent = active ? 'Stop' : 'Send';
	}

	function sendPrompt() {
		if (streaming) {
			vscode.postMessage({ type: 'stop' });
			return;
		}
		const text = promptEl.value.trim();
		if (!text) return;
		promptEl.value = '';
		history.push({ role: 'user', content: text });
		history.push({ role: 'assistant', content: '' });
		renderMessages();
		activeAssistantEl = messagesEl.lastElementChild;
		setStreaming(true);
		vscode.postMessage({
			type: 'send',
			modelId: modelSelect.value,
			messages: history.slice(0, -1)
		});
	}

	sendBtn.addEventListener('click', sendPrompt);
	refreshBtn.addEventListener('click', () => vscode.postMessage({ type: 'refreshModels' }));
	loadBtn.addEventListener('click', () => vscode.postMessage({ type: 'loadModel' }));
	newBtn.addEventListener('click', () => {
		if (streaming) vscode.postMessage({ type: 'stop' });
		history = [];
		activeAssistantEl = null;
		setStreaming(false);
		renderMessages();
	});
	promptEl.addEventListener('keydown', e => {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			sendPrompt();
		}
	});

	window.addEventListener('message', ({ data }) => {
		if (data.type === 'status') {
			statusEl.textContent = data.text;
		} else if (data.type === 'modelsLoading') {
			statusEl.textContent = 'Scanning local models...';
			refreshBtn.disabled = true;
		} else if (data.type === 'models') {
			refreshBtn.disabled = false;
			const prev = modelSelect.value;
			modelSelect.innerHTML = '';
			if (!data.models.length) {
				const opt = document.createElement('option');
				opt.value = '';
				opt.textContent = 'No local models detected';
				modelSelect.appendChild(opt);
				statusEl.textContent = 'Click Scan Models or Load Model to use Ollama / local AI.';
				return;
			}
			let runningCount = 0;
			for (const m of data.models) {
				if (m.status === 'running') runningCount++;
				const opt = document.createElement('option');
				opt.value = m.id;
				const badge = m.status === 'running' ? '● ' : '○ ';
				const size = m.sizeLabel ? ' · ' + m.sizeLabel : '';
				opt.textContent = badge + m.name + ' (' + m.providerLabel + size + ')';
				modelSelect.appendChild(opt);
			}
			if (data.selectName) {
				const match = data.models.find(m => m.name === data.selectName || m.name.startsWith(data.selectName + ':'));
				if (match) modelSelect.value = match.id;
			} else if (prev && [...modelSelect.options].some(o => o.value === prev)) {
				modelSelect.value = prev;
			}
			statusEl.textContent = data.models.length + ' local model(s) detected (' + runningCount + ' running)';
		} else if (data.type === 'token' && activeAssistantEl) {
			history[history.length - 1].content += data.text;
			activeAssistantEl.textContent = history[history.length - 1].content;
			messagesEl.scrollTop = messagesEl.scrollHeight;
		} else if (data.type === 'error') {
			if (history.length && history[history.length - 1].role === 'assistant' && !history[history.length - 1].content) {
				history.pop();
			}
			history.push({ role: 'error', content: data.message });
			renderMessages();
			setStreaming(false);
		} else if (data.type === 'done') {
			setStreaming(false);
		}
	});

	vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
	}
}

