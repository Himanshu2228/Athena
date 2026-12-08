/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	AGENT_TOOLS_SCHEMA,
	AgentToolName,
	buildModelConversation,
	describeToolAction,
	executeToolCall,
	getAgentSystemPrompt,
	getCommandDirCandidate,
	ParsedToolCall,
	parseTextToolCalls,
	requiresPermission,
	resolveDevicePath,
	stripToolMarkup,
} from './agentTools.js';
import { appendAthenaLog, getWindowsDesktopDir } from './athenaLogger.js';
import { detectLocalModels, LocalModel } from './modelDetector.js';
import { AthenaPreviewManager, findDefaultPreviewFile } from './previewPanel.js';

interface ChatMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string;
	tool_name?: string;
	tool_call_id?: string;
	tool_calls?: Array<{ id?: string; type: 'function'; function: { name: string; arguments: Record<string, unknown> | string } }>;
}

interface PermissionDecision {
	allow: boolean;
	alwaysAllow?: boolean;
	note?: string;
}

const MAX_AGENT_STEPS = 30;

export function activate(context: vscode.ExtensionContext): void {
	const previewManager = new AthenaPreviewManager();
	const provider = new AthenaChatViewProvider(context, previewManager);

	const previewStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	previewStatus.text = '$(open-preview) Preview';
	previewStatus.tooltip = 'Open Athena In-IDE Live Preview (no localhost required)';
	previewStatus.command = 'athena.previewApp';
	previewStatus.show();

	context.subscriptions.push(
		previewManager,
		previewStatus,
		vscode.workspace.onDidSaveTextDocument(() => previewManager.refreshIfActive()),
		vscode.workspace.onDidChangeWorkspaceFolders(() => {
			void provider.onProjectChanged();
		}),
		vscode.window.registerWebviewViewProvider(AthenaChatViewProvider.viewType, provider, {
			webviewOptions: { retainContextWhenHidden: true },
		}),
		vscode.commands.registerCommand('athena.openChat', () => {
			vscode.commands.executeCommand('athena.chatView.focus');
		}),
		vscode.commands.registerCommand('athena.sendPrompt', async (prompt: string) => {
			return provider.submitExternalPrompt(prompt);
		}),
		vscode.commands.registerCommand('athena.refreshLocalModels', () => {
			provider.refreshModels();
		}),
		vscode.commands.registerCommand('athena.previewApp', (uri?: vscode.Uri) => {
			provider.openPreviewFromCommand(uri?.fsPath);
		}),
	);

	// Open Athena Chat on the right side on startup (and after layout restore settles)
	void vscode.commands.executeCommand('athena.chatView.focus');
	const focusTimer = setTimeout(() => {
		void vscode.commands.executeCommand('athena.chatView.focus');
	}, 1200);
	context.subscriptions.push({ dispose: () => clearTimeout(focusTimer) });
}

export function deactivate(): void { }

class AthenaChatViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'athena.chatView';

	private view?: vscode.WebviewView;
	private webviewReady = false;
	private pendingExternalPrompts: Array<{ prompt: string; resolve: (res: { ok: boolean; summary: string }) => void }> = [];
	private selectedModelId = '';
	private models: LocalModel[] = [];
	private abortController?: AbortController;
	private ollamaStartPromise?: Promise<boolean>;
	private autoStartedOllamaOnce = false;
	private permissionMode: 'ask' | 'auto' = 'ask';
	private pendingPermission?: { id: string; resolve: (decision: PermissionDecision) => void };
	private readonly toolsUnsupportedModels = new Set<string>();
	private activeWorkingDir?: string;
	private lastUiHistory: Array<{ role: string; content: string }> = [];

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly previewManager: AthenaPreviewManager,
	) { }

	public openPreviewFromCommand(filePath?: string): void {
		const desktopDir = getWindowsDesktopDir();
		const baseDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? this.activeWorkingDir ?? desktopDir;
		const target = filePath && fs.existsSync(filePath) ? filePath : findDefaultPreviewFile(baseDir);
		if (!target) {
			void vscode.window.showInformationMessage('No HTML file found to preview yet. Ask Athena to build a webpage first.');
			return;
		}
		this.previewManager.showFile(target, undefined, baseDir);
	}

	private getProjectRoot(): string | undefined {
		return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
	}

	private getProjectHistoryKey(): string | undefined {
		const root = this.getProjectRoot();
		return root ? `athena.chat.history:${path.normalize(root).toLowerCase()}` : undefined;
	}

	private loadProjectHistory(): Array<{ role: string; content: string }> {
		const key = this.getProjectHistoryKey();
		if (!key) {
			return [];
		}
		const saved = this.context.workspaceState.get<Array<{ role: string; content: string }>>(key);
		return Array.isArray(saved) ? saved : [];
	}

	private async saveProjectHistory(history: Array<{ role: string; content: string }>): Promise<void> {
		this.lastUiHistory = history;
		const key = this.getProjectHistoryKey();
		if (key) {
			await this.context.workspaceState.update(key, history.slice(-60));
		}
	}

	private postProjectContext(): void {
		const root = this.getProjectRoot();
		this.post({
			type: 'projectContext',
			projectName: root ? path.basename(root) : 'No project open',
			projectPath: root ?? '',
		});
	}

	public async onProjectChanged(): Promise<void> {
		this.abortController?.abort();
		if (this.pendingPermission) {
			const resolve = this.pendingPermission.resolve;
			this.pendingPermission = undefined;
			resolve({ allow: false, note: 'Project changed.' });
		}
		this.activeWorkingDir = this.getProjectRoot();
		this.lastUiHistory = this.loadProjectHistory();
		this.postProjectContext();
		this.post({ type: 'restoreHistory', history: this.lastUiHistory });
	}

	public resolveWebviewView(webviewView: vscode.WebviewView): void {
		this.view = webviewView;
		this.webviewReady = false;
		webviewView.webview.options = { enableScripts: true };
		webviewView.webview.html = this.getHtml(webviewView.webview);

		webviewView.webview.onDidReceiveMessage(async message => {
			switch (message?.type) {
				case 'ready': {
					this.webviewReady = true;
					this.activeWorkingDir = this.getProjectRoot();
					this.lastUiHistory = this.loadProjectHistory();
					this.postProjectContext();
					this.post({ type: 'restoreHistory', history: this.lastUiHistory });
					this.post({ type: 'permissionMode', mode: this.permissionMode });
					await this.refreshModels();
					await this.flushPendingExternalPrompts();
					break;
				}
				case 'syncHistory':
					if (Array.isArray(message.history)) {
						await this.saveProjectHistory(message.history);
					}
					break;
				case 'clearHistory':
					await this.saveProjectHistory([]);
					break;
				case 'refreshModels':
					await this.refreshModels();
					break;
				case 'selectModel':
					this.selectedModelId = typeof message.modelId === 'string' ? message.modelId : '';
					break;
				case 'setPermissionMode':
					this.permissionMode = message.mode === 'auto' ? 'auto' : 'ask';
					this.post({ type: 'permissionMode', mode: this.permissionMode });
					break;
				case 'permissionResponse': {
					if (this.pendingPermission && this.pendingPermission.id === message.id) {
						const resolve = this.pendingPermission.resolve;
						this.pendingPermission = undefined;
						resolve({
							allow: Boolean(message.allow),
							alwaysAllow: Boolean(message.alwaysAllow),
							note: typeof message.note === 'string' ? message.note.trim() : undefined,
						});
					}
					break;
				}
				case 'loadModel':
					await this.loadOllamaModel(message.modelName);
					break;
				case 'previewApp':
					this.openPreviewFromCommand();
					break;
				case 'send':
					await this.handleSend(message.modelId, message.messages);
					break;
				case 'stop':
					this.abortController?.abort();
					if (this.pendingPermission) {
						const resolve = this.pendingPermission.resolve;
						this.pendingPermission = undefined;
						resolve({ allow: false, note: 'Stopped by user.' });
					}
					break;
			}
		});
	}

	public async submitExternalPrompt(rawPrompt: string): Promise<{ ok: boolean; summary: string }> {
		const prompt = typeof rawPrompt === 'string' ? rawPrompt.trim() : '';
		if (!prompt) {
			await vscode.commands.executeCommand('athena.chatView.focus');
			return { ok: false, summary: 'Empty prompt' };
		}
		await vscode.commands.executeCommand('athena.chatView.focus');
		if (!this.webviewReady || !this.view) {
			return new Promise(resolve => {
				this.pendingExternalPrompts.push({ prompt, resolve });
			});
		}
		return this.runExternalPrompt(prompt);
	}

	private async flushPendingExternalPrompts(): Promise<void> {
		while (this.pendingExternalPrompts.length > 0 && this.webviewReady) {
			const next = this.pendingExternalPrompts.shift()!;
			const res = await this.runExternalPrompt(next.prompt);
			next.resolve(res);
		}
	}

	private async runExternalPrompt(prompt: string): Promise<{ ok: boolean; summary: string }> {
		if (this.models.length === 0) {
			await this.refreshModels();
		}
		const target = this.models.find(m => m.id === this.selectedModelId)
			?? this.models.find(m => m.status === 'running')
			?? this.models.find(m => m.provider === 'ollama');
		if (!target) {
			const msg = 'No local AI model found. Start Ollama or LM Studio and click Scan Models.';
			this.post({ type: 'externalTurn', prompt, error: msg });
			return { ok: false, summary: msg };
		}
		this.selectedModelId = target.id;
		this.post({ type: 'externalUserPrompt', prompt, modelId: target.id });
		const reply = await this.handleSend(target.id, [{ role: 'user', content: prompt }]);
		return reply;
	}

	public async refreshModels(selectName?: string): Promise<void> {
		this.post({ type: 'modelsLoading', loading: true });
		this.models = await detectLocalModels();
		if (
			!this.autoStartedOllamaOnce &&
			!this.models.some(m => m.provider === 'ollama' && m.status === 'running') &&
			this.models.some(m => m.provider === 'ollama')
		) {
			this.autoStartedOllamaOnce = true;
			const started = await this.ensureOllamaRunning();
			if (started) {
				this.models = await detectLocalModels();
			}
		}
		this.post({ type: 'models', models: this.models, selectName });
	}

	private async probeOllamaTags(timeoutMs = 2500): Promise<boolean> {
		try {
			const probe = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(timeoutMs) });
			return probe.ok;
		} catch {
			return false;
		}
	}

	private ensureOllamaRunning(): Promise<boolean> {
		if (this.ollamaStartPromise) {
			return this.ollamaStartPromise;
		}
		this.ollamaStartPromise = (async () => {
			if (await this.probeOllamaTags(2500)) {
				return true;
			}
			try {
				if (process.platform === 'win32') {
					// Without detached: true, libuv uses CREATE_NO_WINDOW cleanly (no console flash) and binds :11434 fast.
					const child = spawn('ollama', ['serve'], { stdio: 'ignore', windowsHide: true });
					child.unref();
				} else {
					const child = spawn('ollama', ['serve'], { detached: true, stdio: 'ignore' });
					child.unref();
				}
			} catch {
				return false;
			}
			for (let i = 0; i < 24; i++) {
				await new Promise(r => setTimeout(r, 500));
				if (await this.probeOllamaTags(1200)) {
					return true;
				}
			}
			return false;
		})().finally(() => {
			this.ollamaStartPromise = undefined;
		});
		return this.ollamaStartPromise;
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
		this.post({ type: 'status', text: `Starting Ollama & loading "${modelName}"...` });
		try {
			await this.ensureOllamaRunning();
			const res = await fetch('http://127.0.0.1:11434/api/generate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ model: modelName, prompt: '', keep_alive: '10m', stream: false }),
				signal: AbortSignal.timeout(30000),
			});
			if (!res.ok) {
				throw new Error(`Ollama returned HTTP ${res.status}. Make sure Ollama is installed and "${modelName}" is pulled.`);
			}
			await this.refreshModels(modelName);
		} catch (err) {
			this.post({ type: 'error', message: (err as Error).message || `Failed to load "${modelName}" in Ollama.` });
		}
	}

	private post(payload: unknown): void {
		this.view?.webview.postMessage(payload);
	}

	private async handleSend(modelId: string, messages: ChatMessage[]): Promise<{ ok: boolean; summary: string }> {
		const latestUser = [...messages].reverse().find(m => m.role === 'user')?.content;
		if (latestUser) {
			appendAthenaLog('User', latestUser);
		}
		await this.saveProjectHistory(
			messages.filter(m => m.role === 'user' || m.role === 'assistant').map(m => ({ role: m.role, content: m.content })),
		);
		let model = this.models.find(m => m.id === modelId);
		if (!model) {
			const msg = 'Select a detected local AI model first.';
			appendAthenaLog('Athena', `[ERROR] ${msg}`);
			this.post({ type: 'error', message: msg });
			return { ok: false, summary: msg };
		}
		if (model.status !== 'running' || !model.endpoint) {
			if (model.provider === 'ollama') {
				this.post({ type: 'status', text: `Starting Ollama for ${model.name}...` });
				const started = await this.ensureOllamaRunning();
				if (started) {
					model = { ...model, status: 'running', endpoint: 'http://127.0.0.1:11434' };
					await this.refreshModels(model.name);
				}
			}
		}
		if (model.status !== 'running' || !model.endpoint) {
			const hint = model.provider === 'ollama'
				? `Start Ollama and run: ollama run ${model.name}`
				: `Load "${model.name}" in a local server (e.g. LM Studio or llama.cpp) and click Refresh.`;
			const msg = `${model.name} was found on disk (${model.providerLabel}), not running. ${hint}`;
			appendAthenaLog('Athena', `[ERROR] ${msg}`);
			this.post({ type: 'error', message: msg });
			return { ok: false, summary: msg };
		}

		this.abortController?.abort();
		this.abortController = new AbortController();
		const signal = this.abortController.signal;
		const desktopDir = getWindowsDesktopDir();
		let projectRoot = this.getProjectRoot();
		let baseDir = projectRoot ?? this.activeWorkingDir ?? desktopDir;
		const conversation: ChatMessage[] = buildModelConversation(baseDir, desktopDir, Boolean(projectRoot), messages);

		let lastReply = '';
		let emptyRetries = 0;
		try {
			for (let step = 0; step < MAX_AGENT_STEPS; step++) {
				if (signal.aborted) {
					break;
				}
				const turn = model.provider === 'ollama'
					? await this.runOllamaTurn(model, conversation, signal)
					: await this.runOpenAITurn(model.id, model.endpoint, model.name, conversation, signal);
				const cleanReply = stripToolMarkup(turn.content);
				if (cleanReply) {
					lastReply = cleanReply;
				}
				const toolCalls = turn.toolCalls.length > 0 ? turn.toolCalls : parseTextToolCalls(turn.content);
				if (toolCalls.length === 0) {
					if (!cleanReply && emptyRetries < 1) {
						emptyRetries++;
						this.post({ type: 'nextAssistantTurn' });
						continue;
					}
					if (cleanReply) {
						appendAthenaLog('Athena', cleanReply);
					}
					break;
				}
				if (cleanReply) {
					appendAthenaLog('Athena', cleanReply);
				}

				conversation.push({
					role: 'assistant',
					content: turn.content,
					...(turn.toolCalls.length > 0 ? {
						tool_calls: turn.toolCalls.map(tc => ({
							id: tc.id,
							type: 'function' as const,
							function: {
								name: tc.name,
								arguments: model!.provider === 'ollama' ? tc.args : JSON.stringify(tc.args),
							},
						})),
					} : {}),
				});

				for (const tc of toolCalls) {
					if (signal.aborted) {
						break;
					}
					const desc = describeToolAction(tc.name, tc.args, baseDir);
					if (requiresPermission(tc.name, tc.args, baseDir, this.permissionMode)) {
						appendAthenaLog('Athena', `[PERMISSION ASK] ${desc.summary} | ${desc.detail}`);
						const decision = await this.requestPermission(tc.name, desc.summary, desc.detail, signal);
						if (decision.alwaysAllow) {
							this.permissionMode = 'auto';
							this.post({ type: 'permissionMode', mode: 'auto' });
						}
						appendAthenaLog('Athena', `[PERMISSION] ${decision.allow ? (decision.alwaysAllow ? 'FULL_CONTROL' : 'ALLOWED') : 'DENIED'}${decision.note ? ` | note=${decision.note}` : ''}`);
						if (!decision.allow) {
							const denyMsg = `Permission denied by user for ${tc.name}.${decision.note ? ` User instruction: ${decision.note}` : ''}`;
							this.post({ type: 'toolStep', text: `Denied: ${desc.summary}`, error: true });
							conversation.push({ role: 'tool', tool_name: tc.name, tool_call_id: tc.id, content: denyMsg });
							continue;
						}
					}

					const dirCandidate = tc.name === 'create_dir'
						? resolveDevicePath(tc.args.path, baseDir)
						: tc.name === 'run_command' && typeof tc.args.command === 'string'
							? getCommandDirCandidate(tc.args.command, resolveDevicePath(tc.args.cwd, baseDir))
							: undefined;
					const existedBefore = Boolean(dirCandidate && fs.existsSync(dirCandidate));

					this.post({ type: 'toolStep', text: `${desc.summary}...` });
					let result: string;
					if (tc.name === 'preview_app') {
						const title = typeof tc.args.title === 'string' && tc.args.title.trim() ? tc.args.title.trim() : undefined;
						if (typeof tc.args.html === 'string' && tc.args.html.trim()) {
							result = this.previewManager.showHtml(tc.args.html, title ?? 'Athena Preview', baseDir);
						} else {
							const candidate = tc.args.path ? resolveDevicePath(tc.args.path, baseDir) : findDefaultPreviewFile(baseDir);
							if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
								result = this.previewManager.showFile(candidate, title, baseDir);
							} else {
								const wsListing = await executeToolCall('list_dir', { path: '.' }, baseDir, signal);
								result = `Error: no HTML file found to preview at ${candidate ?? baseDir}. Actual Workspace contents:\n${wsListing}\nCreate a real HTML file with write_file (or pass inline html) and call preview_app again.`;
							}
						}
					} else {
						result = await executeToolCall(tc.name, tc.args, baseDir, signal);
					}
					const failed = /^(?:Error|Failed to spawn)|STDERR:|Exit code: [1-9]/m.test(result);
					appendAthenaLog('Athena', `[TOOL ${tc.name}] args=${JSON.stringify(tc.args)} | ${failed ? 'ERROR' : 'OK'}: ${result}`);
					if (failed) {
						const errSnippet = result.split('\n').slice(0, 3).join(' | ').slice(0, 180);
						this.post({ type: 'toolStep', text: `Error (${desc.summary}): ${errSnippet}`, error: true });
					} else if ((tc.name === 'write_file' || tc.name === 'edit_file') && tc.args.path) {
						const writtenPath = resolveDevicePath(tc.args.path, baseDir);
						if (fs.existsSync(writtenPath)) {
							void vscode.window.showTextDocument(vscode.Uri.file(writtenPath), { preview: false, preserveFocus: true });
							this.previewManager.refreshIfActive();
						}
					}
					if (!failed && dirCandidate && !existedBefore && fs.existsSync(dirCandidate) && fs.statSync(dirCandidate).isDirectory()) {
						this.promptOpenCreatedFolder(dirCandidate);
					}
					conversation.push({ role: 'tool', tool_name: tc.name, tool_call_id: tc.id, content: result });
				}

				// Keep working directory synced if user accepted opening the created folder mid-session.
				projectRoot = this.getProjectRoot();
				const currentDir = projectRoot ?? this.activeWorkingDir ?? desktopDir;
				if (currentDir !== baseDir) {
					baseDir = currentDir;
					conversation[0] = { role: 'system', content: getAgentSystemPrompt(baseDir, desktopDir, Boolean(projectRoot)) };
				}
				this.post({ type: 'nextAssistantTurn' });
			}
			return { ok: true, summary: lastReply };
		} catch (err) {
			const msg = (err as Error).message || 'Request failed.';
			appendAthenaLog('Athena', `[ERROR] ${msg}`);
			if ((err as Error).name !== 'AbortError') {
				this.post({ type: 'error', message: msg });
			}
			return { ok: false, summary: msg };
		} finally {
			this.post({ type: 'done' });
			const running = this.models.filter(m => m.status === 'running').length;
			this.post({ type: 'status', text: `${this.models.length} local model(s) detected (${running} running)` });
		}
	}

	private promptOpenCreatedFolder(folderPath: string): void {
		const folderName = path.basename(folderPath) || folderPath;
		appendAthenaLog('Athena', `[PROMPT] Ask user to open folder ${folderPath}`);
		void vscode.window.showInformationMessage(
			`Folder "${folderName}" created. Do you want to open the folder?`,
			'Yes',
			'No',
		).then(async choice => {
			if (choice !== 'Yes') {
				return;
			}
			appendAthenaLog('Athena', `[WORKSPACE] User clicked Yes -> opening ${folderPath}`);
			await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(folderPath), { forceReuseWindow: true });
		});
	}

	private requestPermission(tool: AgentToolName, summary: string, detail: string, signal: AbortSignal): Promise<PermissionDecision> {
		return new Promise(resolve => {
			const id = crypto.randomBytes(6).toString('hex');
			const onAbort = () => {
				if (this.pendingPermission?.id === id) {
					this.pendingPermission = undefined;
					resolve({ allow: false, note: 'Aborted' });
				}
			};
			signal.addEventListener('abort', onAbort, { once: true });
			this.pendingPermission = {
				id,
				resolve: decision => {
					signal.removeEventListener('abort', onAbort);
					resolve(decision);
				},
			};
			this.post({ type: 'permissionRequest', id, tool, summary, detail });
		});
	}

	private async runOllamaTurn(
		modelObj: LocalModel,
		messages: ChatMessage[],
		signal: AbortSignal,
	): Promise<{ content: string; toolCalls: ParsedToolCall[] }> {
		const { id: modelId, endpoint, name: model } = modelObj;
		const gb = /GB/i.test(modelObj.sizeLabel ?? '') ? parseFloat(modelObj.sizeLabel ?? '') : 0;
		const opts = {
			...(gb > 0 && gb < 3.5 ? { num_ctx: 8192 } : {}),
			repeat_penalty: 1.12,
			num_predict: 2048,
		};
		const useNativeTools = !this.toolsUnsupportedModels.has(modelId);
		const body = useNativeTools
			? { model, messages, tools: AGENT_TOOLS_SCHEMA, options: opts, stream: true }
			: { model, messages, options: opts, stream: true };
		this.post({ type: 'status', text: `Thinking (${model})...` });

		let res = await fetch(`${endpoint}/api/chat`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal,
		});
		if (!res.ok && useNativeTools && res.status === 400) {
			const errText = await res.text().catch(() => '');
			if (/support tools|tool/i.test(errText)) {
				this.toolsUnsupportedModels.add(modelId);
				res = await fetch(`${endpoint}/api/chat`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ model, messages, options: opts, stream: true }),
					signal,
				});
			}
		}
		if (!res.ok || !res.body) {
			throw new Error(`Ollama returned HTTP ${res.status}`);
		}
		let content = '';
		const toolCalls: ParsedToolCall[] = [];
		await this.readLines(res.body, line => {
			const chunk = JSON.parse(line) as {
				message?: {
					content?: string;
					tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: Record<string, unknown> | string } }>;
				};
			};
			if (chunk.message?.content) {
				content += chunk.message.content;
				const visible = stripToolMarkup(content);
				this.post({ type: 'replaceAssistantText', text: visible });
				if (content.length > visible.length + 10) {
					this.post({ type: 'status', text: `Writing tool action (${model})...` });
				}
			}
			if (Array.isArray(chunk.message?.tool_calls)) {
				for (const tc of chunk.message.tool_calls) {
					const name = tc.function?.name as AgentToolName | undefined;
					if (!name) {
						continue;
					}
					let args: Record<string, unknown> = {};
					if (typeof tc.function?.arguments === 'string') {
						try {
							args = JSON.parse(tc.function.arguments) as Record<string, unknown>;
						} catch {
							args = {};
						}
					} else if (tc.function?.arguments && typeof tc.function.arguments === 'object') {
						args = tc.function.arguments;
					}
					toolCalls.push({ id: tc.id || `tc-${toolCalls.length + 1}`, name, args });
					this.post({ type: 'status', text: `Preparing ${name}...` });
				}
			}
		});
		return { content, toolCalls };
	}

	private async runOpenAITurn(
		modelId: string,
		endpoint: string,
		model: string,
		messages: ChatMessage[],
		signal: AbortSignal,
	): Promise<{ content: string; toolCalls: ParsedToolCall[] }> {
		const useNativeTools = !this.toolsUnsupportedModels.has(modelId);
		let res = await fetch(`${endpoint}/v1/chat/completions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(useNativeTools ? { model, messages, tools: AGENT_TOOLS_SCHEMA, stream: true } : { model, messages, stream: true }),
			signal,
		});
		if (!res.ok && useNativeTools && res.status === 400) {
			this.toolsUnsupportedModels.add(modelId);
			res = await fetch(`${endpoint}/v1/chat/completions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ model, messages, stream: true }),
				signal,
			});
		}
		if (!res.ok || !res.body) {
			throw new Error(`Local server returned HTTP ${res.status}`);
		}
		let content = '';
		const tcMap = new Map<number, { id: string; name: string; argStr: string }>();
		await this.readLines(res.body, line => {
			if (!line.startsWith('data:')) {
				return;
			}
			const data = line.slice(5).trim();
			if (!data || data === '[DONE]') {
				return;
			}
			const chunk = JSON.parse(data) as {
				choices?: Array<{
					delta?: {
						content?: string;
						tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
					};
				}>;
			};
			const delta = chunk.choices?.[0]?.delta;
			if (delta?.content) {
				content += delta.content;
				this.post({ type: 'replaceAssistantText', text: stripToolMarkup(content) });
			}
			if (Array.isArray(delta?.tool_calls)) {
				for (const tc of delta.tool_calls) {
					const idx = tc.index ?? 0;
					const entry = tcMap.get(idx) ?? { id: tc.id || `oai-${idx}`, name: '', argStr: '' };
					if (tc.id) entry.id = tc.id;
					if (tc.function?.name) entry.name += tc.function.name;
					if (tc.function?.arguments) entry.argStr += tc.function.arguments;
					tcMap.set(idx, entry);
				}
			}
		});
		const toolCalls: ParsedToolCall[] = [];
		for (const entry of tcMap.values()) {
			if (!entry.name) continue;
			let args: Record<string, unknown> = {};
			try {
				args = JSON.parse(entry.argStr || '{}') as Record<string, unknown>;
			} catch {
				args = {};
			}
			toolCalls.push({ id: entry.id, name: entry.name as AgentToolName, args });
		}
		return { content, toolCalls };
	}

	private async readLines(body: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
		const reader = body.getReader();
		const decoder = new TextDecoder();
		let buffer = '';
		while (true) {
			const { value, done } = await reader.read();
			if (done) {
				const rem = buffer.trim();
				if (rem) {
					try {
						onLine(rem);
					} catch {
						// Ignore malformed trailing line
					}
				}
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
	.project-badge {
		font-size: 10.5px; opacity: 0.8; padding: 2px 6px; border-radius: 999px;
		background: var(--vscode-badge-background, rgba(128, 128, 128, 0.2));
		color: var(--vscode-badge-foreground, inherit);
		max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
	}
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
		scrollbar-width: thin;
		scrollbar-color: var(--vscode-scrollbarSlider-background, rgba(121, 121, 121, 0.4)) transparent;
	}
	*::-webkit-scrollbar { width: 6px; height: 6px; }
	*::-webkit-scrollbar-track { background: transparent; }
	*::-webkit-scrollbar-thumb {
		background: var(--vscode-scrollbarSlider-background, rgba(121, 121, 121, 0.4));
		border-radius: 999px;
	}
	*::-webkit-scrollbar-thumb:hover {
		background: var(--vscode-scrollbarSlider-hoverBackground, rgba(100, 100, 100, 0.65));
	}
	*::-webkit-scrollbar-thumb:active {
		background: var(--vscode-scrollbarSlider-activeBackground, rgba(191, 191, 191, 0.5));
	}
	input[type="range"] { accent-color: var(--vscode-button-background, #0078d4); }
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
	.tool-step {
		font-size: 11px; opacity: 0.85; padding: 3px 8px; border-radius: 4px;
		background: rgba(56, 189, 248, 0.08); border-left: 2px solid #38bdf8;
	}
	.tool-step.error {
		background: rgba(248, 81, 73, 0.14); border-left-color: #f85149; color: #fca5a5;
	}
	.perm-card {
		padding: 8px 10px; border-radius: 6px; display: flex; flex-direction: column; gap: 6px;
		background: rgba(234, 179, 8, 0.10); border: 1px solid rgba(234, 179, 8, 0.40); font-size: 11.5px;
	}
	.perm-detail {
		font-family: var(--vscode-editor-font-family, monospace); font-size: 11px;
		white-space: pre-wrap; word-break: break-word; opacity: 0.9;
		background: rgba(0, 0, 0, 0.25); padding: 5px 7px; border-radius: 4px;
	}
	.perm-actions { display: flex; gap: 5px; flex-wrap: wrap; }
	.perm-note {
		width: 100%; padding: 4px 6px; font-size: 11px; border-radius: 4px;
		background: var(--vscode-input-background); color: var(--vscode-input-foreground);
		border: 1px solid var(--vscode-input-border);
	}
	.perm-btn-active { background: rgba(46, 160, 67, 0.25); border-color: rgba(46, 160, 67, 0.6); }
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
		<span id="projectBadge" class="project-badge" title="Active project scope">No project open</span>
		<div class="actions">
			<button id="permBtn" title="Toggle between Ask for edits/commands vs Full Control">Control: Ask</button>
			<button id="previewBtn" title="Open in-IDE HTML preview (no localhost required)">Preview</button>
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
	const previewBtn = document.getElementById('previewBtn');
	const permBtn = document.getElementById('permBtn');
	const loadBtn = document.getElementById('loadBtn');
	const newBtn = document.getElementById('newBtn');
	const projectBadge = document.getElementById('projectBadge');

	let history = [];
	let streaming = false;
	let activeAssistantEl = null;
	let permissionMode = 'ask';

	function renderMessages() {
		messagesEl.innerHTML = '';
		if (!history.length) {
			const empty = document.createElement('div');
			empty.className = 'empty';
			empty.textContent = 'Ask anything. Every local model can read, edit, create files & run commands (Ask or Full Control).';
			messagesEl.appendChild(empty);
			return;
		}
		for (const m of history) {
			if (m.role === 'assistant' && !m.content) continue;
			const el = document.createElement('div');
			el.className = m.role === 'tool' ? 'tool-step' : ('msg ' + m.role);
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
		const priorMessages = history.filter(m => m.role === 'user' || m.role === 'assistant').map(m => ({ role: m.role, content: m.content }));
		history.push({ role: 'user', content: text });
		history.push({ role: 'assistant', content: '' });
		renderMessages();
		const bubble = document.createElement('div');
		bubble.className = 'msg assistant';
		bubble.style.display = 'none';
		messagesEl.appendChild(bubble);
		activeAssistantEl = bubble;
		setStreaming(true);
		vscode.postMessage({
			type: 'send',
			modelId: modelSelect.value,
			messages: [...priorMessages, { role: 'user', content: text }]
		});
	}

	sendBtn.addEventListener('click', sendPrompt);
	modelSelect.addEventListener('change', () => vscode.postMessage({ type: 'selectModel', modelId: modelSelect.value }));
	permBtn.addEventListener('click', () => {
		const next = permissionMode === 'auto' ? 'ask' : 'auto';
		vscode.postMessage({ type: 'setPermissionMode', mode: next });
	});
	refreshBtn.addEventListener('click', () => vscode.postMessage({ type: 'refreshModels' }));
	previewBtn.addEventListener('click', () => vscode.postMessage({ type: 'previewApp' }));
	loadBtn.addEventListener('click', () => vscode.postMessage({ type: 'loadModel' }));
	newBtn.addEventListener('click', () => {
		if (streaming) vscode.postMessage({ type: 'stop' });
		history = [];
		activeAssistantEl = null;
		setStreaming(false);
		renderMessages();
		vscode.postMessage({ type: 'clearHistory' });
	});
	promptEl.addEventListener('keydown', e => {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			sendPrompt();
		}
	});

	window.addEventListener('message', ({ data }) => {
		if (data.type === 'projectContext') {
			projectBadge.textContent = data.projectName || 'No project open';
			projectBadge.title = data.projectPath || 'No project folder open';
		} else if (data.type === 'restoreHistory' && Array.isArray(data.history)) {
			history = data.history;
			if (data.selectModelId) {
				window.__athenaRestoreModelId = data.selectModelId;
			}
			renderMessages();
		} else if (data.type === 'permissionMode') {
			permissionMode = data.mode === 'auto' ? 'auto' : 'ask';
			permBtn.textContent = permissionMode === 'auto' ? 'Control: Full' : 'Control: Ask';
			permBtn.classList.toggle('perm-btn-active', permissionMode === 'auto');
		} else if (data.type === 'status') {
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
			} else if (window.__athenaRestoreModelId && [...modelSelect.options].some(o => o.value === window.__athenaRestoreModelId)) {
				modelSelect.value = window.__athenaRestoreModelId;
				window.__athenaRestoreModelId = '';
			} else if (prev && [...modelSelect.options].some(o => o.value === prev)) {
				modelSelect.value = prev;
			}
			statusEl.textContent = data.models.length + ' local model(s) detected (' + runningCount + ' running)';
			vscode.postMessage({ type: 'selectModel', modelId: modelSelect.value });
		} else if (data.type === 'externalUserPrompt') {
			if (data.modelId && [...modelSelect.options].some(o => o.value === data.modelId)) {
				modelSelect.value = data.modelId;
			}
			history.push({ role: 'user', content: data.prompt });
			history.push({ role: 'assistant', content: '' });
			renderMessages();
			const bubble = document.createElement('div');
			bubble.className = 'msg assistant';
			bubble.style.display = 'none';
			messagesEl.appendChild(bubble);
			activeAssistantEl = bubble;
			setStreaming(true);
		} else if (data.type === 'externalTurn' && data.error) {
			history.push({ role: 'user', content: data.prompt });
			history.push({ role: 'error', content: data.error });
			renderMessages();
		} else if (data.type === 'toolStep') {
			history.push({ role: 'tool', content: data.text });
			const stepEl = document.createElement('div');
			stepEl.className = data.error ? 'tool-step error' : 'tool-step';
			stepEl.textContent = data.text;
			messagesEl.appendChild(stepEl);
			messagesEl.scrollTop = messagesEl.scrollHeight;
		} else if (data.type === 'permissionRequest') {
			const card = document.createElement('div');
			card.className = 'perm-card';
			const titleEl = document.createElement('strong');
			titleEl.textContent = 'Permission required: ' + data.summary;
			const detailEl = document.createElement('div');
			detailEl.className = 'perm-detail';
			detailEl.textContent = data.detail || '';
			const noteEl = document.createElement('input');
			noteEl.className = 'perm-note';
			noteEl.placeholder = 'Optional note for Athena (if denying or instructing)...';
			const actionsEl = document.createElement('div');
			actionsEl.className = 'perm-actions';
			const makeAct = (label, cls, decide) => {
				const b = document.createElement('button');
				b.textContent = label;
				if (cls) b.className = cls;
				b.addEventListener('click', () => {
					card.remove();
					vscode.postMessage(Object.assign({ type: 'permissionResponse', id: data.id, note: noteEl.value }, decide));
				});
				return b;
			};
			actionsEl.appendChild(makeAct('Allow', 'primary', { allow: true }));
			actionsEl.appendChild(makeAct('Full Control', '', { allow: true, alwaysAllow: true }));
			actionsEl.appendChild(makeAct('Deny', '', { allow: false }));
			card.appendChild(titleEl);
			card.appendChild(detailEl);
			card.appendChild(noteEl);
			card.appendChild(actionsEl);
			messagesEl.appendChild(card);
			messagesEl.scrollTop = messagesEl.scrollHeight;
		} else if (data.type === 'nextAssistantTurn') {
			if (!history.length || history[history.length - 1].role !== 'assistant' || history[history.length - 1].content) {
				history.push({ role: 'assistant', content: '' });
			}
			const bubble = document.createElement('div');
			bubble.className = 'msg assistant';
			bubble.style.display = 'none';
			messagesEl.appendChild(bubble);
			activeAssistantEl = bubble;
		} else if (data.type === 'replaceAssistantText' && activeAssistantEl) {
			history[history.length - 1].content = data.text;
			activeAssistantEl.style.display = data.text ? '' : 'none';
			activeAssistantEl.textContent = data.text;
			messagesEl.scrollTop = messagesEl.scrollHeight;
		} else if (data.type === 'token' && activeAssistantEl) {
			activeAssistantEl.style.display = '';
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
			vscode.postMessage({ type: 'syncHistory', history });
		}
	});

	vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
	}
}

