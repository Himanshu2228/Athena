import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	checkOllamaHealth,
	parseOllamaTagsResponse,
	parseOpenAIModelsResponse,
	resolveOllamaEndpoints,
} from '../src/modelDetector.ts';
import {
	ConversationStore,
	autoGenerateConversationTitle,
} from '../src/conversationStore.ts';

test('parseOllamaTagsResponse distinguishes loaded-in-memory vs on-disk models', () => {
	const payload = {
		models: [
			{ name: 'qwen2.5-coder:3b', size: 2_000_000_000 },
			{ name: 'llama3.2:3b', size: 2_100_000_000 },
		],
	};
	const loaded = new Set(['qwen2.5-coder:3b']);
	const parsed = parseOllamaTagsResponse(payload, 'http://127.0.0.1:11434', loaded);
	assert.equal(parsed.length, 2);
	assert.equal(parsed[0].status, 'running');
	assert.equal(parsed[0].loadedInMemory, true);
	assert.equal(parsed[1].status, 'on-disk');
	assert.equal(parsed[1].loadedInMemory, false);
});

test('resolveOllamaEndpoints normalizes OLLAMA_HOST and includes defaults', () => {
	const endpoints = resolveOllamaEndpoints('0.0.0.0:11434');
	assert.ok(endpoints.includes('http://127.0.0.1:11434'));
	assert.ok(endpoints.includes('http://localhost:11434'));
});

test('checkOllamaHealth reports unavailable service gracefully', async () => {
	const health = await checkOllamaHealth('http://127.0.0.1:59999');
	assert.equal(health.serviceAvailable, false);
	assert.ok(health.error && health.error.length > 0);
});

test('parseOpenAIModelsResponse parses custom local OpenAI-compatible endpoints', () => {
	const parsed = parseOpenAIModelsResponse(
		{ data: [{ id: 'qwen2.5-coder-1.5b' }] },
		'openai-compat',
		'Custom Local',
		'http://127.0.0.1:8080'
	);
	assert.equal(parsed.length, 1);
	assert.equal(parsed[0].providerLabel, 'Custom Local');
	assert.equal(parsed[0].endpoint, 'http://127.0.0.1:8080');
});

test('ConversationStore supports create, append, title gen, search, rename, delete, and workspace isolation', () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-conv-test-'));
	try {
		const store = new ConversationStore(tmpDir);
		const wsA = path.join(tmpDir, 'project-a');
		const wsB = path.join(tmpDir, 'project-b');

		const c1 = store.createConversation(wsA, 'ollama:qwen2.5-coder:3b');
		const c2 = store.createConversation(wsA, 'ollama:llama3.2:3b');
		store.createConversation(wsB, 'ollama:qwen2.5-coder:1.5b', 'Project B Chat');

		store.appendMessage(wsA, c1.id, { role: 'user', content: 'Build a digital clock using HTML, CSS, and JavaScript' });
		store.appendMessage(wsA, c1.id, { role: 'assistant', content: 'Created index.html, style.css, and script.js.' });

		// Reload from disk to verify persistence across restarts
		const reloaded = new ConversationStore(tmpDir);
		const listA = reloaded.listConversations(wsA);
		const listB = reloaded.listConversations(wsB);

		assert.equal(listA.length, 2);
		assert.equal(listB.length, 1);
		assert.equal(listB[0].title, 'Project B Chat');

		const restoredC1 = reloaded.getConversation(wsA, c1.id);
		assert.ok(restoredC1);
		assert.equal(restoredC1.messages.length, 2);
		assert.equal(restoredC1.title, autoGenerateConversationTitle('Build a digital clock using HTML, CSS, and JavaScript'));

		// Search
		assert.equal(reloaded.listConversations(wsA, 'digital clock').length, 1);
		assert.equal(reloaded.listConversations(wsA, 'nonexistent').length, 0);

		// Rename & Delete
		assert.equal(reloaded.renameConversation(wsA, c2.id, 'Renamed Chat'), true);
		assert.equal(reloaded.getConversation(wsA, c2.id)?.title, 'Renamed Chat');
		assert.equal(reloaded.deleteConversation(wsA, c2.id), true);
		assert.equal(reloaded.listConversations(wsA).length, 1);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});
