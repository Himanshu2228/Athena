/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
	getOllamaMemoryEnv,
	getOllamaRunOptions,
	HotColdCompressedCache,
	inspectGgufMmapHeader,
	recommendQuantization,
} from '../out/memoryManager.js';

test('HotColdCompressedCache compresses cold entries with zstd and deduplicates identical blobs', () => {
	const cache = new HotColdCompressedCache<string>(1, 8);
	const bigPayload = 'Athena memory optimization payload '.repeat(80);
	cache.set('k1', bigPayload);
	cache.set('k2', bigPayload); // pushes k1 to cold zstd
	cache.set('k3', bigPayload); // pushes k2 to cold zstd -> dedup hit!

	const stats = cache.getStats();
	assert.equal(stats.hotEntries, 1);
	assert.equal(stats.coldEntries, 2);
	assert.equal(stats.dedupHits, 1);
	assert.ok(stats.savedBytes > 0);
	assert.ok(stats.ratioPct >= 60);
	cache.demoteAllToCold();
	assert.ok(cache.getStats().ratioPct >= 90);
	assert.equal(cache.get('k1'), bigPayload); // promotes k1 back cleanly
});

test('inspectGgufMmapHeader reads 24-byte header without loading whole file', () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-gguf-'));
	try {
		const f = path.join(tmp, 'test.gguf');
		const buf = Buffer.alloc(64);
		buf.write('GGUF', 0, 'ascii');
		buf.writeUInt32LE(3, 4);
		buf.writeBigUInt64LE(42n, 8);
		fs.writeFileSync(f, buf);

		const info = inspectGgufMmapHeader(f);
		assert.equal(info.valid, true);
		assert.equal(info.version, 3);
		assert.equal(info.tensorCount, 42);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test('KV-cache and quantization advice adjust cleanly for 4GB VRAM + heavy models', () => {
	const env = getOllamaMemoryEnv('max-ram');
	assert.equal(env.OLLAMA_FLASH_ATTENTION, '1');
	assert.equal(env.OLLAMA_KV_CACHE_TYPE, 'q4_0');

	const run = getOllamaRunOptions('auto', 9000, 3900, 5000);
	assert.equal(run.options.use_mmap, true);
	assert.equal(run.options.low_vram, true);
	assert.equal(run.options.num_ctx, 2048);

	const advice = recommendQuantization('qwen2.5-coder:14b', 9000, 5000, 3900);
	assert.equal(advice.fitsVram, false);
	assert.ok(advice.warning?.includes('exceeds'));
});
