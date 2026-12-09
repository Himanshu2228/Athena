/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CredentialManager } from '../../security/CredentialManager.js';
import {
	GenerationProvider,
	ProviderStatus,
	VideoGenerationRequest,
} from '../../types/creative-engine.types.js';

export class CloudVideoProvider implements GenerationProvider {
	public readonly id = 'luma-video';
	public readonly name = 'Luma Dream Machine (Cloud)';
	public readonly kind = 'cloud' as const;
	public readonly supportsImage = false;
	public readonly supportsVideo = true;

	constructor(private readonly credentials: CredentialManager) {}

	public async checkAvailability(): Promise<ProviderStatus> {
		const hasKey = await this.credentials.hasApiKey(this.id);
		return {
			id: this.id,
			name: this.name,
			kind: 'cloud',
			supportsImage: false,
			supportsVideo: true,
			available: hasKey,
			reason: hasKey ? undefined : 'API key not configured.',
			endpoint: 'https://api.lumalabs.ai/dream-machine/v1/generations',
		};
	}

	public async generateVideo(
		req: VideoGenerationRequest,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<{ files: Array<{ buffer: Buffer; ext: string }>; seed: number; costUsd?: number }> {
		const key = await this.credentials.getApiKey(this.id);
		if (!key) {
			throw new Error('Luma API key is not configured.');
		}

		onProgress(10, 'Submitting video job to Luma Dream Machine');
		const createRes = await fetch('https://api.lumalabs.ai/dream-machine/v1/generations', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${key}`,
			},
			body: JSON.stringify({
				prompt: req.prompt,
				aspect_ratio: req.aspectRatio || '16:9',
			}),
			signal,
		});

		if (!createRes.ok) {
			const errText = await createRes.text();
			throw new Error(`Luma API error (${createRes.status}): ${errText}`);
		}

		const created = (await createRes.json()) as { id: string };
		const genId = created.id;

		while (!signal.aborted) {
			await new Promise(r => setTimeout(r, 3000));
			const pollRes = await fetch(`https://api.lumalabs.ai/dream-machine/v1/generations/${genId}`, {
				headers: { Authorization: `Bearer ${key}` },
				signal,
			});
			if (!pollRes.ok) {
				continue;
			}
			const state = (await pollRes.json()) as { state?: string; assets?: { video?: string }; failure_reason?: string };
			if (state.state === 'failed') {
				throw new Error(`Luma video generation failed: ${state.failure_reason || 'Unknown error'}`);
			}
			if (state.state === 'completed' && state.assets?.video) {
				onProgress(90, 'Downloading generated video');
				const vidRes = await fetch(state.assets.video, { signal });
				if (!vidRes.ok) {
					throw new Error(`Failed to download video asset (${vidRes.status}).`);
				}
				const buf = Buffer.from(await vidRes.arrayBuffer());
				onProgress(100, 'Completed');
				return {
					files: [{ buffer: buf, ext: '.mp4' }],
					seed: req.seed ?? 0,
					costUsd: 0.2,
				};
			}
			onProgress(50, `Cloud video status: ${state.state ?? 'processing'}`);
		}

		throw new Error('Video generation cancelled.');
	}
}
