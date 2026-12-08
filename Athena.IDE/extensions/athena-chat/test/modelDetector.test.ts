/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import {
	deduplicateModels,
	parseOllamaTagsResponse,
	parseOpenAIModelsResponse,
	resolveOllamaEndpoints,
} from '../out/modelDetector.js';

test('parseOllamaTagsResponse extracts running models and sizes', () => {
	const models = parseOllamaTagsResponse({
		models: [
			{ name: 'qwen2.5-coder:7b', size: 4_700_000_000 },
			{ model: 'llama3.2:latest', size: 2_000_000_000 },
		],
	});
	assert.equal(models.length, 2);
	assert.equal(models[0].provider, 'ollama');
	assert.equal(models[0].status, 'running');
	assert.equal(models[0].name, 'qwen2.5-coder:7b');
	assert.ok(models[0].sizeLabel?.endsWith('GB'));
});

test('parseOpenAIModelsResponse extracts LM Studio / OpenAI-compat models', () => {
	const models = parseOpenAIModelsResponse(
		{ data: [{ id: 'deepseek-r1-distill-qwen-7b' }] },
		'lmstudio',
		'LM Studio',
		'http://127.0.0.1:1234'
	);
	assert.equal(models.length, 1);
	assert.equal(models[0].providerLabel, 'LM Studio');
	assert.equal(models[0].endpoint, 'http://127.0.0.1:1234');
});

test('deduplicateModels prefers running server entries over on-disk manifests', () => {
	const deduped = deduplicateModels([
		{ id: 'disk', name: 'llama3.2:latest', provider: 'ollama', providerLabel: 'Ollama (disk)', status: 'on-disk' },
		{ id: 'live', name: 'llama3.2:latest', provider: 'ollama', providerLabel: 'Ollama', status: 'running', endpoint: 'http://127.0.0.1:11434' },
	]);
	assert.equal(deduped.length, 1);
	assert.equal(deduped[0].status, 'running');
});

test('resolveOllamaEndpoints normalizes OLLAMA_HOST and keeps local fallbacks', () => {
	assert.deepEqual(resolveOllamaEndpoints('0.0.0.0:11435'), [
		'http://127.0.0.1:11435',
		'http://127.0.0.1:11434',
		'http://localhost:11434',
	]);
});

