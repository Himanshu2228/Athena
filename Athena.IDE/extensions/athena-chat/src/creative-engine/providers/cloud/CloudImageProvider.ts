/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CredentialManager } from '../../security/CredentialManager.js';
import {
	GenerationProvider,
	ImageGenerationRequest,
	ProviderStatus,
} from '../../types/creative-engine.types.js';

export class OpenAICloudImageProvider implements GenerationProvider {
	public readonly id = 'openai-images';
	public readonly name = 'OpenAI Images (Cloud)';
	public readonly kind = 'cloud' as const;
	public readonly supportsImage = true;
	public readonly supportsVideo = false;

	constructor(private readonly credentials: CredentialManager) {}

	public async checkAvailability(): Promise<ProviderStatus> {
		const hasKey = await this.credentials.hasApiKey(this.id);
		return {
			id: this.id,
			name: this.name,
			kind: 'cloud',
			supportsImage: true,
			supportsVideo: false,
			available: hasKey,
			reason: hasKey ? undefined : 'API key not configured.',
			endpoint: 'https://api.openai.com/v1/images/generations',
		};
	}

	public async testConnectivity(): Promise<{ ok: boolean; message: string }> {
		const key = await this.credentials.getApiKey(this.id);
		if (!key) {
			return { ok: false, message: 'No API key configured.' };
		}
		try {
			const res = await fetch('https://api.openai.com/v1/models', {
				headers: { Authorization: `Bearer ${key}` },
				signal: AbortSignal.timeout(5000),
			});
			return res.ok
				? { ok: true, message: 'Connected to OpenAI API.' }
				: { ok: false, message: `OpenAI API returned HTTP ${res.status}.` };
		} catch (err) {
			return { ok: false, message: (err as Error).message };
		}
	}

	public async generateImage(
		req: ImageGenerationRequest,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<{ files: Array<{ buffer: Buffer; ext: string }>; seed: number; costUsd?: number }> {
		const key = await this.credentials.getApiKey(this.id);
		if (!key) {
			throw new Error('OpenAI API key is not configured.');
		}
		onProgress(15, 'Sending request to OpenAI Images');
		const size = req.width >= 1024 || req.height >= 1024 ? '1024x1024' : '512x512';
		const model = req.modelId?.startsWith('gpt-image') ? req.modelId : 'dall-e-3';

		const res = await fetch('https://api.openai.com/v1/images/generations', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${key}`,
			},
			body: JSON.stringify({
				model,
				prompt: req.prompt,
				n: 1,
				size,
				response_format: 'b64_json',
			}),
			signal,
		});

		if (!res.ok) {
			const errText = await res.text();
			throw new Error(`OpenAI Images API error (${res.status}): ${errText}`);
		}

		const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
		const b64 = json.data?.[0]?.b64_json;
		if (!b64) {
			throw new Error('OpenAI Images API returned no image data.');
		}
		onProgress(100, 'Completed');
		return {
			files: [{ buffer: Buffer.from(b64, 'base64'), ext: '.png' }],
			seed: req.seed ?? 0,
			costUsd: 0.04,
		};
	}
}
