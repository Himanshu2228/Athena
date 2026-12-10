/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChildProcess, spawn } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
	GenerationProvider,
	ImageGenerationRequest,
	ProviderStatus,
	VideoGenerationRequest,
} from '../../types/creative-engine.types.js';

export interface ComfyUIInstallation {
	installDir: string;
	pythonBin: string;
	mainPy: string;
	modelsDir: string;
}

export class ComfyUIProvider implements GenerationProvider {
	public readonly id = 'comfyui-local';
	public readonly name = 'ComfyUI (Local)';
	public readonly kind = 'local' as const;
	public readonly supportsImage = true;
	public readonly supportsVideo = true;

	private baseUrl = 'http://127.0.0.1:8188';
	private managedProcess?: ChildProcess;
	private customInstallDir?: string;

	public setBaseUrl(url: string): void {
		this.baseUrl = url.replace(/\/+$/, '');
	}

	public setInstallDir(dir: string): void {
		this.customInstallDir = dir;
	}

	public detectInstallation(): ComfyUIInstallation | undefined {
		const home = os.homedir();
		const candidates = [
			this.customInstallDir,
			path.join(home, 'ComfyUI'),
			path.join(home, '.athena', 'ComfyUI'),
			path.join(home, 'Documents', 'ComfyUI'),
			process.platform === 'win32' ? 'C:\\ComfyUI' : '/opt/ComfyUI',
			process.platform === 'win32' ? 'C:\\ComfyUI_windows_portable\\ComfyUI' : undefined,
		].filter((x): x is string => Boolean(x));

		for (const dir of candidates) {
			const mainPy = path.join(dir, 'main.py');
			if (!fs.existsSync(mainPy)) {
				continue;
			}
			const pythonCandidates = [
				path.join(dir, 'venv', 'Scripts', 'python.exe'),
				path.join(dir, 'venv', 'bin', 'python'),
				path.join(dir, '..', 'python_embeded', 'python.exe'),
				process.platform === 'win32' ? 'python' : 'python3',
			];
			const pythonBin = pythonCandidates.find(p => !path.isAbsolute(p) || fs.existsSync(p)) || 'python';
			return {
				installDir: dir,
				pythonBin,
				mainPy,
				modelsDir: path.join(dir, 'models', 'checkpoints'),
			};
		}
		return undefined;
	}

	public async isRunning(): Promise<boolean> {
		try {
			const res = await fetch(`${this.baseUrl}/system_stats`, { signal: AbortSignal.timeout(2000) });
			return res.ok;
		} catch {
			return false;
		}
	}

	public async startManagedProcess(): Promise<boolean> {
		if (await this.isRunning()) {
			return true;
		}
		const install = this.detectInstallation();
		if (!install) {
			return false;
		}
		const port = new URL(this.baseUrl).port || '8188';
		this.managedProcess = spawn(
			install.pythonBin,
			[install.mainPy, '--listen', '127.0.0.1', '--port', port],
			{
				cwd: install.installDir,
				windowsHide: true,
				stdio: ['ignore', 'pipe', 'pipe'],
			},
		);

		for (let i = 0; i < 30; i++) {
			await new Promise(r => setTimeout(r, 1000));
			if (await this.isRunning()) {
				return true;
			}
		}
		return false;
	}

	public stopManagedProcess(): void {
		if (this.managedProcess && !this.managedProcess.killed) {
			this.managedProcess.kill();
			this.managedProcess = undefined;
		}
	}

	public async checkAvailability(): Promise<ProviderStatus> {
		const running = await this.isRunning();
		if (running) {
			return {
				id: this.id,
				name: this.name,
				kind: 'local',
				supportsImage: true,
				supportsVideo: true,
				available: true,
				endpoint: this.baseUrl,
			};
		}
		const install = this.detectInstallation();
		return {
			id: this.id,
			name: this.name,
			kind: 'local',
			supportsImage: true,
			supportsVideo: true,
			available: false,
			reason: install
				? `ComfyUI installed at ${install.installDir} but not running.`
				: 'ComfyUI installation not detected on this machine.',
			endpoint: this.baseUrl,
		};
	}

	public async generateImage(
		req: ImageGenerationRequest,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<{ files: Array<{ buffer: Buffer; ext: string }>; seed: number }> {
		if (!(await this.isRunning())) {
			const started = await this.startManagedProcess();
			if (!started) {
				throw new Error('ComfyUI is not running and could not be started automatically.');
			}
		}

		const seed = req.seed ?? Math.floor(Math.random() * 2147483647);
		const workflow = this.buildImageWorkflow(req, seed);
		const files = await this.executeWorkflow(workflow, onProgress, signal);
		return { files, seed };
	}

	public async generateVideo(
		req: VideoGenerationRequest,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<{ files: Array<{ buffer: Buffer; ext: string }>; seed: number }> {
		if (!(await this.isRunning())) {
			const started = await this.startManagedProcess();
			if (!started) {
				throw new Error('ComfyUI is not running and could not be started automatically.');
			}
		}

		const seed = req.seed ?? Math.floor(Math.random() * 2147483647);
		const workflow = this.buildVideoWorkflow(req, seed);
		const files = await this.executeWorkflow(workflow, onProgress, signal);
		return { files, seed };
	}

	private async executeWorkflow(
		workflow: Record<string, unknown>,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<Array<{ buffer: Buffer; ext: string }>> {
		const clientId = crypto.randomUUID();
		const wsUrl = this.baseUrl.replace(/^http/i, 'ws') + `/ws?clientId=${clientId}`;

		let ws: WebSocket | undefined;
		if (typeof WebSocket !== 'undefined') {
			try {
				ws = new WebSocket(wsUrl);
				ws.addEventListener('message', event => {
					try {
						const msg = JSON.parse(String(event.data)) as { type?: string; data?: { value?: number; max?: number; node?: string } };
						if (msg.type === 'progress' && msg.data?.max) {
							const pct = Math.round(((msg.data.value ?? 0) / msg.data.max) * 100);
							onProgress(pct, `Running node ${msg.data.node ?? ''}`.trim());
						}
					} catch {
						// Ignore non-JSON WS frames
					}
				});
			} catch {
				// Fallback to HTTP polling
			}
		}

		const onAbort = () => {
			void fetch(`${this.baseUrl}/interrupt`, { method: 'POST' }).catch(() => {});
			ws?.close();
		};
		signal.addEventListener('abort', onAbort, { once: true });

		try {
			onProgress(5, 'Submitting workflow to ComfyUI');
			const promptRes = await fetch(`${this.baseUrl}/prompt`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ prompt: workflow, client_id: clientId }),
				signal,
			});

			if (!promptRes.ok) {
				const errText = await promptRes.text();
				throw new Error(`ComfyUI rejected workflow (${promptRes.status}): ${errText}`);
			}

			const { prompt_id: promptId } = (await promptRes.json()) as { prompt_id: string };
			if (!promptId) {
				throw new Error('ComfyUI did not return a prompt_id.');
			}

			// Poll /history/{promptId} until outputs appear
			while (!signal.aborted) {
				await new Promise(r => setTimeout(r, 1000));
				const histRes = await fetch(`${this.baseUrl}/history/${promptId}`, { signal });
				if (!histRes.ok) {
					continue;
				}
				const histData = (await histRes.json()) as Record<string, {
					status?: { status_str?: string; messages?: unknown[] };
					outputs?: Record<string, { images?: Array<{ filename: string; subfolder: string; type: string }>; gifs?: Array<{ filename: string; subfolder: string; type: string }> }>;
				}>;

				const entry = histData[promptId];
				if (!entry) {
					continue;
				}
				if (entry.status?.status_str === 'error') {
					throw new Error(`ComfyUI workflow failed: ${JSON.stringify(entry.status.messages ?? [])}`);
				}
				const outputs = entry.outputs;
				if (!outputs) {
					continue;
				}

				const downloaded: Array<{ buffer: Buffer; ext: string }> = [];
				for (const nodeOut of Object.values(outputs)) {
					const items = [...(nodeOut.images ?? []), ...(nodeOut.gifs ?? [])];
					for (const item of items) {
						const viewUrl = `${this.baseUrl}/view?filename=${encodeURIComponent(item.filename)}&subfolder=${encodeURIComponent(item.subfolder || '')}&type=${encodeURIComponent(item.type || 'output')}`;
						const imgRes = await fetch(viewUrl, { signal });
						if (imgRes.ok) {
							const buf = Buffer.from(await imgRes.arrayBuffer());
							const ext = path.extname(item.filename) || '.png';
							downloaded.push({ buffer: buf, ext });
						}
					}
				}
				if (downloaded.length > 0) {
					onProgress(100, 'Completed');
					return downloaded;
				}
			}

			throw new Error('Generation cancelled.');
		} finally {
			signal.removeEventListener('abort', onAbort);
			ws?.close();
		}
	}

	private buildImageWorkflow(req: ImageGenerationRequest, seed: number): Record<string, unknown> {
		const ckptName = req.modelId?.includes('sdxl')
			? 'sd_xl_base_1.0.safetensors'
			: req.modelId?.includes('flux-1-dev')
				? 'flux1-dev.safetensors'
				: req.modelId?.includes('flux')
					? 'flux1-schnell.safetensors'
					: req.modelId?.includes('z-image')
						? 'z_image_turbo.safetensors'
						: 'v1-5-pruned-emaonly.safetensors';

		return {
			'3': {
				class_type: 'KSampler',
				inputs: {
					seed,
					steps: req.steps ?? 20,
					cfg: req.cfgScale ?? 7.5,
					sampler_name: 'euler',
					scheduler: 'normal',
					denoise: req.operation === 'img2img' ? (req.denoiseStrength ?? 0.65) : 1.0,
					model: ['4', 0],
					positive: ['6', 0],
					negative: ['7', 0],
					latent_image: ['5', 0],
				},
			},
			'4': {
				class_type: 'CheckpointLoaderSimple',
				inputs: { ckpt_name: ckptName },
			},
			'5': {
				class_type: 'EmptyLatentImage',
				inputs: {
					width: req.width,
					height: req.height,
					batch_size: req.batchSize ?? 1,
				},
			},
			'6': {
				class_type: 'CLIPTextEncode',
				inputs: { text: req.prompt, clip: ['4', 1] },
			},
			'7': {
				class_type: 'CLIPTextEncode',
				inputs: { text: req.negativePrompt || 'blurry, low quality, watermark', clip: ['4', 1] },
			},
			'8': {
				class_type: 'VAEDecode',
				inputs: { samples: ['3', 0], vae: ['4', 2] },
			},
			'9': {
				class_type: 'SaveImage',
				inputs: { filename_prefix: 'Athena', images: ['8', 0] },
			},
		};
	}

	private buildVideoWorkflow(req: VideoGenerationRequest, seed: number): Record<string, unknown> {
		const ckptName = req.modelId?.includes('wan')
			? 'wan2.1_t2v_1.3B_bf16.safetensors'
			: req.modelId?.includes('hunyuan')
				? 'hunyuan_video_720_cfgdistill_fp8_e4m3fn.safetensors'
				: 'ltx-video-2b-v0.9.5.safetensors';

		const frameCount = Math.max(16, Math.round(req.durationSec * req.fps));
		return {
			'1': {
				class_type: 'CheckpointLoaderSimple',
				inputs: { ckpt_name: ckptName },
			},
			'2': {
				class_type: 'CLIPTextEncode',
				inputs: { text: req.prompt, clip: ['1', 1] },
			},
			'3': {
				class_type: 'CLIPTextEncode',
				inputs: { text: req.negativePrompt || 'blurry, distorted, static', clip: ['1', 1] },
			},
			'4': {
				class_type: 'EmptyLatentImage',
				inputs: { width: req.width, height: req.height, batch_size: frameCount },
			},
			'5': {
				class_type: 'KSampler',
				inputs: {
					seed,
					steps: req.steps ?? 20,
					cfg: req.cfgScale ?? 6.0,
					sampler_name: 'euler',
					scheduler: 'normal',
					denoise: 1.0,
					model: ['1', 0],
					positive: ['2', 0],
					negative: ['3', 0],
					latent_image: ['4', 0],
				},
			},
			'6': {
				class_type: 'VAEDecode',
				inputs: { samples: ['5', 0], vae: ['1', 2] },
			},
			'7': {
				class_type: 'SaveAnimatedWEBP',
				inputs: { filename_prefix: 'AthenaVideo', fps: req.fps, lossless: false, quality: 85, method: 'default', images: ['6', 0] },
			},
		};
	}
}
