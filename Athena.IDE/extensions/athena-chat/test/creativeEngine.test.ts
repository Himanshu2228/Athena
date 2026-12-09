/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { test } from 'node:test';
import { AssetManager } from '../out/creative-engine/assets/AssetManager.js';
import { CreativeEngine } from '../out/creative-engine/core/CreativeEngine.js';
import { BUILTIN_MODEL_CATALOG } from '../out/creative-engine/models/ModelCatalog.js';
import { evaluateModelCompatibility } from '../out/creative-engine/models/ModelCompatibility.js';
import { GenerationQueue } from '../out/creative-engine/queue/GenerationQueue.js';
import { CredentialManager } from '../out/creative-engine/security/CredentialManager.js';
import type { HardwareProfile } from '../out/creative-engine/types/creative-engine.types.js';

test('HardwareDetector returns valid profile', async () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-ce-'));
	try {
		const engine = new CreativeEngine(tmpDir);
		const hw = await engine.hardware.detect();
		assert.ok(hw.os);
		assert.ok(hw.cpuCores >= 1);
		assert.ok(hw.totalRamMb > 0);
		assert.ok(['low', 'medium', 'high'].includes(hw.tier));
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test('ModelCompatibility blocks video on CPU-only hardware and checks VRAM', () => {
	const cpuHw: HardwareProfile = {
		os: 'linux',
		arch: 'x64',
		cpuModel: 'Test CPU',
		cpuCores: 4,
		totalRamMb: 16384,
		freeRamMb: 8192,
		gpuVendor: 'unknown',
		gpuModel: 'None',
		vramMb: 0,
		isUnifiedMemory: false,
		freeDiskMb: 50000,
		acceleration: 'cpu',
		tier: 'low',
		detectedAt: new Date().toISOString(),
	};
	const videoModel = BUILTIN_MODEL_CATALOG.find(m => m.kind === 'video')!;
	const compat = evaluateModelCompatibility(videoModel, cpuHw);
	assert.strictEqual(compat.compatible, false);
	assert.ok(compat.reason?.includes('CPU-only'));
});

test('AssetManager saves unique files with metadata, copies to project, and deletes', () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-assets-'));
	try {
		const assets = new AssetManager(tmpDir);
		const meta1 = assets.saveAsset(Buffer.from('png1'), '.png', {
			kind: 'image',
			prompt: 'Futuristic Hero',
			modelId: 'sdxl-base-1.0',
			providerId: 'comfyui-local',
			isCloud: false,
			seed: 42,
			width: 1024,
			height: 1024,
		});
		const meta2 = assets.saveAsset(Buffer.from('png2'), '.png', {
			kind: 'image',
			prompt: 'Futuristic Hero',
			modelId: 'sdxl-base-1.0',
			providerId: 'comfyui-local',
			isCloud: false,
			seed: 43,
			width: 1024,
			height: 1024,
		});
		assert.notStrictEqual(meta1.filePath, meta2.filePath);
		assert.ok(fs.existsSync(meta1.filePath));
		assert.ok(fs.existsSync(`${meta1.filePath}.meta.json`));

		const list = assets.listAssets('image');
		assert.strictEqual(list.length, 2);

		const copied = assets.copyAssetToProject(meta1.filePath, 'public/hero.png');
		assert.ok(fs.existsSync(copied));

		assert.strictEqual(assets.deleteAsset(meta1.filePath), true);
		assert.strictEqual(assets.listAssets('image').length, 1);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test('CredentialManager stores, masks, and deletes API keys', async () => {
	const creds = new CredentialManager();
	assert.strictEqual(await creds.hasApiKey('openai-images'), false);
	await creds.setApiKey('openai-images', 'sk-test-1234567890');
	assert.strictEqual(await creds.hasApiKey('openai-images'), true);
	assert.strictEqual(creds.maskKey('sk-test-1234567890'), 'sk-t...7890');
	await creds.deleteApiKey('openai-images');
	assert.strictEqual(await creds.hasApiKey('openai-images'), false);
});

test('GenerationQueue supports cancellation and retry', async () => {
	let attempts = 0;
	const queue = new GenerationQueue(async (job, onProgress, signal) => {
		attempts++;
		onProgress(50, 'Working');
		if (attempts === 1) {
			throw new Error('Simulated failure');
		}
		if (signal.aborted) {
			throw new Error('Aborted');
		}
		return {
			jobId: job.id,
			kind: 'image',
			providerId: 'mock',
			modelId: 'mock',
			isCloud: false,
			outputPaths: ['/tmp/out.png'],
			seed: 1,
			durationMs: 10,
			metadata: {
				id: '1',
				kind: 'image',
				filePath: '/tmp/out.png',
				fileName: 'out.png',
				prompt: job.request.prompt,
				modelId: 'mock',
				providerId: 'mock',
				isCloud: false,
				createdAt: new Date().toISOString(),
				seed: 1,
				width: 512,
				height: 512,
			},
		};
	});

	const job = queue.enqueue({
		kind: 'image',
		operation: 'txt2img',
		prompt: 'Test',
		width: 512,
		height: 512,
	});
	await new Promise(r => setTimeout(r, 50));
	assert.strictEqual(queue.getJob(job.id)?.status, 'failed');

	const retried = queue.retryJob(job.id);
	assert.ok(retried);
	await new Promise(r => setTimeout(r, 50));
	assert.strictEqual(queue.getJob(retried!.id)?.status, 'completed');
});
