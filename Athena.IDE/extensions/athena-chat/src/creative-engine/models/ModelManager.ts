/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { HardwareProfile, ModelCompatibility, ModelInfo } from '../types/creative-engine.types.js';
import { BUILTIN_MODEL_CATALOG } from './ModelCatalog.js';
import { evaluateModelCompatibility, recommendModelsForHardware } from './ModelCompatibility.js';
import { DownloadProgressEvent, ModelDownloader } from './ModelDownloader.js';

export class ModelManager {
	private readonly downloader = new ModelDownloader();
	private readonly activeDownloads = new Map<string, AbortController>();
	private modelsDir: string;

	constructor(customModelsDir?: string) {
		this.modelsDir = customModelsDir || path.join(os.homedir(), '.athena', 'models');
	}

	public setModelsDir(dir: string): void {
		this.modelsDir = dir;
	}

	public getModelsDir(): string {
		return this.modelsDir;
	}

	public listCatalog(comfyModelsDirs: string[] = []): ModelInfo[] {
		return BUILTIN_MODEL_CATALOG.map(m => {
			const localPath = this.findInstalledPath(m.filename, comfyModelsDirs);
			return {
				...m,
				installed: Boolean(localPath),
				localPath,
			};
		});
	}

	public getModel(modelId: string, comfyModelsDirs: string[] = []): ModelInfo | undefined {
		return this.listCatalog(comfyModelsDirs).find(m => m.id === modelId);
	}

	public checkCompatibility(modelId: string, hw: HardwareProfile, comfyModelsDirs: string[] = []): ModelCompatibility | undefined {
		const model = this.getModel(modelId, comfyModelsDirs);
		if (!model) {
			return undefined;
		}
		return evaluateModelCompatibility(model, hw);
	}

	public getRecommendations(hw: HardwareProfile, comfyModelsDirs: string[] = []): ModelInfo[] {
		return recommendModelsForHardware(this.listCatalog(comfyModelsDirs), hw);
	}

	public async downloadModel(
		modelId: string,
		onProgress: (evt: DownloadProgressEvent) => void,
		targetDir?: string,
	): Promise<string> {
		const model = BUILTIN_MODEL_CATALOG.find(m => m.id === modelId);
		if (!model) {
			throw new Error(`Unknown model ID: ${modelId}`);
		}
		const controller = new AbortController();
		this.activeDownloads.set(modelId, controller);
		const destDir = targetDir || path.join(this.modelsDir, 'checkpoints');
		const destPath = path.join(destDir, model.filename);
		try {
			return await this.downloader.download(model.downloadUrl, destPath, onProgress, controller.signal, model.sha256);
		} finally {
			this.activeDownloads.delete(modelId);
		}
	}

	public cancelDownload(modelId: string): boolean {
		const ctrl = this.activeDownloads.get(modelId);
		if (!ctrl) {
			return false;
		}
		ctrl.abort();
		this.activeDownloads.delete(modelId);
		return true;
	}

	public removeModel(modelId: string, comfyModelsDirs: string[] = []): boolean {
		const model = this.getModel(modelId, comfyModelsDirs);
		if (!model?.localPath || !fs.existsSync(model.localPath)) {
			return false;
		}
		fs.unlinkSync(model.localPath);
		return true;
	}

	public getStorageUsageMb(comfyModelsDirs: string[] = []): number {
		let totalBytes = 0;
		for (const m of this.listCatalog(comfyModelsDirs)) {
			if (m.localPath && fs.existsSync(m.localPath)) {
				try {
					totalBytes += fs.statSync(m.localPath).size;
				} catch {
					// Ignore stat errors
				}
			}
		}
		return Math.round(totalBytes / (1024 * 1024));
	}

	private findInstalledPath(filename: string, extraDirs: string[]): string | undefined {
		const candidates = [
			path.join(this.modelsDir, 'checkpoints', filename),
			path.join(this.modelsDir, filename),
			...extraDirs.map(d => path.join(d, filename)),
		];
		for (const p of candidates) {
			if (fs.existsSync(p)) {
				return p;
			}
		}
		return undefined;
	}
}
