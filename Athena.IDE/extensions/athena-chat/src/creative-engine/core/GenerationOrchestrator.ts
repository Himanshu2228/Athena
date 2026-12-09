/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AssetManager } from '../assets/AssetManager.js';
import { HardwareDetector } from '../hardware/HardwareDetector.js';
import { ModelManager } from '../models/ModelManager.js';
import { PermissionManager } from '../security/PermissionManager.js';
import {
	GenerationJob,
	GenerationProvider,
	GenerationRequest,
	GenerationResult,
	OperatingMode,
} from '../types/creative-engine.types.js';
import { ProviderRegistry } from './ProviderRegistry.js';

export class GenerationOrchestrator {
	constructor(
		private readonly registry: ProviderRegistry,
		private readonly hardware: HardwareDetector,
		private readonly models: ModelManager,
		private readonly assets: AssetManager,
		private readonly permissions: PermissionManager,
	) {}

	public async executeJob(
		job: GenerationJob,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<GenerationResult> {
		const start = Date.now();
		const req = job.request;
		const mode: OperatingMode = req.mode ?? 'hybrid';

		const provider = await this.selectProvider(req, mode);
		if (provider.kind === 'cloud' && mode !== 'cloud') {
			const authorized = await this.permissions.requestCloudAuthorization(
				provider.name,
				'Local generation is unavailable or unsuitable for this request.',
			);
			if (!authorized) {
				throw new Error('Cloud generation was not authorized by the user.');
			}
		}

		let rawResult: { files: Array<{ buffer: Buffer; ext: string }>; seed: number; costUsd?: number };
		if (req.kind === 'image') {
			if (!provider.generateImage) {
				throw new Error(`Provider "${provider.name}" does not support image generation.`);
			}
			rawResult = await provider.generateImage(req, onProgress, signal);
		} else {
			if (!provider.generateVideo) {
				throw new Error(`Provider "${provider.name}" does not support video generation.`);
			}
			rawResult = await provider.generateVideo(req, onProgress, signal);
		}

		const outputPaths: string[] = [];
		let firstMeta = undefined;

		for (let i = 0; i < rawResult.files.length; i++) {
			const file = rawResult.files[i];
			const explicitPath = i === 0 ? req.outputPath : undefined;
			const meta = this.assets.saveAsset(
				file.buffer,
				file.ext,
				{
					kind: req.kind,
					prompt: req.prompt,
					negativePrompt: req.negativePrompt,
					modelId: req.modelId || 'default',
					providerId: provider.id,
					isCloud: provider.kind === 'cloud',
					seed: rawResult.seed,
					width: req.width,
					height: req.height,
					durationSec: req.kind === 'video' ? req.durationSec : undefined,
					fps: req.kind === 'video' ? req.fps : undefined,
					sourceImagePath: req.sourceImagePath,
				},
				explicitPath,
			);
			outputPaths.push(meta.filePath);
			if (!firstMeta) {
				firstMeta = meta;
			}
		}

		if (!firstMeta) {
			throw new Error('Provider completed without producing any output files.');
		}

		return {
			jobId: job.id,
			kind: req.kind,
			providerId: provider.id,
			modelId: req.modelId || 'default',
			isCloud: provider.kind === 'cloud',
			outputPaths,
			seed: rawResult.seed,
			durationMs: Date.now() - start,
			costUsd: rawResult.costUsd,
			metadata: firstMeta,
		};
	}

	private async selectProvider(req: GenerationRequest, mode: OperatingMode): Promise<GenerationProvider> {
		if (req.providerId) {
			const explicit = this.registry.get(req.providerId);
			if (!explicit) {
				throw new Error(`Requested provider "${req.providerId}" is not registered.`);
			}
			return explicit;
		}

		const statuses = await this.registry.listStatuses();
		const supportsKind = (s: { supportsImage: boolean; supportsVideo: boolean }) =>
			req.kind === 'image' ? s.supportsImage : s.supportsVideo;

		if (mode === 'local') {
			const local = statuses.find(s => s.kind === 'local' && supportsKind(s) && s.available);
			if (!local) {
				const reason = statuses.find(s => s.kind === 'local')?.reason || 'No local provider available.';
				throw new Error(`Local mode selected, but local backend is unavailable: ${reason}`);
			}
			return this.registry.get(local.id)!;
		}

		if (mode === 'cloud') {
			const cloud = statuses.find(s => s.kind === 'cloud' && supportsKind(s) && s.available);
			if (!cloud) {
				throw new Error('Cloud mode selected, but no cloud provider with a valid API key is configured.');
			}
			return this.registry.get(cloud.id)!;
		}

		// Hybrid mode: prefer local if available and hardware-compatible
		const local = statuses.find(s => s.kind === 'local' && supportsKind(s) && s.available);
		if (local) {
			const hw = await this.hardware.detect();
			if (req.modelId) {
				const compat = this.models.checkCompatibility(req.modelId, hw);
				if (!compat || compat.compatible) {
					return this.registry.get(local.id)!;
				}
			} else {
				return this.registry.get(local.id)!;
			}
		}

		const cloud = statuses.find(s => s.kind === 'cloud' && supportsKind(s) && s.available);
		if (cloud && req.allowCloudFallback !== false) {
			return this.registry.get(cloud.id)!;
		}

		throw new Error(
			'No generation backend is currently available. Start ComfyUI locally or configure a cloud provider API key in Athena Studio.',
		);
	}
}
