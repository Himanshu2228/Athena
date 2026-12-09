/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AssetManager } from '../assets/AssetManager.js';
import { HardwareDetector } from '../hardware/HardwareDetector.js';
import { ModelManager } from '../models/ModelManager.js';
import { OpenAICloudImageProvider } from '../providers/cloud/CloudImageProvider.js';
import { CloudVideoProvider } from '../providers/cloud/CloudVideoProvider.js';
import { ComfyUIProvider } from '../providers/local/ComfyUIProvider.js';
import { GenerationQueue } from '../queue/GenerationQueue.js';
import { CredentialManager, SecretStorageLike } from '../security/CredentialManager.js';
import { PermissionManager } from '../security/PermissionManager.js';
import { SetupValidator } from '../setup/SetupValidator.js';
import {
	GenerationProgress,
	GenerationRequest,
	GenerationResult,
} from '../types/creative-engine.types.js';
import { GenerationOrchestrator } from './GenerationOrchestrator.js';
import { ProviderRegistry } from './ProviderRegistry.js';

export class CreativeEngine {
	public readonly hardware = new HardwareDetector();
	public readonly credentials: CredentialManager;
	public readonly permissions = new PermissionManager();
	public readonly assets: AssetManager;
	public readonly models = new ModelManager();
	public readonly comfy = new ComfyUIProvider();
	public readonly openaiImage: OpenAICloudImageProvider;
	public readonly lumaVideo: CloudVideoProvider;
	public readonly registry = new ProviderRegistry();
	public readonly orchestrator: GenerationOrchestrator;
	public readonly queue: GenerationQueue;
	public readonly setupValidator: SetupValidator;

	constructor(projectRoot: string, secretStorage?: SecretStorageLike) {
		this.credentials = new CredentialManager(secretStorage);
		this.assets = new AssetManager(projectRoot);
		this.openaiImage = new OpenAICloudImageProvider(this.credentials);
		this.lumaVideo = new CloudVideoProvider(this.credentials);

		this.registry.register(this.comfy);
		this.registry.register(this.openaiImage);
		this.registry.register(this.lumaVideo);

		this.orchestrator = new GenerationOrchestrator(
			this.registry,
			this.hardware,
			this.models,
			this.assets,
			this.permissions,
		);

		this.queue = new GenerationQueue((job, onProgress, signal) =>
			this.orchestrator.executeJob(job, onProgress, signal),
		);

		this.setupValidator = new SetupValidator(this.hardware, this.comfy, this.models);
	}

	public setProjectRoot(projectRoot: string): void {
		this.assets.setProjectRoot(projectRoot);
	}

	public async generateAndWait(
		request: GenerationRequest,
		onProgress?: (evt: GenerationProgress) => void,
	): Promise<GenerationResult> {
		const job = this.queue.enqueue(request);
		return await new Promise<GenerationResult>((resolve, reject) => {
			const unsub = this.queue.onProgress(evt => {
				if (evt.jobId !== job.id) {
					return;
				}
				onProgress?.(evt);
				if (evt.status === 'completed') {
					unsub();
					const finished = this.queue.getJob(job.id);
					if (finished?.result) {
						resolve(finished.result);
					} else {
						reject(new Error('Job completed without result.'));
					}
				} else if (evt.status === 'failed' || evt.status === 'cancelled') {
					unsub();
					reject(new Error(evt.error || `Job ${evt.status}.`));
				}
			});
		});
	}

	public dispose(): void {
		this.comfy.stopManagedProcess();
	}
}
