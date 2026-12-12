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
	compactChatReply,
	describeToolAction,
	executeToolCall,
	getAgentSystemPrompt,
	getCommandDirCandidate,
	getToolsForModel,
	getUiDesignContext,
	isDeletionOnlyPrompt,
	isSmallLocalModel,
	ParsedToolCall,
	parseTextToolCalls,
	requiresPermission,
	requiresToolExecution,
	resolveDevicePath,
	resolveScopedPath,
	scopeToolArgsToProject,
	stripToolMarkup,
	userExplicitlyRequestedExternalPath,
} from './agentTools.js';
import {
	buildBlockedToolGuidance,
	createTaskPlan,
	ExecutionTracker,
	formatPendingRequirements,
	recordTaskStep,
	sanitizeCompletionClaims,
	verifyProjectDeliverables,
} from './agentRunner.js';
import { appendAthenaLog, getWindowsDesktopDir } from './athenaLogger.js';
import { runBrowserAudit } from './browserAudit.js';
import { getDesignMdContext } from './design-intelligence/designMdLoader.js';
import { getActiveSkillContext } from './skillsManager.js';
import { AthenaStudioPanel } from './creative-engine/AthenaStudioPanel.js';
import { CreativeEngine } from './creative-engine/core/CreativeEngine.js';
import { AthenaModelsViewProvider, loadAthenaMcpModule, McpManagerLike, SavedApiKeyEntry } from './modelsPanel.js';
import { AthenaPluginsPanel } from './pluginsPanel.js';
import { AthenaFeaturesProvider, FeatureTreeItem } from './featuresView.js';
import { AthenaIntegrationManager } from './integrationManager.js';
import {
	AthenaMemoryMode,
	getOllamaMemoryEnv,
	getOllamaRunOptions,
	getSystemMemoryReport,
	HotColdCompressedCache,
	inspectGgufMmapHeader,
	recommendQuantization,
} from './memoryManager.js';
import { detectLocalModels, findOllamaBinary, LocalModel, resolveOllamaEndpoints } from './modelDetector.js';
import { AthenaPreviewManager, findDefaultPreviewFile } from './previewPanel.js';
import { AthenaAiModelsViewProvider } from './aiModelsView.js';

const API_KEYS_LIST_KEY = 'athena.apiKeys.entries';
const API_KEY_SECRET_PREFIX = 'athena.apiKeys.secret.';
const API_DEFAULT_URLS: Record<string, string> = {
	openai: 'https://api.openai.com/v1',
	groq: 'https://api.groq.com/openai/v1',
	openrouter: 'https://openrouter.ai/api/v1',
	gemini: 'https://generativelanguage.googleapis.com/v1beta',
	anthropic: 'https://api.anthropic.com/v1',
};

function isApiLimitError(status: number, message: string): boolean {
	return status === 429 || status === 402 || /rate.?limit|quota|insufficient_quota|too many requests|credit|limit reached/i.test(message);
}

interface ExecutedStep {
	action: string;
	label: string;
	detail?: string;
	filePath?: string;
	ok: boolean;
}

interface ChatMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string;
	images?: string[];
	tool_name?: string;
	tool_call_id?: string;
	tool_calls?: Array<{ id?: string; type: 'function'; function: { name: string; arguments: Record<string, unknown> | string } }>;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.bmp': 'image/bmp',
	'.svg': 'image/svg+xml',
};
const MAX_DROPPED_IMAGE_BYTES = 10 * 1024 * 1024;

interface PermissionDecision {
	allow: boolean;
	alwaysAllow?: boolean;
	note?: string;
}

const MAX_AGENT_STEPS = 30;

export function activate(context: vscode.ExtensionContext): void {
	const openWorkspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
	const workspaceRoot = openWorkspaceRoot || process.cwd();
	const creativeEngine = new CreativeEngine(workspaceRoot, context.secrets);
	creativeEngine.permissions.setPromptHandler(async (message, detail) => {
		const choice = await vscode.window.showWarningMessage(message, { modal: true, detail }, 'Allow');
		return choice === 'Allow';
	});
	const previewManager = new AthenaPreviewManager();
	const mcp = loadAthenaMcpModule();
	const integrationManager = new AthenaIntegrationManager(context.globalStorageUri?.fsPath, mcp.getDefaultMcpConfigPath());
	const mcpConfigPath = integrationManager.mcpConfigPath;
	const initialMcpCfg = integrationManager.ensureInitialized();
	const mcpManager = new mcp.McpManager();
	mcpManager.setSecretResolver?.(async (secretName: string) => {
		const entries = context.globalState.get<SavedApiKeyEntry[]>(API_KEYS_LIST_KEY, []);
		const match = entries.find(e => e.nameTag.toLowerCase() === secretName.toLowerCase());
		if (match) {
			const val = await context.secrets.get(API_KEY_SECRET_PREFIX + match.id);
			if (val) return val;
		}
		if (secretName.toLowerCase() === 'github') {
			try {
				const session = await vscode.authentication.getSession('github', ['read:user', 'repo'], { silent: true });
				if (session?.accessToken) return session.accessToken;
			} catch {
				// Ignore if GitHub auth provider is unavailable
			}
		}
		return (await context.secrets.get(`athena.mcp.secret.${secretName}`)) ?? (await context.secrets.get(secretName));
	});
	void mcpManager.syncFromConfig(initialMcpCfg, openWorkspaceRoot).then(statuses => {
		for (const s of statuses) {
			if (s.status === 'connected') integrationManager.recordSuccessfulConnection(s.name);
		}
	});
	const provider = new AthenaChatViewProvider(context, previewManager, creativeEngine, mcpManager, integrationManager);
	const onKeysOrMcpUpdated = () => {
		void provider.refreshModels();
		if (mcpManager.getStatuses().some(s => s.status === 'error')) {
			const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
			void mcpManager.syncFromConfig(mcp.loadMcpConfig(mcpConfigPath), root).then(() => {
				void AthenaPluginsPanel.getInstance()?.setRuntimeStatus({});
			});
		}
	};
	const modelsViewProvider = new AthenaModelsViewProvider(context, mcpManager, mcpConfigPath, onKeysOrMcpUpdated);
	const featuresProvider = new AthenaFeaturesProvider(context);
	provider.setModelsViewProvider(modelsViewProvider);

	const previewStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	previewStatus.text = '$(open-preview) Preview';
	previewStatus.tooltip = 'Open Athena In-IDE Live Preview (no localhost required)';
	previewStatus.command = 'athena.previewApp';
	previewStatus.show();

	const memStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
	memStatus.text = '$(pulse) RAM: ...';
	memStatus.tooltip = 'Click to view Athena + Ollama RAM/VRAM, Swap, zRAM & KV-Cache Panel';
	memStatus.command = 'athena.toggleMemoryPanel';
	memStatus.show();

	const updateMemStatus = async () => {
		try {
			const r = await getSystemMemoryReport();
			const gpuTxt = r.gpu ? ` | VRAM: ${r.gpu.usedMB}/${r.gpu.totalMB}MB` : '';
			const olTxt = r.ollama.workingSetMB > 0 ? `+${Math.round(r.ollama.workingSetMB)}` : '';
			memStatus.text = `$(pulse) RAM: ${Math.round(r.athena.workingSetMB)}${olTxt}MB${gpuTxt}`;
			memStatus.tooltip = `Athena: ${r.athena.workingSetMB} MB | Ollama: ${r.ollama.workingSetMB} MB | Combined: ${r.combinedWorkingSetMB} MB | Free: ${r.system.freeMB} MB${r.gpu ? ` | GPU: ${r.gpu.name} (${r.gpu.freeMB} MB free)` : ''}\nClick to open Memory & KV-Cache Optimizer`;
		} catch {
			// Ignore transient telemetry errors
		}
	};
	void updateMemStatus();
	const memTimer = setInterval(() => {
		void updateMemStatus();
	}, 9000);

	context.subscriptions.push(
		previewManager,
		previewStatus,
		memStatus,
		{ dispose: () => creativeEngine.dispose() },
		{ dispose: () => mcpManager.dispose() },
		vscode.commands.registerCommand('athena.openStudio', () => {
			AthenaStudioPanel.show(creativeEngine, context.extensionUri);
		}),
		vscode.window.registerWebviewViewProvider(
			AthenaModelsViewProvider.viewType,
			modelsViewProvider,
		),
		vscode.window.registerTreeDataProvider('athena.featuresView', featuresProvider),
		vscode.window.registerWebviewViewProvider('athena.pluginsLauncherView', {
			resolveWebviewView(webviewView) {
				webviewView.webview.options = { enableScripts: true };
				webviewView.webview.html = `<!DOCTYPE html><html><body style="font-family:var(--vscode-font-family);padding:12px;font-size:12px;">
					<p style="margin-top:0;opacity:0.85;">Athena.Plugins opens as a full editor tab.</p>
					<button onclick="v.postMessage({t:'mcps'})" style="width:100%;padding:6px;margin-bottom:6px;cursor:pointer;">Open MCPs Tab</button>
					<button onclick="v.postMessage({t:'apis'})" style="width:100%;padding:6px;cursor:pointer;">Open APIs Tab</button>
					<script>const v=acquireVsCodeApi();</script>
				</body></html>`;
				webviewView.webview.onDidReceiveMessage((m: { t?: string }) => {
					void vscode.commands.executeCommand('athena.openPlugins', m.t === 'apis' ? 'apis' : 'mcps');
				});
				webviewView.onDidChangeVisibility(() => {
					if (webviewView.visible) {
						void vscode.commands.executeCommand('athena.openPlugins', 'mcps');
					}
				});
				void vscode.commands.executeCommand('athena.openPlugins', 'mcps');
			},
		}),
		vscode.commands.registerCommand('athena.openPlugins', (tab?: string) => {
			const initial = tab === 'apis' ? 'apis' : 'mcps';
			AthenaPluginsPanel.createOrShow(context, mcpManager, mcpConfigPath, onKeysOrMcpUpdated, initial, integrationManager);
		}),
		vscode.commands.registerCommand('athena.features.open', (featureId: string) => {
			void featuresProvider.openFeature(featureId);
		}),
		vscode.commands.registerCommand('athena.features.pin', (item: FeatureTreeItem) => {
			if (item?.feature?.id) {
				void featuresProvider.setPinned(item.feature.id, true);
			}
		}),
		vscode.commands.registerCommand('athena.features.unpin', (item: FeatureTreeItem) => {
			if (item?.feature?.id) {
				void featuresProvider.setPinned(item.feature.id, false);
			}
		}),
		{ dispose: () => clearInterval(memTimer) },
		vscode.workspace.onDidSaveTextDocument(() => previewManager.refreshIfActive()),
		vscode.workspace.onDidChangeWorkspaceFolders(() => {
			void provider.onProjectChanged();
		}),
		vscode.window.registerWebviewViewProvider(AthenaChatViewProvider.viewType, provider, {
			webviewOptions: { retainContextWhenHidden: true },
		}),
		vscode.window.registerWebviewViewProvider(AthenaAiModelsViewProvider.viewType, new AthenaAiModelsViewProvider(context), {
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
		vscode.commands.registerCommand('athena.toggleMemoryPanel', () => {
			void vscode.commands.executeCommand('athena.chatView.focus');
			void provider.toggleMemoryPanel();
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
	private ollamaStartPromise?: Promise<string | undefined>;
	private autoStartedOllamaOnce = false;
	private permissionMode: 'ask' | 'auto' = 'ask';
	private pendingPermission?: { id: string; resolve: (decision: PermissionDecision) => void };
	private readonly toolsUnsupportedModels = new Set<string>();
	private readonly ollamaCapsCache = new Map<string, { supportsNativeTools: boolean; supportsVision: boolean }>();
	private readonly pendingMediaRenders = new Map<string, { resolve: (dataUrl: string) => void; reject: (err: Error) => void }>();
	private readonly coldCache = new HotColdCompressedCache<Array<{ role: string; content: string; images?: string[]; walkthrough?: unknown; feedback?: 'good' | 'bad' }>>(1, 32);
	private memoryMode: AthenaMemoryMode = 'auto';
	private lastFreeRamMB = 4096;
	private lastFreeVramMB = 0;
	private activeWorkingDir?: string;
	private lastUiHistory: Array<{ role: string; content: string; images?: string[]; walkthrough?: unknown; feedback?: 'good' | 'bad' }> = [];

	private readonly mcpManager?: McpManagerLike;
	private readonly integrationManager?: AthenaIntegrationManager;
	private modelsViewProvider?: AthenaModelsViewProvider;
	private readonly apiLimitByProfile: Record<string, string> = {};

	public setModelsViewProvider(modelsView: AthenaModelsViewProvider): void {
		this.modelsViewProvider = modelsView;
	}

	private syncRuntimeBadges(activeApiProfileId = '', activeMcpServer = ''): void {
		this.modelsViewProvider?.setRuntimeStatus({
			activeApiProfileId,
			activeMcpServer,
			apiLimitProfiles: { ...this.apiLimitByProfile },
		});
		AthenaPluginsPanel.getInstance()?.setRuntimeStatus({
			activeApiProfileId,
			activeMcpServer,
			apiLimitProfiles: { ...this.apiLimitByProfile },
		});
		const activeModel = this.models.find(m => m.id === this.selectedModelId);
		const isApi = activeModel?.provider === 'api';
		const profileId = isApi ? activeModel!.id.slice(4) : '';
		const limitText = profileId ? (this.apiLimitByProfile[profileId] || '') : '';
		const savedApiCount = this.context.globalState.get<SavedApiKeyEntry[]>(API_KEYS_LIST_KEY, []).length;
		this.post({
			type: 'usageStatus',
			mode: isApi ? 'api' : (activeModel?.provider === 'ollama' ? 'ollama' : (activeModel ? 'local' : '')),
			modelLabel: activeModel?.name ?? '',
			savedApiCount,
			mcpCount: this.mcpManager?.getToolCount() ?? 0,
			mcpActive: activeMcpServer,
			apiLimitText: limitText,
		});
	}

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly previewManager: AthenaPreviewManager,
		private readonly creativeEngine: CreativeEngine,
		mcpManager?: McpManagerLike,
		integrationManager?: AthenaIntegrationManager,
	) {
		this.mcpManager = mcpManager;
		this.integrationManager = integrationManager;
		this.selectedModelId = context.globalState.get<string>('athena.selectedModelId') ?? '';
		const savedMode = context.globalState.get<string>('athena.memoryMode');
		if (savedMode === 'off' || savedMode === 'balanced' || savedMode === 'max-ram' || savedMode === 'auto') {
			this.memoryMode = savedMode;
		}
	}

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

	private loadProjectHistory(): Array<{ role: string; content: string; images?: string[]; walkthrough?: unknown; feedback?: 'good' | 'bad' }> {
		const key = this.getProjectHistoryKey();
		if (!key) {
			return [];
		}
		const cached = this.coldCache.get(key);
		if (cached) {
			return cached;
		}
		const saved = this.context.workspaceState.get<Array<{ role: string; content: string; images?: string[]; walkthrough?: unknown; feedback?: 'good' | 'bad' }>>(key);
		if (Array.isArray(saved)) {
			this.coldCache.set(key, saved);
			return saved;
		}
		return [];
	}

	private async saveProjectHistory(history: Array<{ role: string; content: string; images?: string[]; walkthrough?: unknown; feedback?: 'good' | 'bad' }>): Promise<void> {
		this.lastUiHistory = history;
		const key = this.getProjectHistoryKey();
		if (key) {
			// Skip oversized image payloads in workspaceState to stay within storage limits.
			const compact = history.slice(-60).map(m => ({
				role: m.role,
				content: m.content,
				...(m.feedback === 'good' || m.feedback === 'bad' ? { feedback: m.feedback } : {}),
				...(m.walkthrough ? { walkthrough: m.walkthrough } : {}),
				...(Array.isArray(m.images) && m.images.some(img => img.length <= 350_000)
					? { images: m.images.filter(img => img.length <= 350_000) }
					: {}),
			}));
			if (this.memoryMode !== 'off') {
				this.coldCache.set(key, compact);
			}
			await this.context.workspaceState.update(key, compact);
		}
	}

	public async toggleMemoryPanel(): Promise<void> {
		this.post({ type: 'toggleMemoryPanel' });
		await this.pushMemoryReport();
	}

	private async pushMemoryReport(): Promise<void> {
		const report = await getSystemMemoryReport();
		this.lastFreeRamMB = report.system.freeMB;
		this.lastFreeVramMB = report.gpu?.freeMB ?? 0;
		const selected = this.models.find(m => m.id === this.selectedModelId);
		const sizeMB = selected?.sizeLabel
			? (selected.sizeLabel.includes('GB') ? Math.round(parseFloat(selected.sizeLabel) * 1024) : Math.round(parseFloat(selected.sizeLabel)))
			: 0;
		const gguf = selected?.filePath ? inspectGgufMmapHeader(selected.filePath) : undefined;
		const quantAdvice = selected
			? recommendQuantization(selected.name, gguf?.fileSizeMB || sizeMB, report.system.freeMB, report.gpu?.freeMB ?? 0)
			: undefined;
		this.post({
			type: 'memoryReport',
			report,
			memoryMode: this.memoryMode,
			ollamaEnv: getOllamaMemoryEnv(this.memoryMode),
			cacheStats: this.coldCache.getStats(),
			quantAdvice,
			gguf,
		});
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
		void this.mcpManager?.onWorkspaceChanged?.(this.activeWorkingDir);
		if (!this.activeWorkingDir) {
			this.coldCache.demoteAllToCold();
		}
		this.lastUiHistory = this.loadProjectHistory();
		this.postProjectContext();
		this.post({ type: 'restoreHistory', history: this.lastUiHistory, selectModelId: this.selectedModelId });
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
					this.post({ type: 'restoreHistory', history: this.lastUiHistory, selectModelId: this.selectedModelId });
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
				case 'rateResponse':
					if (message.rating === 'good' || message.rating === 'bad') {
						appendAthenaLog('User', `[FEEDBACK: ${message.rating === 'good' ? 'Good' : 'Bad work'}]`);
					}
					break;
				case 'refreshModels':
					await this.refreshModels();
					break;
				case 'selectModel':
					this.selectedModelId = typeof message.modelId === 'string' ? message.modelId : '';
					if (this.selectedModelId) {
						void this.context.globalState.update('athena.selectedModelId', this.selectedModelId);
					}
					this.syncRuntimeBadges();
					void this.pushMemoryReport();
					break;
				case 'getMemoryReport':
					await this.pushMemoryReport();
					break;
				case 'setMemoryMode': {
					const m = message.mode;
					if (m === 'off' || m === 'auto' || m === 'balanced' || m === 'max-ram') {
						this.memoryMode = m;
						void this.context.globalState.update('athena.memoryMode', m);
						if (m === 'max-ram') {
							this.coldCache.demoteAllToCold();
						}
					}
					await this.pushMemoryReport();
					break;
				}
				case 'compressColdCache':
					this.coldCache.demoteAllToCold();
					await this.pushMemoryReport();
					break;
				case 'unloadOllamaModels':
					await this.unloadIdleOllamaModels();
					await this.pushMemoryReport();
					break;
				case 'restartOllamaOptimized':
					await this.restartOllamaWithMemoryMode();
					await this.pushMemoryReport();
					break;
				case 'openFile':
					if (typeof message.path === 'string' && fs.existsSync(message.path)) {
						void vscode.commands.executeCommand('vscode.open', vscode.Uri.file(message.path));
					}
					break;
				case 'mediaRendered': {
					const pending = this.pendingMediaRenders.get(String(message.id ?? ''));
					if (pending) {
						this.pendingMediaRenders.delete(String(message.id));
						if (typeof message.error === 'string' && message.error) {
							pending.reject(new Error(message.error));
						} else if (typeof message.dataUrl === 'string') {
							pending.resolve(message.dataUrl);
						} else {
							pending.reject(new Error('No media data returned from renderer.'));
						}
					}
					break;
				}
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
				case 'resolveDroppedImageUrl':
					if (typeof message.url === 'string') {
						await this.resolveDroppedImageUrl(message.url);
					}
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
		// Append saved API Key entries that specify an optional modelName so they work live in Athena Chat.
		const apiEntries = this.context.globalState.get<SavedApiKeyEntry[]>(API_KEYS_LIST_KEY, []);
		for (const e of apiEntries) {
			if (!e.modelName) continue;
			const hasKey = Boolean(await this.context.secrets.get(API_KEY_SECRET_PREFIX + e.id));
			if (!hasKey) continue;
			this.models.push({
				id: `api:${e.id}`,
				name: `${e.nameTag} (${e.modelName})`,
				provider: 'api',
				providerLabel: 'API',
				status: 'running',
				endpoint: /^gemini-/i.test(e.modelName)
					? API_DEFAULT_URLS.gemini
					: /^claude-/i.test(e.modelName)
						? API_DEFAULT_URLS.anthropic
						: API_DEFAULT_URLS.openai,
			});
		}
		// Keep the user's selected model locked; never silently swap to another model.
		this.post({ type: 'models', models: this.models, selectName, selectedModelId: this.selectedModelId });
		this.syncRuntimeBadges();
	}

	private async probeOllamaEndpoint(timeoutMs = 2000): Promise<string | undefined> {
		for (const baseUrl of resolveOllamaEndpoints()) {
			try {
				const probe = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
				if (probe.ok) {
					return baseUrl;
				}
			} catch {
				// Try next candidate endpoint
			}
		}
		return undefined;
	}

	private ensureOllamaRunning(): Promise<string | undefined> {
		if (this.ollamaStartPromise) {
			return this.ollamaStartPromise;
		}
		this.ollamaStartPromise = (async () => {
			const live = await this.probeOllamaEndpoint(2000);
			if (live) {
				return live;
			}
			const bin = findOllamaBinary();
			const env = { ...process.env, ...getOllamaMemoryEnv(this.memoryMode) };
			try {
				if (process.platform === 'win32') {
					const child = spawn(bin, ['serve'], { stdio: 'ignore', windowsHide: true, env });
					child.unref();
				} else {
					const child = spawn(bin, ['serve'], { detached: true, stdio: 'ignore', env });
					child.unref();
				}
			} catch {
				return undefined;
			}
			for (let i = 0; i < 24; i++) {
				await new Promise(r => setTimeout(r, 500));
				const url = await this.probeOllamaEndpoint(1200);
				if (url) {
					return url;
				}
			}
			return undefined;
		})().finally(() => {
			this.ollamaStartPromise = undefined;
		});
		return this.ollamaStartPromise;
	}

	private async unloadIdleOllamaModels(): Promise<void> {
		for (const ep of resolveOllamaEndpoints()) {
			try {
				const ps = await fetch(`${ep}/api/ps`, { signal: AbortSignal.timeout(1500) });
				if (!ps.ok) continue;
				const data = await ps.json() as { models?: Array<{ name?: string }> };
				for (const m of data.models ?? []) {
					if (!m.name) continue;
					await fetch(`${ep}/api/generate`, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ model: m.name, prompt: '', keep_alive: 0 }),
						signal: AbortSignal.timeout(3000),
					}).catch(() => undefined);
				}
				return;
			} catch {
				// Try next endpoint
			}
		}
	}

	private async restartOllamaWithMemoryMode(): Promise<void> {
		await this.unloadIdleOllamaModels();
		if (process.platform === 'win32') {
			await new Promise<void>(resolve => {
				const killer = spawn('taskkill', ['/IM', 'ollama.exe', '/F'], { windowsHide: true, stdio: 'ignore' });
				killer.on('close', () => resolve());
				killer.on('error', () => resolve());
			});
			await new Promise(r => setTimeout(r, 600));
		}
		await this.ensureOllamaRunning();
		await this.refreshModels();
	}

	private async loadOllamaModel(rawName?: string): Promise<void> {
		const modelName = (rawName?.trim()) || await vscode.window.showInputBox({
			title: 'Load Ollama Model',
			prompt: 'Enter an Ollama model name to load (e.g. llama3.2, qwen2.5-coder:3b, mistral)',
			placeHolder: 'llama3.2',
		});
		if (!modelName) {
			return;
		}
		this.post({ type: 'status', text: `Starting Ollama & loading "${modelName}"...` });
		try {
			const endpoint = (await this.ensureOllamaRunning()) ?? resolveOllamaEndpoints()[0];
			const res = await fetch(`${endpoint}/api/generate`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ model: modelName, prompt: '', keep_alive: '10m', stream: false }),
				signal: AbortSignal.timeout(45000),
			});
			if (!res.ok) {
				const errText = await res.text().catch(() => '');
				throw new Error(`Ollama returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}. Make sure Ollama is installed and "${modelName}" is pulled.`);
			}
			await this.refreshModels(modelName);
		} catch (err) {
			this.post({ type: 'error', message: (err as Error).message || `Failed to load "${modelName}" in Ollama.` });
		}
	}

	private async resolveDroppedImageUrl(rawUrl: string): Promise<void> {
		const trimmed = rawUrl.trim();
		if (!trimmed) {
			return;
		}
		try {
			if (trimmed.startsWith('file://') || /^[a-zA-Z]:[\\/]/.test(trimmed)) {
				const fsPath = trimmed.startsWith('file://') ? vscode.Uri.parse(trimmed).fsPath : trimmed;
				const ext = path.extname(fsPath).toLowerCase();
				const mime = IMAGE_MIME_BY_EXT[ext];
				if (!mime || !fs.existsSync(fsPath)) {
					return;
				}
				const buf = fs.readFileSync(fsPath);
				if (buf.byteLength > MAX_DROPPED_IMAGE_BYTES) {
					this.post({ type: 'status', text: 'Dropped image exceeds 10 MB limit.' });
					return;
				}
				this.post({
					type: 'resolvedImage',
					name: path.basename(fsPath),
					dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
				});
				return;
			}
			if (/^https?:\/\//i.test(trimmed)) {
				const res = await fetch(trimmed, { signal: AbortSignal.timeout(8000) });
				if (!res.ok) {
					this.post({ type: 'status', text: `Couldn't fetch dragged image (HTTP ${res.status}). Save or drag the image file instead.` });
					return;
				}
				const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
				const urlExt = path.extname(new URL(trimmed).pathname).toLowerCase();
				const mime = ct.startsWith('image/') ? ct : IMAGE_MIME_BY_EXT[urlExt];
				if (!mime) {
					return;
				}
				const buf = Buffer.from(await res.arrayBuffer());
				if (buf.byteLength > MAX_DROPPED_IMAGE_BYTES) {
					this.post({ type: 'status', text: 'Dropped image exceeds 10 MB limit.' });
					return;
				}
				const name = path.basename(new URL(trimmed).pathname) || 'image';
				this.post({
					type: 'resolvedImage',
					name,
					dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
				});
			}
		} catch {
			this.post({ type: 'status', text: 'Couldn\'t load dragged web image. Drag a saved image file from Explorer.' });
		}
	}

	private post(payload: unknown): void {
		this.view?.webview.postMessage(payload);
	}

	private async handleSend(modelId: string, messages: ChatMessage[]): Promise<{ ok: boolean; summary: string }> {
		const taskStartedAt = Date.now();
		const latestUser = [...messages].reverse().find(m => m.role === 'user')?.content ?? '';
		if (latestUser) {
			appendAthenaLog('User', latestUser);
		}
		await this.saveProjectHistory(
			messages
				.filter(m => m.role === 'user' || m.role === 'assistant')
				.map(m => ({ role: m.role, content: m.content, ...(m.images?.length ? { images: m.images } : {}) })),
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
				this.post({ type: 'activity', text: `Starting Ollama & loading ${model.name}...`, startedAt: taskStartedAt });
				this.post({ type: 'status', text: `Starting Ollama for ${model.name}...` });
				const liveEndpoint = await this.ensureOllamaRunning();
				if (liveEndpoint) {
					model = { ...model, status: 'running', endpoint: liveEndpoint };
					await this.refreshModels(model.name);
				}
			}
		}
		if (model.status !== 'running' || !model.endpoint) {
			const hint = model.provider === 'ollama'
				? `Could not connect to Ollama. Install/start Ollama and run: ollama run ${model.name}`
				: model.filePath
					? `Start LM Studio or llama-server with "${model.filePath}" (port 1234 or 8080) and click Scan Models.`
					: `Load "${model.name}" in LM Studio / llama.cpp and click Scan Models.`;
			const msg = `${model.name} (${model.providerLabel}) is not running yet. ${hint}`;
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
		const allowExternal = userExplicitlyRequestedExternalPath(latestUser);
		const hasProject = Boolean(projectRoot);
		const wantsNewFolderOnly = !hasProject && /\b(?:create|make|new)\b[\s\S]{0,30}\b(?:folder|dir|directory)\b/i.test(latestUser);
		const wantsDeletionOnly = isDeletionOnlyPrompt(latestUser);
		const needsTools = (hasProject && requiresToolExecution(latestUser)) || wantsNewFolderOnly;
		await this.mcpManager?.waitUntilReady?.();
		const hasMcpTools = Boolean(!wantsNewFolderOnly && !wantsDeletionOnly && this.mcpManager && this.mcpManager.getToolCount() > 0);
		if (model.provider === 'ollama') {
			const caps = await this.getOllamaCapabilities(model);
			if (!caps.supportsNativeTools) {
				this.toolsUnsupportedModels.add(model.id);
			}
			const hasImages = messages.some(m => Array.isArray(m.images) && m.images.length > 0);
			if (hasImages && !caps.supportsVision) {
				const visionCandidates = this.models.filter(m => m.id !== model!.id && /vision|llava|moondream|vl\b|minicpm/i.test(m.name));
				const hint = visionCandidates.length > 0
					? `Switch to "${visionCandidates[0].name}" in the model dropdown to inspect images.`
					: `Pull/select a vision model (e.g. ollama pull moondream or llama3.2-vision).`;
				const msg = `Model "${model.name}" does not support image inputs. ${hint}`;
				this.post({ type: 'error', message: msg });
				return { ok: false, summary: msg };
			}
		}
		const useTextToolHint = this.toolsUnsupportedModels.has(model.id);
		const compactPrompt = isSmallLocalModel(model.name);
		const activeTools = wantsNewFolderOnly
			? AGENT_TOOLS_SCHEMA.filter(t => t.function.name === 'create_dir')
			: (needsTools ? getToolsForModel(model.name, latestUser) : []);
		const conversation: ChatMessage[] = buildModelConversation(baseDir, desktopDir, Boolean(projectRoot), messages, compactPrompt);
		if (wantsDeletionOnly) {
			conversation[0] = { role: 'system', content: `You are Athena in Athena.IDE. The user explicitly asked to DELETE files or folders inside "${baseDir}". ONLY call delete_path (and list_dir if needed) to delete what was requested. NEVER create, write, edit, or preview any files or folders.` };
		} else if (wantsNewFolderOnly) {
			conversation[0] = { role: 'system', content: `You are Athena in Athena.IDE. No project is open. ONLY call create_dir to create the requested folder inside "${baseDir}", then tell the user.` };
		} else if (!hasProject) {
			conversation[0] = { role: 'system', content: `You are Athena, a helpful AI assistant inside Athena.IDE. No project folder is currently open, so answer the user normally in chat without creating or modifying files.${hasMcpTools ? ' Use connected MCP tools when relevant.' : ''}` };
		} else if (!needsTools) {
			conversation[0] = { role: 'system', content: `You are Athena, a helpful AI assistant inside Athena.IDE. Answer the user concisely and directly.${hasMcpTools ? ' Use connected MCP tools when relevant.' : ''}` };
		} else if (useTextToolHint) {
			conversation[0] = { role: 'system', content: getAgentSystemPrompt(baseDir, desktopDir, true, true, compactPrompt) };
		}
		if (needsTools && !wantsNewFolderOnly && !wantsDeletionOnly) {
			const uiGuide = getUiDesignContext(latestUser);
			const disabledSkills = new Set(this.context.globalState.get<string[]>('athena.skills.disabled', []));
			const skillCtx = getActiveSkillContext(latestUser, baseDir, disabledSkills, this.integrationManager?.skillsDir);
			const designMdCtx = uiGuide ? getDesignMdContext(latestUser, baseDir) : '';
			const mcpToolList = hasMcpTools ? this.mcpManager!.getOpenAIToolsSchema().map(t => t.function.name).join(', ') : '';
			const explicitMcpAsk = hasMcpTools && /\b(mcp|shadcn|21st|context7|github|huggingface)\b/i.test(latestUser);
			const mcpHint = mcpToolList
				? (explicitMcpAsk
					? `IMPORTANT: The user explicitly asked to use MCP tools (${mcpToolList}). Call at least one relevant mcp__* tool FIRST to retrieve real component/design info before writing files.`
					: `Connected MCP tools (use when relevant): ${mcpToolList}`)
				: '';
			const extra = [uiGuide, skillCtx, designMdCtx, mcpHint].filter(Boolean).join('\n');
			if (extra) {
				conversation[0] = { role: 'system', content: `${conversation[0].content}\n${extra}` };
			}
		}

		const executedSteps: ExecutedStep[] = [];
		const taskPlan = createTaskPlan(latestUser);
		const tracker = new ExecutionTracker();
		let lastReply = '';
		let emptyRetries = 0;
		let toolNudgeRetries = 0;
		let verificationRecoveryRetries = 0;
		this.post({ type: 'activity', text: `Thinking with ${model.name}...`, startedAt: taskStartedAt });
		try {
			for (let step = 0; step < MAX_AGENT_STEPS; step++) {
				if (signal.aborted) {
					break;
				}
				const toolStage = (wantsDeletionOnly || taskPlan.filesWritten.length > 0 || executedSteps.some(s => s.ok && (s.action === 'read_file' || s.action === 'list_dir'))) ? 'ready' : 'initial';
				const baseTools = wantsNewFolderOnly
					? activeTools
					: (needsTools ? getToolsForModel(model.name, latestUser, toolStage) : []);
				const mcpTools = hasMcpTools
					? this.mcpManager!.getOpenAIToolsSchema()
					: [];
				const stepTools = (mcpTools.length > 0 ? [...baseTools, ...mcpTools] : baseTools)
					.filter(t => !tracker.shouldHideTool(t.function.name));
				const lastInputPreview = (conversation[conversation.length - 1]?.content ?? '')
					.replace(/\b(?:Bearer\s+[A-Za-z0-9._-]+|sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,})\b/g, '[REDACTED]')
					.replace(/\s+/g, ' ')
					.slice(0, 220);
				appendAthenaLog('Athena', `[STEP ${step}] model=${model.name} stage=${toolStage} baseDir=${baseDir} tools=[${stepTools.map(t => t.function.name).join(', ')}] input="${lastInputPreview}"`);
				this.syncRuntimeBadges(model.provider === 'api' ? model.id.slice(4) : '', '');
				const turn = model.provider === 'ollama'
					? await this.runOllamaTurn(model, conversation, signal, taskStartedAt, baseDir, desktopDir, Boolean(projectRoot), executedSteps.length > 0 || needsTools, stepTools)
					: model.provider === 'api'
						? await this.runApiTurn(model.id.slice(4), conversation, signal, stepTools)
						: await this.runOpenAITurn(model.id, model.endpoint, model.name, conversation, signal, stepTools);
				const cleanReply = stripToolMarkup(turn.content);
				if (cleanReply) {
					lastReply = cleanReply;
				}
				const toolCalls = turn.toolCalls.length > 0 ? turn.toolCalls : parseTextToolCalls(turn.content, stepTools);
				if (toolCalls.length === 0) {
					if (needsTools && executedSteps.length === 0 && toolNudgeRetries < 1) {
						toolNudgeRetries++;
						this.post({ type: 'replaceAssistantText', text: '' });
						this.post({ type: 'activity', text: `Executing actions in ${path.basename(baseDir)}...`, startedAt: taskStartedAt });
						conversation.push({ role: 'assistant', content: turn.content || '(responded without calling a tool)' });
						conversation.push({
							role: 'user',
							content: wantsDeletionOnly
								? `You did NOT call delete_path yet. Call delete_path NOW inside "${baseDir}" to perform: ${latestUser}. Do NOT create or write any files.`
								: `You did NOT call any tool yet. Do NOT write code or "Files created/edited" in chat. Call create_dir / write_file / edit_file / run_command tools NOW inside "${baseDir}" to perform: ${latestUser}`,
						});
						continue;
					}
					if (!cleanReply && emptyRetries < 1 && executedSteps.length === 0) {
						emptyRetries++;
						this.post({ type: 'nextAssistantTurn' });
						continue;
					}
					if (needsTools && !wantsNewFolderOnly && !wantsDeletionOnly && (taskPlan.wantsCreation || taskPlan.isWebTask)) {
						const verification = verifyProjectDeliverables(baseDir, taskPlan);
						if (!verification.ok && verificationRecoveryRetries < 2) {
							verificationRecoveryRetries++;
							appendAthenaLog('Athena', `[VERIFY FAIL #${verificationRecoveryRetries}] ${verification.summary}`);
							this.post({ type: 'activity', text: `Verifying & fixing issues (${model.name})...`, startedAt: taskStartedAt });
							conversation.push({ role: 'assistant', content: turn.content || '(stopped before completing deliverables)' });
							const pendingNote = formatPendingRequirements(taskPlan);
							conversation.push({
								role: 'user',
								content: `${verification.summary}${pendingNote ? `\n${pendingNote}` : ''}\nFix all remaining issues now using write_file / edit_file inside "${baseDir}". Do not claim completion until verification passes.`,
							});
							continue;
						}
						if (verification.ok && taskPlan.wantsPreview && !taskPlan.previewOpened && verification.entryHtmlPath) {
							const previewRes = this.previewManager.showFile(verification.entryHtmlPath, undefined, baseDir);
							const previewOk = !/^Error:/i.test(previewRes);
							appendAthenaLog('Athena', `[TOOL preview_app (auto-verify)] ${previewRes}`);
							this.post({ type: 'toolStep', text: previewOk ? `Preview ${path.basename(verification.entryHtmlPath)}` : previewRes, error: !previewOk });
							executedSteps.push({ action: 'preview_app', label: `Preview ${path.basename(verification.entryHtmlPath)}`, filePath: verification.entryHtmlPath, ok: previewOk });
							recordTaskStep(taskPlan, 'preview_app', previewOk, verification.entryHtmlPath);
						}
						if (verification.ok && taskPlan.wantsInspect && !taskPlan.browserInspected && verification.entryHtmlPath) {
							const audit = await runBrowserAudit({
								filePath: verification.entryHtmlPath,
								baseDir,
								screenshotDir: path.join(baseDir, '.athena-screenshots'),
							});
							taskPlan.browserIssues = audit.issues;
							appendAthenaLog('Athena', `[TOOL inspect_browser (auto-verify)] ${audit.ok ? 'OK' : 'ISSUES'}: ${audit.summaryText}`);
							this.post({ type: 'toolStep', text: audit.ok ? `Browser audit passed (${path.basename(verification.entryHtmlPath)})` : `Browser audit found ${audit.issues.length} issue(s)`, error: !audit.ok });
							executedSteps.push({ action: 'inspect_browser', label: `Inspect ${path.basename(verification.entryHtmlPath)} in Chromium`, filePath: verification.entryHtmlPath, ok: audit.ok });
							recordTaskStep(taskPlan, 'inspect_browser', audit.ok, verification.entryHtmlPath);
							if (!audit.ok && verificationRecoveryRetries < 2) {
								verificationRecoveryRetries++;
								conversation.push({ role: 'assistant', content: turn.content || '(finished writing files)' });
								conversation.push({
									role: 'user',
									content: `Browser audit found issues:\n${audit.summaryText}\nFix these issues in "${baseDir}" using edit_file / write_file now, then summarize honestly.`,
								});
								continue;
							}
						}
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

				let stepHadSuccess = false;
				for (const tc of toolCalls) {
					if (signal.aborted) {
						break;
					}
					const scopedArgs = scopeToolArgsToProject(tc.name, tc.args, baseDir, Boolean(projectRoot), allowExternal);
					const blockedMsg = tracker.checkBeforeRun(tc.name, scopedArgs);
					if (blockedMsg) {
						const guidance = buildBlockedToolGuidance(tc.name, taskPlan, baseDir, hasMcpTools, latestUser);
						const fullBlocked = `${blockedMsg}\n${guidance}`;
						appendAthenaLog('Athena', `[TOOL BLOCKED ${tc.name}] ${fullBlocked}`);
						this.post({ type: 'toolStep', text: blockedMsg, error: true });
						executedSteps.push({ action: tc.name, label: `Blocked repeat ${tc.name}`, detail: blockedMsg, ok: false });
						conversation.push({ role: 'tool', tool_name: tc.name, tool_call_id: tc.id, content: fullBlocked });
						continue;
					}
					const desc = describeToolAction(tc.name, scopedArgs, baseDir);
					if (requiresPermission(tc.name, scopedArgs, baseDir, this.permissionMode)) {
						this.post({ type: 'activity', text: `Waiting for approval: ${desc.summary}`, startedAt: taskStartedAt });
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
							executedSteps.push({ action: tc.name, label: `Denied: ${desc.summary}`, ok: false });
							conversation.push({ role: 'tool', tool_name: tc.name, tool_call_id: tc.id, content: denyMsg });
							continue;
						}
					}

					const dirCandidate = tc.name === 'create_dir'
						? resolveDevicePath(scopedArgs.path, baseDir)
						: tc.name === 'run_command' && typeof scopedArgs.command === 'string'
							? getCommandDirCandidate(scopedArgs.command, resolveDevicePath(scopedArgs.cwd, baseDir))
							: undefined;
					const existedBefore = Boolean(dirCandidate && fs.existsSync(dirCandidate));

					this.post({ type: 'activity', text: `${desc.summary}...`, startedAt: taskStartedAt });
					this.post({ type: 'toolStep', text: `${desc.summary}...` });
					let result: string | undefined;
					if (tc.name === 'preview_app') {
						const title = typeof scopedArgs.title === 'string' && scopedArgs.title.trim() ? scopedArgs.title.trim() : undefined;
						if (typeof scopedArgs.html === 'string' && scopedArgs.html.trim()) {
							result = this.previewManager.showHtml(scopedArgs.html, title ?? 'Athena Preview', baseDir);
						} else {
							let candidate = findDefaultPreviewFile(baseDir);
							if (scopedArgs.path) {
								const checked = resolveScopedPath(scopedArgs.path, baseDir, { hasOpenProject: Boolean(projectRoot), allowExternalPath: allowExternal, desktopDir });
								if (!checked.ok) {
									result = checked.error;
									candidate = undefined;
								} else if (fs.existsSync(checked.path) && fs.statSync(checked.path).isFile()) {
									candidate = checked.path;
								} else if (!candidate) {
									candidate = checked.path;
								}
							}
							if (result === undefined) {
								if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
									result = this.previewManager.showFile(candidate, title, baseDir);
								} else {
									const wsListing = await executeToolCall('list_dir', { path: '.' }, baseDir, signal, { hasOpenProject: Boolean(projectRoot), allowExternalPath: allowExternal, desktopDir });
									result = `Error: no HTML file found to preview at ${candidate ?? baseDir}. Actual Workspace contents:\n${wsListing}\nCreate a real HTML file with write_file (or pass inline html) and call preview_app again.`;
								}
							}
						}
					} else if (tc.name === 'inspect_browser') {
						const rawUrl = typeof scopedArgs.url === 'string' && scopedArgs.url.trim() ? scopedArgs.url.trim() : undefined;
						const rawPath = typeof scopedArgs.path === 'string' && scopedArgs.path.trim() ? scopedArgs.path.trim() : undefined;
						let auditTargetPath: string | undefined;
						if (!rawUrl) {
							const fallback = findDefaultPreviewFile(baseDir);
							const candidate = rawPath ?? fallback ?? 'index.html';
							const checked = resolveScopedPath(candidate, baseDir, { hasOpenProject: Boolean(projectRoot), allowExternalPath: allowExternal, desktopDir });
							if (!checked.ok) {
								result = checked.error;
							} else if (fs.existsSync(checked.path) && fs.statSync(checked.path).isFile()) {
								auditTargetPath = checked.path;
							} else {
								auditTargetPath = fallback && fs.existsSync(fallback) ? fallback : checked.path;
							}
						}
						if (result === undefined) {
							const audit = await runBrowserAudit({
								url: rawUrl,
								filePath: auditTargetPath,
								baseDir,
								screenshotDir: path.join(baseDir, '.athena-screenshots'),
							});
							taskPlan.browserIssues = audit.issues;
							result = audit.summaryText;
						}
					} else if (tc.name === 'generate_image') {
						result = await this.generateImageAsset(scopedArgs, baseDir, model);
					} else if (tc.name === 'generate_video') {
						result = await this.generateVideoAsset(scopedArgs, baseDir);
					} else if (String(tc.name).startsWith('mcp__')) {
						if (this.mcpManager?.hasTool(tc.name)) {
							const srvName = String(tc.name).split('__')[1] ?? 'mcp';
							this.syncRuntimeBadges(model.provider === 'api' ? model.id.slice(4) : '', srvName);
							result = await this.mcpManager.callTool(tc.name, scopedArgs);
						} else {
							const available = this.mcpManager?.getOpenAIToolsSchema().map(t => t.function.name) ?? [];
							result = `Error: Unknown MCP tool "${tc.name}". Available MCP tools: ${available.length > 0 ? available.join(', ') : '(none connected)'}. Use one of the available tools or standard filesystem/terminal tools instead.`;
						}
					} else {
						result = await executeToolCall(tc.name, scopedArgs, baseDir, signal, { hasOpenProject: Boolean(projectRoot), allowExternalPath: allowExternal, desktopDir, readFiles: taskPlan.readFiles, deletedPaths: taskPlan.deletedPaths });
					}
					const hasZeroExit = /^Exit code:\s*0\b/m.test(result);
					const failed = /^(?:Error|Failed to spawn)|Exit code: [1-9]/m.test(result) || (!hasZeroExit && /^STDERR:/m.test(result));
					tracker.recordResult(tc.name, scopedArgs, !failed, result);
					if (!failed) stepHadSuccess = true;
					appendAthenaLog('Athena', `[TOOL ${tc.name}] args=${JSON.stringify(scopedArgs)} | ${failed ? 'ERROR' : 'OK'}: ${result}`);
					let touchedPath: string | undefined;
					if (failed) {
						const errSnippet = result.split('\n').slice(0, 3).join(' | ').slice(0, 180);
						this.post({ type: 'toolStep', text: `Error (${desc.summary}): ${errSnippet}`, error: true });
						executedSteps.push({ action: tc.name, label: desc.summary, detail: errSnippet, ok: false });
					} else {
						const pathArg = typeof scopedArgs.path === 'string' ? scopedArgs.path : undefined;
						if ((tc.name === 'write_file' || tc.name === 'edit_file' || tc.name === 'create_dir' || tc.name === 'generate_image' || tc.name === 'generate_video') && pathArg) {
							let resolved = resolveDevicePath(pathArg, baseDir);
							const savedMatch = result.match(/Saved \S+ at (.+?) \(/);
							if (savedMatch?.[1] && fs.existsSync(savedMatch[1])) {
								resolved = savedMatch[1];
							}
							if (fs.existsSync(resolved)) {
								touchedPath = resolved;
								if (tc.name === 'generate_image') {
									void vscode.commands.executeCommand('vscode.open', vscode.Uri.file(resolved));
									this.previewManager.refreshIfActive();
								} else if (tc.name === 'write_file' || tc.name === 'edit_file') {
									void vscode.window.showTextDocument(vscode.Uri.file(resolved), { preview: false, preserveFocus: true });
									this.previewManager.refreshIfActive();
								}
							}
						}
						executedSteps.push({
							action: tc.name,
							label: desc.summary,
							filePath: touchedPath,
							ok: true,
						});
					}
					recordTaskStep(taskPlan, tc.name, !failed, touchedPath ?? (tc.name === 'create_dir' ? dirCandidate : undefined));
					if (!failed && dirCandidate && !existedBefore && fs.existsSync(dirCandidate) && fs.statSync(dirCandidate).isDirectory()) {
						if (!projectRoot) {
							this.promptOpenCreatedFolder(dirCandidate);
						}
					}
					conversation.push({ role: 'tool', tool_name: tc.name, tool_call_id: tc.id, content: result });
				}

				// Keep working directory synced if user accepted opening the created folder mid-session.
				projectRoot = this.getProjectRoot();
				const currentDir = projectRoot ?? this.activeWorkingDir ?? desktopDir;
				if (currentDir !== baseDir) {
					baseDir = currentDir;
					conversation[0] = { role: 'system', content: getAgentSystemPrompt(baseDir, desktopDir, Boolean(projectRoot), this.toolsUnsupportedModels.has(model.id), compactPrompt) };
				}
				if (!stepHadSuccess) {
					tracker.consecutiveFailedSteps++;
					if (tracker.consecutiveFailedSteps >= 3) {
						appendAthenaLog('Athena', `[ABORT LOOP] Stopping after ${tracker.consecutiveFailedSteps} consecutive failed tool steps.`);
						break;
					}
				}
				this.post({ type: 'nextAssistantTurn' });
				this.post({ type: 'activity', text: `Summarizing changes (${model.name})...`, startedAt: taskStartedAt });
			}

			const elapsedSec = ((Date.now() - taskStartedAt) / 1000).toFixed(1);
			const didModify = executedSteps.some(s => s.ok && (s.action === 'write_file' || s.action === 'edit_file' || s.action === 'create_dir' || s.action === 'delete_path' || s.action === 'generate_image' || s.action === 'generate_video'));
			const finalVerification = (needsTools && !wantsNewFolderOnly && !wantsDeletionOnly && (taskPlan.wantsCreation || taskPlan.isWebTask))
				? verifyProjectDeliverables(baseDir, taskPlan)
				: undefined;
			const executedTools = new Set(executedSteps.filter(s => s.ok).map(s => String(s.action)));
			let conciseReply = sanitizeCompletionClaims(compactChatReply(lastReply, didModify || needsTools), taskPlan, executedTools);
			if (finalVerification && !finalVerification.ok) {
				conciseReply = `Task incomplete — verification failed:\n${finalVerification.summary}`;
			} else if (needsTools && executedSteps.length === 0) {
				conciseReply = `No files or commands were executed (${model.name} only output text without invoking tools). Try clicking Send again or switch to qwen2.5-coder:3b / athena-pro.\n\nFinished in ${elapsedSec}s`;
			} else if (!conciseReply && executedSteps.length > 0) {
				const okCount = executedSteps.filter(s => s.ok).length;
				const errCount = executedSteps.length - okCount;
				conciseReply = errCount > 0
					? `Completed ${okCount} step(s) with ${errCount} error(s). See Walkthrough below.`
					: `Done: updated files directly in ${path.basename(baseDir)}.`;
			}
			if (conciseReply) {
				const hasTime = /(?:Completed|Finished) in \d/.test(conciseReply);
				const withTime = (executedSteps.length > 0 && !hasTime) ? `${conciseReply}\n\nCompleted in ${elapsedSec}s` : conciseReply;
				this.post({ type: 'replaceAssistantText', text: withTime });
				lastReply = withTime;
			}
			const isProjectOrPlanPrompt = /\b(plan|walkthrough|architecture|from scratch|project|implement|website|create|build)\b/i.test(latestUser);
			if (executedSteps.length > 0 || (isProjectOrPlanPrompt && !needsTools && lastReply.length > 180)) {
				this.post({
					type: 'walkthrough',
					task: latestUser.slice(0, 220),
					durationSec: elapsedSec,
					modelName: model.name,
					projectName: path.basename(baseDir),
					steps: executedSteps,
					summary: conciseReply || lastReply,
				});
			}
			return { ok: finalVerification ? finalVerification.ok : true, summary: lastReply };
		} catch (err) {
			const msg = (err as Error).message || 'Request failed.';
			appendAthenaLog('Athena', `[ERROR] ${msg}`);
			if ((err as Error).name !== 'AbortError') {
				this.post({ type: 'error', message: msg });
			}
			return { ok: false, summary: msg };
		} finally {
			this.syncRuntimeBadges('', '');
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


	private async generateImageAsset(args: Record<string, unknown>, baseDir: string, _modelObj?: LocalModel): Promise<string> {
		const rawPath = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : 'generated.png';
		const prompt = typeof args.prompt === 'string' && args.prompt.trim() ? args.prompt.trim() : 'Illustration';
		const width = Math.max(64, Math.min(1536, Number(args.width) || 512));
		const height = Math.max(64, Math.min(1536, Number(args.height) || 512));
		const targetPath = resolveDevicePath(rawPath, baseDir);
		try {
			const res = await this.creativeEngine.generateAndWait({
				kind: 'image',
				operation: 'txt2img',
				prompt,
				width,
				height,
				outputPath: targetPath,
				mode: 'hybrid',
			});
			return `Saved AI-generated image at ${res.outputPaths[0]} (${res.providerId}, seed ${res.seed}).`;
		} catch (err) {
			return `Error generating image: ${(err as Error).message}. Open Athena Studio (Ctrl+Shift+P -> "Open Athena Studio") to start ComfyUI or configure a Cloud API key.`;
		}
	}


	private async generateVideoAsset(args: Record<string, unknown>, baseDir: string): Promise<string> {
		const rawPath = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : 'video.webp';
		const prompt = typeof args.prompt === 'string' && args.prompt.trim() ? args.prompt.trim() : 'Animated Scene';
		const durationSec = Math.max(1, Math.min(8, Number(args.durationSec) || 3));
		const targetPath = resolveDevicePath(rawPath, baseDir);
		try {
			const res = await this.creativeEngine.generateAndWait({
				kind: 'video',
				operation: 'txt2vid',
				prompt,
				width: 768,
				height: 512,
				durationSec,
				fps: 16,
				outputPath: targetPath,
				mode: 'hybrid',
			});
			return `Saved AI-generated video at ${res.outputPaths[0]} (${res.providerId}, ${durationSec}s).`;
		} catch (err) {
			return `Error generating video: ${(err as Error).message}. Open Athena Studio (Ctrl+Shift+P -> "Open Athena Studio") to start ComfyUI or configure a Cloud API key.`;
		}
	}

	private async getOllamaCapabilities(modelObj: LocalModel): Promise<{ supportsNativeTools: boolean; supportsVision: boolean }> {
		const cached = this.ollamaCapsCache.get(modelObj.id);
		if (cached) {
			return cached;
		}
		let supportsNativeTools = true;
		let supportsVision = /vision|llava|moondream|vl\b|minicpm/i.test(modelObj.name);
		try {
			const res = await fetch(`${modelObj.endpoint}/api/show`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ model: modelObj.name }),
				signal: AbortSignal.timeout(3000),
			});
			if (res.ok) {
				const info = await res.json() as { template?: string; capabilities?: string[] };
				const caps = Array.isArray(info.capabilities) ? info.capabilities : [];
				if (caps.length > 0) {
					supportsVision = caps.includes('vision');
					supportsNativeTools = caps.includes('tools') && String(info.template ?? '').includes('.Tools');
				} else if (typeof info.template === 'string') {
					supportsNativeTools = info.template.includes('.Tools');
				}
			}
		} catch {
			// Keep optimistic defaults if /api/show is unavailable
		}
		const out = { supportsNativeTools, supportsVision };
		this.ollamaCapsCache.set(modelObj.id, out);
		return out;
	}

	private async runOllamaTurn(
		modelObj: LocalModel,
		messages: ChatMessage[],
		signal: AbortSignal,
		startedAt: number,
		baseDir: string,
		desktopDir: string,
		hasOpenProject: boolean,
		suppressCodeInStream: boolean,
		tools: ReadonlyArray<{ type: string; function: { name: string; description: string; parameters: Record<string, unknown> } }> = AGENT_TOOLS_SCHEMA,
	): Promise<{ content: string; toolCalls: ParsedToolCall[] }> {
		const { id: modelId, endpoint, name: model } = modelObj;
		const sizeMB = modelObj.sizeLabel
			? (modelObj.sizeLabel.includes('GB') ? Math.round(parseFloat(modelObj.sizeLabel) * 1024) : Math.round(parseFloat(modelObj.sizeLabel)))
			: 0;
		const { options: opts, keepAlive } = getOllamaRunOptions(this.memoryMode, sizeMB, this.lastFreeVramMB, this.lastFreeRamMB);
		const toOllamaMsg = (m: ChatMessage) => {
			if (!m.images?.length) {
				return m;
			}
			// Ollama /api/chat expects raw base64 strings without the data URL prefix.
			const images = m.images.map(s => s.replace(/^data:[^;]+;base64,/, ''));
			return { ...m, images };
		};
		const ollamaMessages = messages.map(toOllamaMsg);
		const useNativeTools = tools.length > 0 && !this.toolsUnsupportedModels.has(modelId);
		const body = useNativeTools
			? { model, messages: ollamaMessages, tools, options: opts, keep_alive: keepAlive, stream: true }
			: { model, messages: ollamaMessages, options: opts, keep_alive: keepAlive, stream: true };
		this.post({ type: 'status', text: `Thinking (${model})...` });
		this.post({ type: 'activity', text: `Thinking with ${model}...`, startedAt });

		let lastErrText = '';
		let res = await fetch(`${endpoint}/api/chat`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal,
		});
		if (!res.ok && useNativeTools && (res.status === 400 || res.status === 500)) {
			lastErrText = await res.text().catch(() => '');
			const hasImages = ollamaMessages.some(m => Array.isArray(m.images) && m.images.length > 0);
			if (!hasImages || /tool/i.test(lastErrText)) {
				this.toolsUnsupportedModels.add(modelId);
				lastErrText = '';
				const fallbackMsgs = ollamaMessages.map((m, idx) =>
					idx === 0 && m.role === 'system'
						? { ...m, content: getAgentSystemPrompt(baseDir, desktopDir, hasOpenProject, true, isSmallLocalModel(model)) }
						: m,
				);
				res = await fetch(`${endpoint}/api/chat`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ model, messages: fallbackMsgs, options: opts, keep_alive: '10m', stream: true }),
					signal,
				});
			}
		}
		if (!res.ok || !res.body) {
			const errText = lastErrText || await res.text().catch(() => '');
			const hasImages = ollamaMessages.some(m => Array.isArray(m.images) && m.images.length > 0);
			if (res.status === 400 && (hasImages || /vision|image|mmproj/i.test(errText))) {
				throw new Error(`Model "${model}" cannot process images (${errText.slice(0, 100) || 'not a vision model'}). Select a vision model (e.g. llama3.2-vision, qwen2.5vl, llava).`);
			}
			throw new Error(`Ollama returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`);
		}
		let content = '';
		let thinkingNotified = false;
		const partialCalls = new Map<string, { id?: string; name?: AgentToolName; argStr: string; argObj?: Record<string, unknown> }>();
		const partialOrder: string[] = [];
		await this.readLines(res.body, line => {
			const chunk = JSON.parse(line) as {
				error?: string;
				message?: {
					content?: string;
					thinking?: string;
					tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: Record<string, unknown> | string } }>;
				};
			};
			if (chunk.error) {
				throw new Error(`Ollama error (${model}): ${chunk.error}`);
			}
			if (chunk.message?.thinking && !thinkingNotified) {
				thinkingNotified = true;
				this.post({ type: 'activity', text: `Reasoning (${model})...`, startedAt });
			}
			if (chunk.message?.content) {
				content += chunk.message.content;
				const stripped = stripToolMarkup(content);
				const visible = suppressCodeInStream ? compactChatReply(stripped, true) : stripped;
				this.post({ type: 'replaceAssistantText', text: visible });
				if (content.length > stripped.length + 10) {
					this.post({ type: 'status', text: `Writing to project files (${model})...` });
					this.post({ type: 'activity', text: `Writing to files (${model})...`, startedAt });
				}
			}
			if (Array.isArray(chunk.message?.tool_calls)) {
				for (let i = 0; i < chunk.message.tool_calls.length; i++) {
					const tc = chunk.message.tool_calls[i];
					const key = tc.id ? `id:${tc.id}` : typeof tc.index === 'number' ? `idx:${tc.index}` : `seq:${partialOrder.length}`;
					let entry = partialCalls.get(key);
					if (!entry) {
						entry = { id: tc.id, argStr: '' };
						partialCalls.set(key, entry);
						partialOrder.push(key);
					}
					if (tc.id && !entry.id) entry.id = tc.id;
					if (tc.function?.name) {
						entry.name = tc.function.name as AgentToolName;
						this.post({ type: 'status', text: `Preparing ${entry.name}...` });
						this.post({ type: 'activity', text: `Preparing ${entry.name} (${model})...`, startedAt });
					}
					if (typeof tc.function?.arguments === 'string') {
						entry.argStr += tc.function.arguments;
					} else if (tc.function?.arguments && typeof tc.function.arguments === 'object') {
						entry.argObj = { ...(entry.argObj ?? {}), ...tc.function.arguments };
					}
				}
			}
		});
		const toolCalls: ParsedToolCall[] = [];
		for (const key of partialOrder) {
			const entry = partialCalls.get(key);
			if (!entry?.name) continue;
			let args: Record<string, unknown> = entry.argObj ?? {};
			if (!entry.argObj && entry.argStr.trim()) {
				try {
					args = JSON.parse(entry.argStr) as Record<string, unknown>;
				} catch {
					args = {};
				}
			}
			toolCalls.push({ id: entry.id || `tc-${toolCalls.length + 1}`, name: entry.name, args });
		}
		return { content, toolCalls };
	}

	private async runApiTurn(
		profileId: string,
		messages: ChatMessage[],
		signal: AbortSignal,
		tools: ReadonlyArray<{ type: string; function: { name: string; description: string; parameters: Record<string, unknown> } }> = AGENT_TOOLS_SCHEMA,
	): Promise<{ content: string; toolCalls: ParsedToolCall[] }> {
		const entries = this.context.globalState.get<SavedApiKeyEntry[]>(API_KEYS_LIST_KEY, []);
		const entry = entries.find(e => e.id === profileId);
		if (!entry || !entry.modelName) {
			throw new Error('Selected API key entry no longer exists or has no model name.');
		}
		const apiKey = await this.context.secrets.get(API_KEY_SECRET_PREFIX + entry.id);
		if (!apiKey) {
			throw new Error(`Missing API key for "${entry.nameTag}". Re-add it in Models & MCP Plugins.`);
		}
		const modelName = entry.modelName;
		const provider = /^gemini-/i.test(modelName)
			? 'gemini'
			: /^claude-/i.test(modelName)
				? 'anthropic'
				: 'openai';

		const markLimitIfNeeded = (status: number, errMsg: string) => {
			if (isApiLimitError(status, errMsg)) {
				this.apiLimitByProfile[entry.id] = errMsg.slice(0, 140) || `HTTP ${status}`;
				this.syncRuntimeBadges(entry.id, '');
			}
		};

		if (provider === 'gemini') {
			const base = API_DEFAULT_URLS.gemini;
			const sysMsg = messages.find(m => m.role === 'system')?.content;
			const contents = messages.filter(m => m.role !== 'system').map(m => ({
				role: m.role === 'assistant' ? 'model' : 'user',
				parts: [{ text: m.role === 'tool' ? `[Tool ${m.tool_name ?? ''}]: ${m.content}` : m.content }],
			}));
			const body: Record<string, unknown> = { contents };
			if (sysMsg) body.systemInstruction = { parts: [{ text: sysMsg }] };
			if (tools.length > 0) {
				body.tools = [{ functionDeclarations: tools.map(t => ({ name: t.function.name, description: t.function.description, parameters: t.function.parameters })) }];
			}
			const res = await fetch(`${base}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal,
				body: JSON.stringify(body),
			});
			const data = await res.json() as {
				candidates?: Array<{ content?: { parts?: Array<{ text?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }> } }>;
				error?: { message?: string };
			};
			if (!res.ok) {
				const errMsg = data.error?.message || `HTTP ${res.status}`;
				markLimitIfNeeded(res.status, errMsg);
				throw new Error(`${entry.nameTag} error: ${errMsg}`);
			}
			delete this.apiLimitByProfile[entry.id];
			const parts = data.candidates?.[0]?.content?.parts ?? [];
			const content = parts.map(p => p.text || '').join('');
			if (content) this.post({ type: 'replaceAssistantText', text: stripToolMarkup(content) });
			const toolCalls: ParsedToolCall[] = parts
				.filter(p => p.functionCall?.name)
				.map((p, idx) => ({ id: `gem-${idx}`, name: p.functionCall!.name as AgentToolName, args: p.functionCall!.args ?? {} }));
			return { content, toolCalls };
		}

		if (provider === 'anthropic') {
			const base = API_DEFAULT_URLS.anthropic;
			const sysMsg = messages.find(m => m.role === 'system')?.content;
			const anthropicMsgs = messages.filter(m => m.role !== 'system').map(m => ({
				role: m.role === 'assistant' ? 'assistant' : 'user',
				content: m.role === 'tool' ? `[Tool ${m.tool_name ?? ''}]: ${m.content}` : m.content,
			}));
			const res = await fetch(`${base}/messages`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
				signal,
				body: JSON.stringify({ model: modelName, max_tokens: 4096, ...(sysMsg ? { system: sysMsg } : {}), messages: anthropicMsgs }),
			});
			const data = await res.json() as { content?: Array<{ text?: string }>; error?: { message?: string } };
			if (!res.ok) {
				const errMsg = data.error?.message || `HTTP ${res.status}`;
				markLimitIfNeeded(res.status, errMsg);
				throw new Error(`${entry.nameTag} error: ${errMsg}`);
			}
			delete this.apiLimitByProfile[entry.id];
			const content = data.content?.map(c => c.text || '').join('') || '';
			if (content) this.post({ type: 'replaceAssistantText', text: stripToolMarkup(content) });
			return { content, toolCalls: [] };
		}

		const base = API_DEFAULT_URLS.openai;
		const openAiMessages = messages.map(m => {
			if (!m.images?.length) return m;
			const { images: _, ...rest } = m;
			return { ...rest, content: [{ type: 'text', text: m.content }, ...m.images.map(url => ({ type: 'image_url', image_url: { url } }))] };
		});
		const res = await fetch(`${base}/chat/completions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
			signal,
			body: JSON.stringify(tools.length > 0 ? { model: modelName, messages: openAiMessages, tools, stream: true } : { model: modelName, messages: openAiMessages, stream: true }),
		});
		if (!res.ok || !res.body) {
			const errText = await res.text().catch(() => '');
			const errMsg = errText || `HTTP ${res.status}`;
			markLimitIfNeeded(res.status, errMsg);
			throw new Error(`${entry.nameTag} error (${res.status}): ${errMsg.slice(0, 180)}`);
		}
		delete this.apiLimitByProfile[entry.id];
		let content = '';
		const tcMap = new Map<number, { id: string; name: string; argStr: string }>();
		await this.readLines(res.body, line => {
			if (!line.startsWith('data:')) return;
			const data = line.slice(5).trim();
			if (!data || data === '[DONE]') return;
			const chunk = JSON.parse(data) as {
				choices?: Array<{ delta?: { content?: string; tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }> } }>;
			};
			const delta = chunk.choices?.[0]?.delta;
			if (delta?.content) {
				content += delta.content;
				this.post({ type: 'replaceAssistantText', text: stripToolMarkup(content) });
			}
			if (Array.isArray(delta?.tool_calls)) {
				for (const tc of delta.tool_calls) {
					const idx = tc.index ?? 0;
					const tcEntry = tcMap.get(idx) ?? { id: tc.id || `api-${idx}`, name: '', argStr: '' };
					if (tc.id) tcEntry.id = tc.id;
					if (tc.function?.name) tcEntry.name += tc.function.name;
					if (tc.function?.arguments) tcEntry.argStr += tc.function.arguments;
					tcMap.set(idx, tcEntry);
				}
			}
		});
		const toolCalls: ParsedToolCall[] = [];
		for (const tcEntry of tcMap.values()) {
			if (!tcEntry.name) continue;
			let args: Record<string, unknown> = {};
			try { args = JSON.parse(tcEntry.argStr || '{}') as Record<string, unknown>; } catch { args = {}; }
			toolCalls.push({ id: tcEntry.id, name: tcEntry.name as AgentToolName, args });
		}
		return { content, toolCalls };
	}

	private async runOpenAITurn(
		modelId: string,
		endpoint: string,
		model: string,
		messages: ChatMessage[],
		signal: AbortSignal,
		tools: ReadonlyArray<{ type: string; function: { name: string; description: string; parameters: Record<string, unknown> } }> = AGENT_TOOLS_SCHEMA,
	): Promise<{ content: string; toolCalls: ParsedToolCall[] }> {
		const openAiMessages = messages.map(m => {
			if (!m.images?.length) {
				return m;
			}
			const { images: _, ...rest } = m;
			return {
				...rest,
				content: [
					{ type: 'text', text: m.content },
					...m.images.map(url => ({ type: 'image_url', image_url: { url } })),
				],
			};
		});
		const useNativeTools = tools.length > 0 && !this.toolsUnsupportedModels.has(modelId);
		let res = await fetch(`${endpoint}/v1/chat/completions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(useNativeTools ? { model, messages: openAiMessages, tools, stream: true } : { model, messages: openAiMessages, stream: true }),
			signal,
		});
		if (!res.ok && useNativeTools && res.status === 400) {
			this.toolsUnsupportedModels.add(modelId);
			res = await fetch(`${endpoint}/v1/chat/completions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ model, messages: openAiMessages, stream: true }),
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
					} catch (err) {
						if (!(err instanceof SyntaxError)) throw err;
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
					} catch (err) {
						if (!(err instanceof SyntaxError)) throw err;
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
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
	.activity-card, .task-dropdown {
		border-radius: 7px; font-size: 11.5px;
		background: var(--vscode-editor-background);
		border: 1px solid rgba(56, 189, 248, 0.30);
		overflow: hidden;
	}
	.task-dropdown > summary {
		list-style: none; cursor: pointer; display: flex; align-items: center; gap: 7px;
		padding: 7px 10px; user-select: none;
		background: rgba(56, 189, 248, 0.08);
	}
	.task-dropdown > summary::-webkit-details-marker { display: none; }
	.task-dropdown > summary::after {
		content: '▸'; font-size: 10px; opacity: 0.7; transition: transform 0.15s ease;
	}
	.task-dropdown[open] > summary::after { transform: rotate(90deg); }
	.activity-spinner {
		width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0;
		border: 2px solid rgba(56, 189, 248, 0.25);
		border-top-color: #38bdf8;
		animation: athenaSpin 0.8s linear infinite;
	}
	.task-status-dot {
		width: 12px; text-align: center; font-size: 11px; font-weight: 700; flex-shrink: 0; color: #3fb950;
	}
	.task-status-dot.err { color: #f85149; }
	.activity-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
	.activity-timer { font-size: 10.5px; opacity: 0.75; font-variant-numeric: tabular-nums; flex-shrink: 0; }
	@keyframes athenaSpin { to { transform: rotate(360deg); } }
	.task-dropdown-body {
		padding: 7px 10px; display: flex; flex-direction: column; gap: 5px;
		border-top: 1px solid rgba(56, 189, 248, 0.16);
	}
	.walkthrough-task { opacity: 0.85; font-size: 11px; border-left: 2px solid rgba(56, 189, 248, 0.5); padding-left: 7px; }
	.walkthrough-steps { display: flex; flex-direction: column; gap: 4px; }
	.wt-step { display: flex; align-items: center; gap: 6px; font-size: 11px; }
	.wt-step.err { color: #fca5a5; }
	.wt-file-link {
		margin-left: auto; background: rgba(56, 189, 248, 0.14); color: #7dd3fc;
		border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 4px; padding: 1px 6px; font-size: 10px;
	}
	.composer {
		border-top: 1px solid var(--vscode-panel-border);
		padding: 8px 10px; display: flex; flex-direction: column; gap: 6px;
		transition: background 0.12s ease, outline-color 0.12s ease;
	}
	.composer.drag-over {
		background: rgba(56, 189, 248, 0.10);
		outline: 2px dashed var(--vscode-focusBorder, #38bdf8);
		outline-offset: -3px;
	}
	.attachments {
		display: flex; flex-wrap: wrap; gap: 6px;
	}
	.attachments[hidden] { display: none; }
	.att-thumb {
		position: relative; width: 48px; height: 48px; border-radius: 5px; overflow: hidden;
		border: 1px solid var(--vscode-panel-border); background: var(--vscode-editor-background);
	}
	.att-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.att-remove {
		position: absolute; top: 1px; right: 1px; width: 16px; height: 16px; padding: 0;
		border-radius: 999px; font-size: 11px; line-height: 14px; text-align: center;
		background: rgba(0, 0, 0, 0.72); color: #fff; border: none;
	}
	.att-remove:hover { background: rgba(220, 38, 38, 0.9); }
	.msg-images { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
	.msg-images img {
		max-width: 140px; max-height: 110px; border-radius: 4px; object-fit: cover;
		border: 1px solid rgba(255, 255, 255, 0.15);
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
		flex: 1; min-width: 0; min-height: 54px; height: 54px; max-height: 55vh;
		overflow-y: hidden; resize: none; line-height: 1.4;
		background: var(--vscode-input-background);
		color: var(--vscode-input-foreground);
		border: 1px solid var(--vscode-input-border);
		border-radius: 4px; padding: 6px 8px;
		font-family: var(--vscode-font-family); font-size: 12px;
	}
	textarea:focus, select:focus { outline: 1px solid var(--vscode-focusBorder); }
	.status { font-size: 11px; opacity: 0.75; }
	.usage-bar { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
	.usage-pill { font-size: 10px; padding: 1px 6px; border-radius: 10px; border: 1px solid var(--vscode-panel-border); background: rgba(128,128,128,0.14); }
	.usage-pill.api { border-color: #3b82f6; color: #93c5fd; }
	.usage-pill.mcp { border-color: #16a34a; color: #86efac; }
	.usage-pill.limit { border-color: #f59e0b; background: rgba(245,158,11,0.18); color: #fcd34d; font-weight: 600; }
	.mem-panel {
		border-bottom: 1px solid var(--vscode-panel-border);
		padding: 8px 10px; font-size: 11px;
		background: var(--vscode-editor-background);
		display: flex; flex-direction: column; gap: 6px;
	}
	.mem-panel[hidden] { display: none; }
	.mem-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 8px; }
	.mem-box {
		padding: 4px 6px; border-radius: 4px;
		background: rgba(255, 255, 255, 0.03);
		border: 1px solid var(--vscode-panel-border);
	}
	.mem-box b { display: block; font-size: 10px; opacity: 0.75; text-transform: uppercase; }
	.mem-warn { color: #fbbf24; font-size: 10.5px; }
	.mem-actions { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
	.air-on { background: #15803d !important; color: #fff !important; }
	.fb-row { display: flex; gap: 6px; margin-top: 6px; }
	.fb-btn {
		font-size: 10px; padding: 2px 7px; border-radius: 3px; cursor: pointer;
		background: transparent; color: var(--vscode-foreground); opacity: 0.7;
		border: 1px solid var(--vscode-panel-border);
	}
	.fb-btn:hover { opacity: 1; }
	.fb-btn.good-active { background: #15803d; color: #fff; border-color: #15803d; opacity: 1; }
	.fb-btn.bad-active { background: #b91c1c; color: #fff; border-color: #b91c1c; opacity: 1; }
	.air-off { background: #991b1b !important; color: #fff !important; }
	.mem-compare { width: 100%; border-collapse: collapse; font-size: 10.5px; margin-top: 2px; }
	.mem-compare th, .mem-compare td { border: 1px solid var(--vscode-panel-border); padding: 3px 5px; text-align: left; }
	.mem-compare th { opacity: 0.8; background: rgba(255,255,255,0.04); }
</style>
</head>
<body>
<div class="root">
	<div class="header">
		<span class="title">Local Ai</span>
		<span id="projectBadge" class="project-badge" title="Active project scope">No project open</span>
		<div class="actions">
			<button id="memBtn" title="Athena.Air: RAM, VRAM, Swap, zRAM, Hot/Cold Zstd Cache & KV-Cache Optimizer">Athena.Air</button>
			<button id="permBtn" title="Toggle between Ask for edits/commands vs Full Control">Control: Ask</button>
			<button id="previewBtn" title="Open in-IDE HTML preview (no localhost required)">Preview</button>
			<button id="refreshBtn" title="Scan for local AI models">Scan Models</button>
			<button id="loadBtn" title="Load an Ollama model">Load Model</button>
			<button id="newBtn" title="Start a new chat">New</button>
		</div>
	</div>
	<div id="memPanel" class="mem-panel" hidden>
		<div class="mem-actions">
			<button id="airToggleBtn" class="air-on" title="Toggle Athena.Air compression ON/OFF for demo">Athena.Air: ON</button>
			<span>Mode:</span>
			<select id="memModeSelect" aria-label="Memory Optimization Mode">
				<option value="auto">Auto (Adaptive)</option>
				<option value="balanced">Balanced (3B · q8_0 KV)</option>
				<option value="max-ram">Max-RAM (9B/14B · q4_0 KV + mmap)</option>
				<option value="off">OFF (Uncompressed Baseline)</option>
			</select>
			<button id="memRefreshBtn">Refresh</button>
		</div>
		<div id="memGrid" class="mem-grid"></div>
		<table id="memCompare" class="mem-compare"></table>
		<div id="memRecs" class="mem-warn"></div>
		<div class="mem-actions">
			<button id="memCompressBtn" title="Zstd-compress inactive chat caches into cold memory">Compress Cache</button>
			<button id="memUnloadBtn" title="Free VRAM/RAM by unloading active Ollama models">Unload Model</button>
			<button id="memApplyOllamaBtn" class="primary" title="Apply Flash Attention + KV-cache settings & restart Ollama">Optimize Ollama</button>
		</div>
	</div>
	<div id="messages" class="messages">
		<div class="empty">Ask anything. Select a detected local AI model below (Ollama, LM Studio, llama.cpp, or local GGUF).</div>
	</div>
	<div id="composer" class="composer">
		<div class="model-row">
			<select id="modelSelect" aria-label="Local AI Model"></select>
		</div>
		<div id="usageIndicators" class="usage-bar" hidden></div>
		<div id="status" class="status">Scanning local models...</div>
		<div id="attachments" class="attachments" hidden></div>
		<div class="input-row">
			<textarea id="prompt" rows="2" placeholder="Ask Athena or drop an image... (Enter to send, Shift+Enter for newline)"></textarea>
			<button id="sendBtn" class="primary">Send</button>
		</div>
	</div>
</div>
<script nonce="${nonce}">
	const vscode = acquireVsCodeApi();
	const messagesEl = document.getElementById('messages');
	const modelSelect = document.getElementById('modelSelect');
	const usageIndicators = document.getElementById('usageIndicators');
	const statusEl = document.getElementById('status');
	const promptEl = document.getElementById('prompt');
	const sendBtn = document.getElementById('sendBtn');
	const refreshBtn = document.getElementById('refreshBtn');
	const previewBtn = document.getElementById('previewBtn');
	const permBtn = document.getElementById('permBtn');
	const loadBtn = document.getElementById('loadBtn');
	const newBtn = document.getElementById('newBtn');
	const projectBadge = document.getElementById('projectBadge');
	const composerEl = document.getElementById('composer');
	const attachmentsEl = document.getElementById('attachments');
	const memBtn = document.getElementById('memBtn');
	const memPanel = document.getElementById('memPanel');
	const airToggleBtn = document.getElementById('airToggleBtn');
	const memModeSelect = document.getElementById('memModeSelect');
	const memGrid = document.getElementById('memGrid');
	const memCompare = document.getElementById('memCompare');
	const memRecs = document.getElementById('memRecs');
	const memRefreshBtn = document.getElementById('memRefreshBtn');
	const memCompressBtn = document.getElementById('memCompressBtn');
	const memUnloadBtn = document.getElementById('memUnloadBtn');
	const memApplyOllamaBtn = document.getElementById('memApplyOllamaBtn');

	let history = [];
	let streaming = false;
	let activeAssistantEl = null;
	let activeActivityEl = null;
	let activityTimerId = null;
	let activityStartedAt = 0;
	let currentTaskPrompt = '';
	let currentTaskLogs = [];
	let permissionMode = 'ask';
	let pendingImages = [];

	function stopActivityIndicator() {
		if (activityTimerId) {
			clearInterval(activityTimerId);
			activityTimerId = null;
		}
		if (activeActivityEl) {
			activeActivityEl.remove();
			activeActivityEl = null;
		}
		currentTaskLogs = [];
	}

	function renderLiveTaskRows() {
		if (!activeActivityEl) return;
		const body = activeActivityEl.querySelector('.task-dropdown-body');
		if (!body) return;
		body.innerHTML = '';
		if (currentTaskPrompt) {
			const taskEl = document.createElement('div');
			taskEl.className = 'walkthrough-task';
			taskEl.textContent = 'Task: ' + currentTaskPrompt;
			body.appendChild(taskEl);
		}
		for (const item of currentTaskLogs) {
			const row = document.createElement('div');
			row.className = item.error ? 'wt-step err' : 'wt-step';
			const icon = document.createElement('span');
			icon.textContent = item.error ? '✕' : (item.pending ? '•' : '✓');
			const lbl = document.createElement('span');
			lbl.textContent = item.text;
			row.appendChild(icon);
			row.appendChild(lbl);
			body.appendChild(row);
		}
	}

	function showActivityIndicator(text, startedAt) {
		if (startedAt) activityStartedAt = startedAt;
		else if (!activityStartedAt) activityStartedAt = Date.now();
		if (!activeActivityEl) {
			const details = document.createElement('details');
			details.className = 'task-dropdown';
			details.open = true;
			const summary = document.createElement('summary');
			const spin = document.createElement('span');
			spin.className = 'activity-spinner';
			const lbl = document.createElement('span');
			lbl.className = 'activity-text';
			const timer = document.createElement('span');
			timer.className = 'activity-timer';
			summary.appendChild(spin);
			summary.appendChild(lbl);
			summary.appendChild(timer);
			const body = document.createElement('div');
			body.className = 'task-dropdown-body';
			details.appendChild(summary);
			details.appendChild(body);
			activeActivityEl = details;
		}
		if (activeAssistantEl && activeAssistantEl.parentNode === messagesEl) {
			messagesEl.insertBefore(activeActivityEl, activeAssistantEl);
		} else {
			messagesEl.appendChild(activeActivityEl);
		}
		activeActivityEl.querySelector('.activity-text').textContent = text || 'Working...';
		renderLiveTaskRows();
		const updateTimer = () => {
			if (!activeActivityEl) return;
			const sec = ((Date.now() - activityStartedAt) / 1000).toFixed(1);
			activeActivityEl.querySelector('.activity-timer').textContent = sec + 's';
		};
		updateTimer();
		if (!activityTimerId) {
			activityTimerId = setInterval(updateTimer, 200);
		}
		messagesEl.scrollTop = messagesEl.scrollHeight;
	}

	function createWalkthroughElement(wt) {
		const card = document.createElement('details');
		card.className = 'task-dropdown';
		card.open = false;
		const summary = document.createElement('summary');
		const dot = document.createElement('span');
		const hasErr = Array.isArray(wt.steps) && wt.steps.some(s => !s.ok);
		dot.className = hasErr ? 'task-status-dot err' : 'task-status-dot';
		dot.textContent = hasErr ? '!' : '✓';
		const title = document.createElement('span');
		title.className = 'activity-text';
		const stepCount = Array.isArray(wt.steps) ? wt.steps.length : 0;
		title.textContent = (wt.projectName ? wt.projectName + ' · ' : '') + (stepCount ? stepCount + ' action(s)' : 'Completed');
		const timer = document.createElement('span');
		timer.className = 'activity-timer';
		timer.textContent = (wt.durationSec || '0.0') + 's';
		summary.appendChild(dot);
		summary.appendChild(title);
		summary.appendChild(timer);
		card.appendChild(summary);

		const body = document.createElement('div');
		body.className = 'task-dropdown-body';
		if (wt.task) {
			const taskEl = document.createElement('div');
			taskEl.className = 'walkthrough-task';
			taskEl.textContent = 'Task: ' + wt.task;
			body.appendChild(taskEl);
		}
		if (Array.isArray(wt.steps) && wt.steps.length) {
			const list = document.createElement('div');
			list.className = 'walkthrough-steps';
			for (const s of wt.steps) {
				const row = document.createElement('div');
				row.className = s.ok ? 'wt-step' : 'wt-step err';
				const icon = document.createElement('span');
				icon.textContent = s.ok ? '✓' : '✕';
				const lbl = document.createElement('span');
				lbl.textContent = s.label;
				row.appendChild(icon);
				row.appendChild(lbl);
				if (s.filePath) {
					const openBtn = document.createElement('button');
					openBtn.type = 'button';
					openBtn.className = 'wt-file-link';
					openBtn.textContent = 'Open';
					openBtn.addEventListener('click', () => vscode.postMessage({ type: 'openFile', path: s.filePath }));
					row.appendChild(openBtn);
				}
				list.appendChild(row);
			}
			body.appendChild(list);
		}
		card.appendChild(body);
		return card;
	}

	function autoResizePrompt() {
		promptEl.style.height = 'auto';
		const maxH = Math.round(window.innerHeight * 0.55);
		const nextH = Math.max(54, promptEl.scrollHeight);
		if (maxH > 54 && nextH > maxH) {
			promptEl.style.height = maxH + 'px';
			promptEl.style.overflowY = 'auto';
		} else {
			promptEl.style.height = nextH + 'px';
			promptEl.style.overflowY = 'hidden';
		}
	}

	function renderAttachments() {
		attachmentsEl.innerHTML = '';
		attachmentsEl.hidden = pendingImages.length === 0;
		pendingImages.forEach((img, idx) => {
			const wrap = document.createElement('div');
			wrap.className = 'att-thumb';
			wrap.title = img.name || 'Dropped image';
			const el = document.createElement('img');
			el.src = img.dataUrl;
			el.alt = img.name || 'image';
			const rm = document.createElement('button');
			rm.type = 'button';
			rm.className = 'att-remove';
			rm.textContent = '×';
			rm.title = 'Remove image';
			rm.addEventListener('click', () => {
				pendingImages.splice(idx, 1);
				renderAttachments();
			});
			wrap.appendChild(el);
			wrap.appendChild(rm);
			attachmentsEl.appendChild(wrap);
		});
	}

	function addPendingImage(name, dataUrl) {
		if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
		if (pendingImages.length >= 6) return;
		pendingImages.push({ name: name || 'image', dataUrl });
		renderAttachments();
	}

	function readDroppedImageFile(file) {
		if (!file) return false;
		const isImgMime = file.type && file.type.startsWith('image/');
		const isImgExt = new RegExp('\\\\.(png|jpe?g|gif|webp|bmp|svg)$', 'i').test(file.name || '');
		if (!isImgMime && !isImgExt) return false;
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string') {
				addPendingImage(file.name, reader.result);
			}
		};
		reader.readAsDataURL(file);
		return true;
	}

	function extractImageSrcFromTransfer(dt) {
		const html = dt.getData('text/html') || '';
		const imgTagRe = new RegExp('<img[^>]+src=["\\\x27]([^"\\\x27]+)["\\\x27]', 'i');
		const match = html.match(imgTagRe);
		if (match && match[1]) {
			return match[1].replace(/&amp;/g, '&');
		}
		const imgUrlRe = new RegExp('^(data:image/|https?://)|\\\\.(png|jpe?g|gif|webp|bmp|svg)(?:[?#]|$)', 'i');
		const uriList = (dt.getData('text/uri-list') || '')
			.split(new RegExp('\\\\r?\\\\n'))
			.find(line => line.trim() && !line.startsWith('#'));
		if (uriList && imgUrlRe.test(uriList.trim())) {
			return uriList.trim();
		}
		try {
			const codeFiles = JSON.parse(dt.getData('CodeFiles') || '[]');
			if (Array.isArray(codeFiles) && typeof codeFiles[0] === 'string') {
				return codeFiles[0];
			}
		} catch {
			// Ignore non-JSON CodeFiles payload
		}
		return '';
	}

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
			if (m.role === 'walkthrough' && m.walkthrough) {
				messagesEl.appendChild(createWalkthroughElement(m.walkthrough));
				continue;
			}
			const el = document.createElement('div');
			el.className = m.role === 'tool' ? 'tool-step' : ('msg ' + m.role);
			if (Array.isArray(m.images) && m.images.length) {
				const imgsWrap = document.createElement('div');
				imgsWrap.className = 'msg-images';
				for (const src of m.images) {
					const im = document.createElement('img');
					im.src = src;
					im.alt = 'Attached image';
					imgsWrap.appendChild(im);
				}
				el.appendChild(imgsWrap);
			}
			if (m.content) {
				const txt = document.createElement('div');
				txt.textContent = m.content;
				el.appendChild(txt);
			}
			if (m.role === 'assistant' && m.content && !streaming) {
				const fbRow = document.createElement('div');
				fbRow.className = 'fb-row';
				const goodBtn = document.createElement('button');
				goodBtn.className = 'fb-btn' + (m.feedback === 'good' ? ' good-active' : '');
				goodBtn.textContent = 'Good';
				goodBtn.onclick = () => {
					m.feedback = m.feedback === 'good' ? undefined : 'good';
					vscode.postMessage({ type: 'syncHistory', history });
					if (m.feedback) vscode.postMessage({ type: 'rateResponse', rating: 'good' });
					renderMessages();
				};
				const badBtn = document.createElement('button');
				badBtn.className = 'fb-btn' + (m.feedback === 'bad' ? ' bad-active' : '');
				badBtn.textContent = 'Bad work';
				badBtn.onclick = () => {
					m.feedback = m.feedback === 'bad' ? undefined : 'bad';
					vscode.postMessage({ type: 'syncHistory', history });
					if (m.feedback) vscode.postMessage({ type: 'rateResponse', rating: 'bad' });
					renderMessages();
				};
				fbRow.appendChild(goodBtn);
				fbRow.appendChild(badBtn);
				el.appendChild(fbRow);
			}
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
		const images = pendingImages.map(i => i.dataUrl);
		if (!text && !images.length) return;
		promptEl.value = '';
		autoResizePrompt();
		pendingImages = [];
		renderAttachments();
		const userContent = text || 'Analyze this image.';
		const priorMessages = history
			.filter(m => m.role === 'user' || m.role === 'assistant')
			.map(m => {
				const fb = m.role === 'assistant' && m.feedback
					? (m.feedback === 'good' ? ' [User feedback: Good]' : ' [User feedback: Bad work - fix/avoid this]')
					: '';
				return { role: m.role, content: m.content + fb, ...(m.images?.length ? { images: m.images } : {}) };
			});
		const userMsg = { role: 'user', content: userContent, ...(images.length ? { images } : {}) };
		currentTaskPrompt = userContent.slice(0, 180);
		currentTaskLogs = [];
		history.push(userMsg);
		history.push({ role: 'assistant', content: '' });
		renderMessages();
		const bubble = document.createElement('div');
		bubble.className = 'msg assistant';
		bubble.style.display = 'none';
		messagesEl.appendChild(bubble);
		activeAssistantEl = bubble;
		setStreaming(true);
		showActivityIndicator('Starting...', Date.now());
		vscode.postMessage({
			type: 'send',
			modelId: modelSelect.value,
			messages: [...priorMessages, userMsg]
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
		stopActivityIndicator();
		history = [];
		activeAssistantEl = null;
		setStreaming(false);
		renderMessages();
		vscode.postMessage({ type: 'clearHistory' });
	});
	memBtn.addEventListener('click', () => {
		memPanel.hidden = !memPanel.hidden;
		if (!memPanel.hidden) vscode.postMessage({ type: 'getMemoryReport' });
	});
	airToggleBtn.addEventListener('click', () => {
		const nextMode = memModeSelect.value === 'off' ? 'auto' : 'off';
		vscode.postMessage({ type: 'setMemoryMode', mode: nextMode });
	});
	memModeSelect.addEventListener('change', () => vscode.postMessage({ type: 'setMemoryMode', mode: memModeSelect.value }));
	memRefreshBtn.addEventListener('click', () => vscode.postMessage({ type: 'getMemoryReport' }));
	memCompressBtn.addEventListener('click', () => vscode.postMessage({ type: 'compressColdCache' }));
	memUnloadBtn.addEventListener('click', () => vscode.postMessage({ type: 'unloadOllamaModels' }));
	memApplyOllamaBtn.addEventListener('click', () => vscode.postMessage({ type: 'restartOllamaOptimized' }));
	promptEl.addEventListener('input', autoResizePrompt);
	window.addEventListener('resize', autoResizePrompt);
	promptEl.addEventListener('keydown', e => {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			sendPrompt();
		}
	});
	const rootEl = document.querySelector('.root');
	let dragDepth = 0;
	const setDragHighlight = on => composerEl.classList.toggle('drag-over', on);
	rootEl.addEventListener('dragenter', e => {
		e.preventDefault();
		dragDepth++;
		setDragHighlight(true);
	});
	rootEl.addEventListener('dragover', e => {
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
		setDragHighlight(true);
	});
	rootEl.addEventListener('dragleave', () => {
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) setDragHighlight(false);
	});
	rootEl.addEventListener('drop', e => {
		e.preventDefault();
		dragDepth = 0;
		setDragHighlight(false);
		const dt = e.dataTransfer;
		if (!dt) return;
		if (dt.files && dt.files.length) {
			let attached = false;
			for (const file of dt.files) {
				if (readDroppedImageFile(file)) attached = true;
			}
			if (attached) return;
		}
		const src = extractImageSrcFromTransfer(dt);
		if (src) {
			if (src.startsWith('data:image/')) {
				addPendingImage('image', src);
			} else {
				vscode.postMessage({ type: 'resolveDroppedImageUrl', url: src });
			}
			return;
		}
		const plain = dt.getData('text/plain');
		if (plain) {
			const start = promptEl.selectionStart || 0;
			const end = promptEl.selectionEnd || 0;
			promptEl.value = promptEl.value.slice(0, start) + plain + promptEl.value.slice(end);
			autoResizePrompt();
		}
	});

	function renderCanvasMedia(msg) {
		if (msg.kind === 'video') {
			const w = msg.width || 640, h = msg.height || 360;
			const durMs = Math.max(1000, Math.min(8000, (msg.durationSec || 3) * 1000));
			const canvas = document.createElement('canvas');
			canvas.width = w; canvas.height = h;
			const ctx = canvas.getContext('2d');
			const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
			const rec = new MediaRecorder(canvas.captureStream(24), { mimeType: mime });
			const chunks = [];
			rec.ondataavailable = ev => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
			rec.onstop = () => {
				const blob = new Blob(chunks, { type: 'video/webm' });
				const r = new FileReader();
				r.onload = () => vscode.postMessage({ type: 'mediaRendered', id: msg.id, dataUrl: r.result });
				r.readAsDataURL(blob);
			};
			rec.start();
			const start = performance.now();
			const label = String(msg.prompt || 'Athena Animation').slice(0, 48);
			const draw = () => {
				const t = Math.min(1, (performance.now() - start) / durMs);
				const grad = ctx.createLinearGradient(0, 0, w, h);
				grad.addColorStop(0, '#0f172a');
				grad.addColorStop(1, '#1e1b4b');
				ctx.fillStyle = grad;
				ctx.fillRect(0, 0, w, h);
				for (let i = 0; i < 6; i++) {
					const angle = t * Math.PI * 2 + i * 1.05;
					ctx.fillStyle = i % 2 === 0 ? 'rgba(56,189,248,0.28)' : 'rgba(129,140,248,0.28)';
					ctx.beginPath();
					ctx.arc(w / 2 + Math.cos(angle) * 90, h / 2 + Math.sin(angle * 1.5) * 45, 22 + i * 4, 0, Math.PI * 2);
					ctx.fill();
				}
				ctx.fillStyle = '#f8fafc';
				ctx.font = '600 20px sans-serif';
				ctx.textAlign = 'center';
				ctx.fillText(label, w / 2, h / 2 + 8);
				if (t < 1) requestAnimationFrame(draw);
				else rec.stop();
			};
			requestAnimationFrame(draw);
			return;
		}
		const img = new Image();
		img.onload = () => {
			const canvas = document.createElement('canvas');
			canvas.width = msg.width || 512;
			canvas.height = msg.height || 512;
			const ctx = canvas.getContext('2d');
			ctx.fillStyle = '#0f172a';
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
			vscode.postMessage({ type: 'mediaRendered', id: msg.id, dataUrl: canvas.toDataURL(msg.mimeType || 'image/png', 0.92) });
		};
		img.onerror = () => vscode.postMessage({ type: 'mediaRendered', id: msg.id, error: 'Failed to rasterize SVG image.' });
		img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(msg.svg || '');
	}

	window.addEventListener('message', ({ data }) => {
		if (data.type === 'renderMedia') {
			try {
				renderCanvasMedia(data);
			} catch (err) {
				vscode.postMessage({ type: 'mediaRendered', id: data.id, error: String(err && err.message || err) });
			}
		} else if (data.type === 'toggleMemoryPanel') {
			memPanel.hidden = !memPanel.hidden;
		} else if (data.type === 'memoryReport' && data.report) {
			const r = data.report;
			if (data.memoryMode) memModeSelect.value = data.memoryMode;
			const airOn = (data.memoryMode || memModeSelect.value) !== 'off';
			airToggleBtn.textContent = airOn ? 'Athena.Air: ON' : 'Athena.Air: OFF';
			airToggleBtn.className = airOn ? 'air-on' : 'air-off';
			memBtn.textContent = airOn ? 'Athena.Air: ON' : 'Athena.Air: OFF';
			const cs = data.cacheStats || {};
			const qa = data.quantAdvice;
			const loaded = r.ollama.loadedModels && r.ollama.loadedModels[0];
			window.__airSamples = window.__airSamples || {};
			if (loaded) {
				const tier = /14b/i.test(loaded.name) ? '14b' : (/3b|athena-pro/i.test(loaded.name) ? '3b' : (/7b/i.test(loaded.name) ? '7b' : ''));
				if (tier) {
					window.__airSamples[tier + '_' + (airOn ? 'on' : 'off')] = {
						name: loaded.name,
						ramMB: Math.round(loaded.ramMB || r.ollama.workingSetMB),
						vramMB: Math.round(loaded.vramMB || (r.gpu ? r.gpu.usedMB : 0)),
						totalMB: Math.round((loaded.ramMB || 0) + (loaded.vramMB || 0)) || r.combinedWorkingSetMB,
					};
				}
			}
			const boxes = [
				['Athena RAM', r.athena.workingSetMB + ' MB (' + r.athena.processes + ' procs)'],
				['Ollama RAM', r.ollama.workingSetMB + ' MB (' + (loaded ? loaded.name : 'idle') + ')'],
				['Combined / System', r.combinedWorkingSetMB + ' MB · Free ' + (r.system.freeMB / 1024).toFixed(1) + ' GB'],
				['GPU VRAM', r.gpu ? (r.gpu.usedMB + '/' + r.gpu.totalMB + ' MB') : 'No NVIDIA GPU'],
				['Swap / Pagefile', r.swap.usedMB + '/' + r.swap.totalMB + ' MB'],
				['OS Compression', r.compression.algorithm],
				['Zstd Hot/Cold Cache', airOn ? ('Hot ' + (cs.hotEntries || 0) + ' · Cold ' + (cs.coldEntries || 0) + ' (' + (cs.ratioPct || 0) + '% saved)') : 'Disabled (Air OFF)'],
				['KV Cache / Fit', (data.ollamaEnv ? data.ollamaEnv.OLLAMA_KV_CACHE_TYPE : 'q8_0') + (qa ? ' · ' + qa.recommendedQuant : '')],
			];
			memGrid.innerHTML = '';
			for (const [k, v] of boxes) {
				const d = document.createElement('div');
				d.className = 'mem-box';
				const b = document.createElement('b');
				b.textContent = k;
				const s = document.createElement('span');
				s.textContent = v;
				d.appendChild(b);
				d.appendChild(s);
				memGrid.appendChild(d);
			}
			const fmtSample = (k, estRam, estVram) => {
				const s = window.__airSamples[k];
				return s ? (s.ramMB + ' MB RAM / ' + s.vramMB + ' MB VRAM (live)') : ('~' + estRam + ' MB RAM / ~' + estVram + ' MB VRAM (est)');
			};
			memCompare.innerHTML =
				'<tr><th>Tier</th><th>Athena.Air OFF (f16 KV)</th><th>Athena.Air ON (q4/q8 KV + mmap)</th></tr>' +
				'<tr><td><b>3B</b></td><td>' + fmtSample('3b_off', 1800, 2300) + '</td><td>' + fmtSample('3b_on', 1200, 1950) + '</td></tr>' +
				'<tr><td><b>14B</b></td><td>' + fmtSample('14b_off', 8200, 4050) + '</td><td>' + fmtSample('14b_on', 6100, 3650) + '</td></tr>';
			const warns = [...(r.recommendations || []), ...(qa && qa.warning ? [qa.warning] : [])];
			memRecs.textContent = warns.join(' | ');
		} else if (data.type === 'resolvedImage') {
			addPendingImage(data.name, data.dataUrl);
		} else if (data.type === 'projectContext') {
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
		} else if (data.type === 'usageStatus') {
			const pills = [];
			if (data.mode === 'api') pills.push('<span class="usage-pill api">&#128273; API: ' + escapeHtml(data.modelLabel || '') + '</span>');
			else if (data.mode === 'ollama') pills.push('<span class="usage-pill">&#129433; Ollama: ' + escapeHtml(data.modelLabel || '') + '</span>');
			if (data.savedApiCount > 0 && data.mode !== 'api') pills.push('<span class="usage-pill api">&#128273; APIs (' + data.savedApiCount + ')</span>');
			if (data.mcpActive) pills.push('<span class="usage-pill mcp">&#9881; MCP Active: ' + escapeHtml(data.mcpActive) + '</span>');
			else if (data.mcpCount > 0) pills.push('<span class="usage-pill mcp">&#9881; MCP (' + data.mcpCount + ' tools)</span>');
			if (data.apiLimitText) pills.push('<span class="usage-pill limit" title="' + escapeHtml(data.apiLimitText) + '">&#9888; API Limit Reached</span>');
			usageIndicators.innerHTML = pills.join('');
			usageIndicators.hidden = pills.length === 0;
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
			} else if (prev && [...modelSelect.options].some(o => o.value === prev)) {
				modelSelect.value = prev;
			} else if (data.selectedModelId || window.__athenaRestoreModelId) {
				const wanted = data.selectedModelId || window.__athenaRestoreModelId;
				const norm = s => String(s || '').replace(/^ollama-disk:/, 'ollama:');
				const targetNorm = norm(wanted);
				const optMatch = [...modelSelect.options].find(o => o.value === wanted || norm(o.value) === targetNorm);
				if (optMatch) modelSelect.value = optMatch.value;
				window.__athenaRestoreModelId = '';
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
		} else if (data.type === 'activity') {
			showActivityIndicator(data.text, data.startedAt);
		} else if (data.type === 'walkthrough') {
			stopActivityIndicator();
			history.push({ role: 'walkthrough', content: '', walkthrough: data });
			const wtEl = createWalkthroughElement(data);
			if (activeAssistantEl && activeAssistantEl.parentNode === messagesEl) {
				messagesEl.insertBefore(wtEl, activeAssistantEl);
			} else {
				messagesEl.appendChild(wtEl);
			}
			messagesEl.scrollTop = messagesEl.scrollHeight;
		} else if (data.type === 'toolStep') {
			if (currentTaskLogs.length && currentTaskLogs[currentTaskLogs.length - 1].pending) {
				currentTaskLogs[currentTaskLogs.length - 1].pending = false;
			}
			currentTaskLogs.push({ text: data.text, error: Boolean(data.error), pending: !data.error });
			renderLiveTaskRows();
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
			stopActivityIndicator();
			if (history.length && history[history.length - 1].role === 'assistant' && !history[history.length - 1].content) {
				history.pop();
			}
			history.push({ role: 'error', content: data.message });
			renderMessages();
			setStreaming(false);
		} else if (data.type === 'done') {
			stopActivityIndicator();
			activityStartedAt = 0;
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

