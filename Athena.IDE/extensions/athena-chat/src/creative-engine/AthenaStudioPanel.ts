/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { CreativeEngine } from './core/CreativeEngine.js';
import { OperatingMode } from './types/creative-engine.types.js';

export class AthenaStudioPanel {
	private static instance: AthenaStudioPanel | undefined;
	private readonly panel: vscode.WebviewPanel;
	private readonly disposables: vscode.Disposable[] = [];

	private constructor(
		private readonly engine: CreativeEngine,
		extensionUri: vscode.Uri,
	) {
		this.panel = vscode.window.createWebviewPanel(
			'athena.studio',
			'Athena Studio',
			vscode.ViewColumn.One,
			{
				enableScripts: true,
				retainContextWhenHidden: true,
				localResourceRoots: [extensionUri, vscode.Uri.file(engine.assets.getAssetsRoot())],
			},
		);

		this.panel.webview.html = this.getHtml();

		const unsubProgress = this.engine.queue.onProgress(evt => {
			void this.panel.webview.postMessage({ type: 'jobProgress', progress: evt });
			if (evt.status === 'completed' || evt.status === 'failed' || evt.status === 'cancelled') {
				void this.pushState();
			}
		});
		this.disposables.push({ dispose: unsubProgress });

		this.panel.webview.onDidReceiveMessage(
			async msg => {
				await this.handleMessage(msg);
			},
			undefined,
			this.disposables,
		);

		this.panel.onDidDispose(() => {
			AthenaStudioPanel.instance = undefined;
			for (const d of this.disposables) {
				d.dispose();
			}
		});

		void this.pushState();
	}

	public static show(engine: CreativeEngine, extensionUri: vscode.Uri): AthenaStudioPanel {
		if (AthenaStudioPanel.instance) {
			AthenaStudioPanel.instance.panel.reveal(vscode.ViewColumn.One);
			return AthenaStudioPanel.instance;
		}
		AthenaStudioPanel.instance = new AthenaStudioPanel(engine, extensionUri);
		return AthenaStudioPanel.instance;
	}

	private async pushState(): Promise<void> {
		const [hw, providers, setup] = await Promise.all([
			this.engine.hardware.detect(),
			this.engine.registry.listStatuses(),
			this.engine.setupValidator.validate(),
		]);
		const install = this.engine.comfy.detectInstallation();
		const extraDirs = install ? [install.modelsDir] : [];
		const models = this.engine.models.listCatalog(extraDirs).map(m => ({
			...m,
			compatibility: this.engine.models.checkCompatibility(m.id, hw, extraDirs),
		}));
		const assets = this.engine.assets.listAssets().map(a => ({
			...a,
			webviewUri: this.panel.webview.asWebviewUri(vscode.Uri.file(a.filePath)).toString(),
		}));
		const jobs = this.engine.queue.listJobs();

		void this.panel.webview.postMessage({
			type: 'state',
			hw,
			providers,
			models,
			assets,
			jobs,
			setup,
		});
	}

	private async handleMessage(msg: Record<string, unknown>): Promise<void> {
		switch (msg.type) {
			case 'refresh':
				await this.pushState();
				break;
			case 'generateImage': {
				const mode = (msg.mode as OperatingMode) || 'hybrid';
				this.engine.queue.enqueue({
					kind: 'image',
					operation: (msg.operation as 'txt2img') || 'txt2img',
					prompt: String(msg.prompt || ''),
					negativePrompt: msg.negativePrompt ? String(msg.negativePrompt) : undefined,
					modelId: msg.modelId ? String(msg.modelId) : undefined,
					providerId: msg.providerId ? String(msg.providerId) : undefined,
					mode,
					width: Number(msg.width) || 1024,
					height: Number(msg.height) || 1024,
					seed: msg.seed !== undefined && msg.seed !== '' ? Number(msg.seed) : undefined,
					steps: Number(msg.steps) || 20,
					cfgScale: Number(msg.cfgScale) || 7.5,
				});
				await this.pushState();
				break;
			}
			case 'generateVideo': {
				const mode = (msg.mode as OperatingMode) || 'hybrid';
				this.engine.queue.enqueue({
					kind: 'video',
					operation: (msg.operation as 'txt2vid') || 'txt2vid',
					prompt: String(msg.prompt || ''),
					negativePrompt: msg.negativePrompt ? String(msg.negativePrompt) : undefined,
					modelId: msg.modelId ? String(msg.modelId) : undefined,
					providerId: msg.providerId ? String(msg.providerId) : undefined,
					mode,
					width: Number(msg.width) || 768,
					height: Number(msg.height) || 512,
					durationSec: Number(msg.durationSec) || 4,
					fps: Number(msg.fps) || 16,
					seed: msg.seed !== undefined && msg.seed !== '' ? Number(msg.seed) : undefined,
				});
				await this.pushState();
				break;
			}
			case 'cancelJob':
				if (typeof msg.jobId === 'string') {
					this.engine.queue.cancelJob(msg.jobId);
					await this.pushState();
				}
				break;
			case 'saveApiKey':
				if (typeof msg.providerId === 'string' && typeof msg.apiKey === 'string') {
					await this.engine.credentials.setApiKey(msg.providerId, msg.apiKey);
					void vscode.window.showInformationMessage(`Saved API key for ${msg.providerId}.`);
					await this.pushState();
				}
				break;
			case 'deleteApiKey':
				if (typeof msg.providerId === 'string') {
					await this.engine.credentials.deleteApiKey(msg.providerId);
					void vscode.window.showInformationMessage(`Removed API key for ${msg.providerId}.`);
					await this.pushState();
				}
				break;
			case 'startComfyUI':
				await this.engine.comfy.startManagedProcess();
				await this.pushState();
				break;
			case 'revealAsset':
				if (typeof msg.filePath === 'string') {
					void vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(msg.filePath));
				}
				break;
			case 'deleteAsset':
				if (typeof msg.filePath === 'string') {
					this.engine.assets.deleteAsset(msg.filePath);
					await this.pushState();
				}
				break;
		}
	}

	private getHtml(): string {
		return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Athena Studio</title>
<style>
	:root {
		color-scheme: var(--vscode-color-scheme, dark);
		font-family: var(--vscode-font-family, system-ui, sans-serif);
		font-size: 13px;
	}
	body {
		margin: 0;
		padding: 16px;
		background: var(--vscode-editor-background);
		color: var(--vscode-editor-foreground);
	}
	.header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 12px; margin-bottom: 16px; }
	.tabs { display: flex; gap: 8px; }
	.tab { padding: 6px 14px; border: 1px solid var(--vscode-button-border, transparent); background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); cursor: pointer; border-radius: 4px; }
	.tab.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
	.grid { display: grid; grid-template-columns: 340px 1fr; gap: 16px; }
	@media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
	.card { background: var(--vscode-sideBar-background); border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 12px; margin-bottom: 12px; }
	label { display: block; font-weight: 600; margin: 8px 0 4px; }
	textarea, input, select { width: 100%; box-sizing: border-box; padding: 6px 8px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, #444); border-radius: 4px; }
	button.primary { width: 100%; margin-top: 12px; padding: 8px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 4px; cursor: pointer; font-weight: 600; }
	button.secondary { padding: 5px 10px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 4px; cursor: pointer; }
	.assets { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; }
	.asset-card { border: 1px solid var(--vscode-panel-border); border-radius: 6px; overflow: hidden; background: var(--vscode-editor-background); }
	.asset-card img, .asset-card video { width: 100%; height: 140px; object-fit: cover; display: block; }
	.asset-meta { padding: 8px; font-size: 11px; }
	.badge { display: inline-block; padding: 2px 6px; border-radius: 3px; font-size: 11px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
</style>
</head>
<body>
	<div class="header">
		<div>
			<h2 style="margin:0;">ATHENA STUDIO</h2>
			<small id="hwSummary">Detecting hardware...</small>
		</div>
		<div class="tabs">
			<button class="tab active" onclick="switchTab('image')">IMAGE STUDIO</button>
			<button class="tab" onclick="switchTab('video')">VIDEO STUDIO</button>
			<button class="tab" onclick="switchTab('models')">MODELS &amp; SETUP</button>
			<button class="tab" onclick="switchTab('cloud')">CLOUD KEYS</button>
		</div>
	</div>

	<div id="tab-image" class="grid">
		<div class="card">
			<label>Mode</label>
			<select id="imgMode"><option value="hybrid">Hybrid (Local First)</option><option value="local">Local Only (ComfyUI)</option><option value="cloud">Cloud Only</option></select>
			<label>Prompt</label>
			<textarea id="imgPrompt" rows="4" placeholder="Describe the image you want to generate..."></textarea>
			<label>Negative Prompt</label>
			<input id="imgNeg" placeholder="blurry, low quality, watermark" />
			<label>Model</label>
			<select id="imgModel"></select>
			<label>Resolution</label>
			<select id="imgRes"><option value="512x512">512 x 512</option><option value="1024x1024" selected>1024 x 1024</option><option value="1280x720">1280 x 720 (16:9)</option></select>
			<label>Seed (optional)</label>
			<input id="imgSeed" type="number" placeholder="Random" />
			<button class="primary" onclick="submitImage()">Generate Image</button>
		</div>
		<div>
			<div class="card">
				<strong>Queue &amp; Live Progress</strong>
				<div id="queueList" style="margin-top:8px;">No active jobs.</div>
			</div>
			<div class="card">
				<strong>Generated Assets</strong>
				<div id="assetGrid" class="assets" style="margin-top:8px;"></div>
			</div>
		</div>
	</div>

	<div id="tab-video" class="grid" style="display:none;">
		<div class="card">
			<label>Mode</label>
			<select id="vidMode"><option value="hybrid">Hybrid (Local First)</option><option value="local">Local Only (ComfyUI)</option><option value="cloud">Cloud Only</option></select>
			<label>Prompt</label>
			<textarea id="vidPrompt" rows="4" placeholder="Describe the video scene and motion..."></textarea>
			<label>Model</label>
			<select id="vidModel"></select>
			<label>Duration (sec)</label>
			<input id="vidDuration" type="number" value="4" min="1" max="10" />
			<label>FPS</label>
			<input id="vidFps" type="number" value="16" min="8" max="30" />
			<button class="primary" onclick="submitVideo()">Generate Video</button>
		</div>
		<div class="card">
			<strong>Video Output &amp; Queue</strong>
			<div id="vidQueueNote" style="margin-top:8px;">Submitted video jobs appear in the shared queue.</div>
		</div>
	</div>

	<div id="tab-models" class="card" style="display:none;">
		<div style="display:flex;justify-content:space-between;align-items:center;">
			<strong>Local Backend &amp; Model Catalog</strong>
			<button class="secondary" onclick="vscode.postMessage({type:'startComfyUI'})">Start ComfyUI</button>
		</div>
		<div id="setupStatus" style="margin:8px 0;"></div>
		<div id="modelList"></div>
	</div>

	<div id="tab-cloud" class="card" style="display:none;">
		<strong>Cloud Provider API Keys (Stored in OS Keychain)</strong>
		<label>OpenAI Images API Key</label>
		<div style="display:flex;gap:8px;">
			<input id="openaiKey" type="password" placeholder="sk-..." />
			<button class="secondary" onclick="saveKey('openai-images', 'openaiKey')">Save</button>
			<button class="secondary" onclick="deleteKey('openai-images')">Remove</button>
		</div>
		<label>Luma Dream Machine API Key</label>
		<div style="display:flex;gap:8px;">
			<input id="lumaKey" type="password" placeholder="luma-..." />
			<button class="secondary" onclick="saveKey('luma-video', 'lumaKey')">Save</button>
			<button class="secondary" onclick="deleteKey('luma-video')">Remove</button>
		</div>
	</div>

<script>
	const vscode = acquireVsCodeApi();
	function switchTab(name) {
		for (const t of ['image', 'video', 'models', 'cloud']) {
			document.getElementById('tab-' + t).style.display = t === name ? (t === 'image' || t === 'video' ? 'grid' : 'block') : 'none';
		}
		document.querySelectorAll('.tab').forEach((el, idx) => {
			el.classList.toggle('active', ['image', 'video', 'models', 'cloud'][idx] === name);
		});
	}
	function submitImage() {
		const [w, h] = document.getElementById('imgRes').value.split('x').map(Number);
		vscode.postMessage({
			type: 'generateImage',
			mode: document.getElementById('imgMode').value,
			prompt: document.getElementById('imgPrompt').value,
			negativePrompt: document.getElementById('imgNeg').value,
			modelId: document.getElementById('imgModel').value,
			width: w,
			height: h,
			seed: document.getElementById('imgSeed').value
		});
	}
	function submitVideo() {
		vscode.postMessage({
			type: 'generateVideo',
			mode: document.getElementById('vidMode').value,
			prompt: document.getElementById('vidPrompt').value,
			modelId: document.getElementById('vidModel').value,
			durationSec: Number(document.getElementById('vidDuration').value),
			fps: Number(document.getElementById('vidFps').value)
		});
	}
	function saveKey(providerId, inputId) {
		vscode.postMessage({ type: 'saveApiKey', providerId, apiKey: document.getElementById(inputId).value });
		document.getElementById(inputId).value = '';
	}
	function deleteKey(providerId) {
		vscode.postMessage({ type: 'deleteApiKey', providerId });
	}
	window.addEventListener('message', event => {
		const msg = event.data;
		if (msg.type === 'state') {
			const hw = msg.hw;
			document.getElementById('hwSummary').textContent = hw.os + ' | ' + hw.gpuModel + ' (' + Math.round(hw.vramMb/1024) + 'GB VRAM) | Tier: ' + hw.tier.toUpperCase();
			const imgSel = document.getElementById('imgModel');
			const vidSel = document.getElementById('vidModel');
			imgSel.innerHTML = '';
			vidSel.innerHTML = '';
			for (const m of msg.models) {
				const opt = document.createElement('option');
				opt.value = m.id;
				opt.textContent = m.name + ' [' + (m.installed ? 'Installed' : 'Not Installed') + ']';
				if (m.kind === 'image') imgSel.appendChild(opt); else vidSel.appendChild(opt);
			}
			document.getElementById('setupStatus').innerHTML =
				'<span class="badge">ComfyUI: ' + (msg.setup.comfyUiRunning ? 'Running' : msg.setup.comfyUiDetected ? 'Stopped' : 'Not Found') + '</span> ' +
				'<span class="badge">Installed Models: ' + msg.setup.installedModelsCount + '</span>';
			document.getElementById('modelList').innerHTML = msg.models.map(m =>
				'<div style="padding:6px 0;border-bottom:1px solid var(--vscode-panel-border);">' +
				'<strong>' + m.name + '</strong> (' + m.kind + ') — <small>' + m.license + '</small><br/>' +
				'<small>Min VRAM: ' + (m.minVramMb/1024).toFixed(1) + 'GB | Size: ' + (m.downloadSizeMb/1024).toFixed(1) + 'GB | ' +
				(m.compatibility?.compatible ? 'Compatible' : 'Incompatible: ' + (m.compatibility?.reason || '')) + '</small></div>'
			).join('');
			document.getElementById('queueList').innerHTML = msg.jobs.length ? msg.jobs.map(j =>
				'<div style="padding:4px 0;">[' + j.status + '] ' + j.progress + '% — ' + j.request.prompt.slice(0, 60) +
				(j.error ? ' <span style="color:var(--vscode-errorForeground);">(' + j.error + ')</span>' : '') + '</div>'
			).join('') : 'No jobs in queue.';
			document.getElementById('assetGrid').innerHTML = msg.assets.map(a =>
				'<div class="asset-card">' +
				(a.kind === 'video' ? '<video src="' + a.webviewUri + '" controls></video>' : '<img src="' + a.webviewUri + '" />') +
				'<div class="asset-meta"><strong>' + a.fileName + '</strong><br/>' + a.modelId + '</div></div>'
			).join('');
		}
	});
	vscode.postMessage({ type: 'refresh' });
</script>
</body>
</html>`;
	}
}
