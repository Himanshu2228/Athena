/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export type LocalModelProvider = 'ollama' | 'lmstudio' | 'openai-compat' | 'local-file' | 'api';

export interface ModelCapabilities {
	tools: boolean;
	vision: boolean;
	streaming: boolean;
}

export interface LocalModel {
	id: string;
	name: string;
	provider: LocalModelProvider;
	providerLabel: string;
	status: 'running' | 'on-disk';
	loadedInMemory?: boolean;
	endpoint?: string;
	sizeLabel?: string;
	filePath?: string;
	capabilities?: ModelCapabilities;
}

export interface CustomLocalEndpoint {
	providerLabel: string;
	baseUrl: string;
	apiKey?: string;
}

export interface OllamaHealthStatus {
	serviceAvailable: boolean;
	endpoint?: string;
	version?: string;
	installedCount: number;
	loadedModels: string[];
	error?: string;
}

interface OpenAICompatEndpoint {
	provider: 'lmstudio' | 'openai-compat';
	providerLabel: string;
	baseUrl: string;
}

const OPENAI_COMPAT_ENDPOINTS: readonly OpenAICompatEndpoint[] = [
	{ provider: 'lmstudio', providerLabel: 'LM Studio', baseUrl: 'http://127.0.0.1:1234' },
	{ provider: 'openai-compat', providerLabel: 'llama.cpp', baseUrl: 'http://127.0.0.1:8080' },
	{ provider: 'openai-compat', providerLabel: 'Jan', baseUrl: 'http://127.0.0.1:1337' },
	{ provider: 'openai-compat', providerLabel: 'GPT4All', baseUrl: 'http://127.0.0.1:4891' },
];

export function formatBytes(bytes: number | undefined): string | undefined {
	if (!bytes || !Number.isFinite(bytes) || bytes <= 0) {
		return undefined;
	}
	const gb = bytes / (1024 ** 3);
	return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(bytes / (1024 ** 2))} MB`;
}

export function parseOllamaTagsResponse(
	data: unknown,
	baseUrl = 'http://127.0.0.1:11434',
	loadedNames?: Set<string>
): LocalModel[] {
	const models = (data as { models?: Array<{ name?: string; model?: string; size?: number }> })?.models;
	if (!Array.isArray(models)) {
		return [];
	}
	return models
		.map((m): LocalModel | undefined => {
			const name = m.name || m.model;
			if (!name) {
				return undefined;
			}
			const isLoaded = loadedNames ? loadedNames.has(name.toLowerCase()) : false;
			return {
				id: `ollama:${name}`,
				name,
				provider: 'ollama',
				providerLabel: isLoaded ? 'Ollama (loaded)' : 'Ollama',
				status: isLoaded ? 'running' : 'on-disk',
				loadedInMemory: isLoaded,
				endpoint: baseUrl,
				sizeLabel: formatBytes(m.size),
			};
		})
		.filter((m): m is LocalModel => Boolean(m));
}

export function parseOpenAIModelsResponse(
	data: unknown,
	provider: 'lmstudio' | 'openai-compat',
	providerLabel: string,
	baseUrl: string
): LocalModel[] {
	const list = (data as { data?: Array<{ id?: string }> })?.data;
	if (!Array.isArray(list)) {
		return [];
	}
	return list
		.map((m): LocalModel | undefined => {
			if (!m.id) {
				return undefined;
			}
			return {
				id: `${provider}:${baseUrl}:${m.id}`,
				name: m.id,
				provider,
				providerLabel,
				status: 'running',
				endpoint: baseUrl,
			};
		})
		.filter((m): m is LocalModel => Boolean(m));
}

export function resolveOllamaEndpoints(envHost = process.env.OLLAMA_HOST): string[] {
	const endpoints: string[] = [];
	const add = (raw?: string) => {
		const trimmed = (raw ?? '').trim();
		if (!trimmed) return;
		const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed.includes(':') ? trimmed : `${trimmed}:11434`}`;
		try {
			const parsed = new URL(withScheme);
			const host = parsed.hostname === '0.0.0.0' ? '127.0.0.1' : parsed.hostname;
			const url = `${parsed.protocol}//${host}:${parsed.port || '11434'}`;
			if (!endpoints.includes(url)) {
				endpoints.push(url);
			}
		} catch {
			// Ignore malformed OLLAMA_HOST
		}
	};
	add(envHost);
	add('http://127.0.0.1:11434');
	add('http://localhost:11434');
	return endpoints;
}

export function findOllamaBinary(env = process.env): string {
	if (process.platform !== 'win32') {
		return 'ollama';
	}
	const candidates = [
		env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe') : '',
		env.ProgramFiles ? path.join(env.ProgramFiles, 'Ollama', 'ollama.exe') : '',
	].filter(Boolean);
	for (const candidate of candidates) {
		if (fs.existsSync(candidate)) {
			return candidate;
		}
	}
	return 'ollama';
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 1500): Promise<unknown | undefined> {
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
		if (!res.ok) {
			return undefined;
		}
		return await res.json();
	} catch {
		return undefined;
	}
}

export async function checkOllamaHealth(baseUrl?: string): Promise<OllamaHealthStatus> {
	const endpoints = baseUrl ? [baseUrl] : resolveOllamaEndpoints();
	for (const url of endpoints) {
		const versionData = await fetchJsonWithTimeout(`${url}/api/version`, 1500) as { version?: string } | undefined;
		if (!versionData) {
			continue;
		}
		const [tagsData, psData] = await Promise.all([
			fetchJsonWithTimeout(`${url}/api/tags`, 2000),
			fetchJsonWithTimeout(`${url}/api/ps`, 1500),
		]);
		const loadedModels = Array.isArray((psData as { models?: Array<{ name?: string; model?: string }> })?.models)
			? ((psData as { models: Array<{ name?: string; model?: string }> }).models
				.map(m => m.name || m.model || '')
				.filter(Boolean))
			: [];
		const installedCount = Array.isArray((tagsData as { models?: unknown[] })?.models)
			? (tagsData as { models: unknown[] }).models.length
			: 0;
		return {
			serviceAvailable: true,
			endpoint: url,
			version: versionData.version,
			installedCount,
			loadedModels,
		};
	}
	return {
		serviceAvailable: false,
		installedCount: 0,
		loadedModels: [],
		error: `Ollama service not reachable at ${endpoints.join(', ')}`,
	};
}

export async function inspectOllamaModel(baseUrl: string, modelName: string): Promise<ModelCapabilities> {
	try {
		const res = await fetch(`${baseUrl}/api/show`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name: modelName }),
			signal: AbortSignal.timeout(2500),
		});
		if (!res.ok) {
			return { tools: false, vision: false, streaming: true };
		}
		const data = await res.json() as {
			capabilities?: string[];
			template?: string;
			details?: { families?: string[] };
		};
		const caps = Array.isArray(data.capabilities) ? data.capabilities.map(c => c.toLowerCase()) : [];
		const template = (data.template ?? '').toLowerCase();
		const families = Array.isArray(data.details?.families) ? data.details!.families.map(f => f.toLowerCase()) : [];
		const tools = caps.includes('tools') || template.includes('.tools') || template.includes('tool_call');
		const vision = caps.includes('vision') || families.some(f => f.includes('clip') || f.includes('mllama') || f.includes('vision'));
		return { tools, vision, streaming: true };
	} catch {
		return { tools: false, vision: false, streaming: true };
	}
}

async function probeRunningServers(customEndpoints: CustomLocalEndpoint[] = []): Promise<LocalModel[]> {
	const ollamaUrls = resolveOllamaEndpoints();
	const ollamaPromise = (async () => {
		for (const baseUrl of ollamaUrls) {
			const tagsData = await fetchJsonWithTimeout(`${baseUrl}/api/tags`, 1500);
			if (tagsData) {
				const psData = await fetchJsonWithTimeout(`${baseUrl}/api/ps`, 1200) as { models?: Array<{ name?: string; model?: string }> } | undefined;
				const loadedNames = new Set<string>(
					(psData?.models ?? [])
						.map(m => (m.name || m.model || '').toLowerCase())
						.filter(Boolean)
				);
				return parseOllamaTagsResponse(tagsData, baseUrl, loadedNames);
			}
		}
		return [];
	})();

	const allOpenAiEndpoints: Array<OpenAICompatEndpoint> = [
		...OPENAI_COMPAT_ENDPOINTS,
		...customEndpoints.map(ep => ({
			provider: 'openai-compat' as const,
			providerLabel: ep.providerLabel,
			baseUrl: ep.baseUrl.replace(/\/+$/, ''),
		})),
	];

	const openAiPromises = allOpenAiEndpoints.map(async ep => {
		const data = await fetchJsonWithTimeout(`${ep.baseUrl}/v1/models`);
		return data ? parseOpenAIModelsResponse(data, ep.provider, ep.providerLabel, ep.baseUrl) : [];
	});

	const results = await Promise.all([ollamaPromise, ...openAiPromises]);
	return results.flat();
}

function walkFiles(dir: string, maxDepth: number, matchFile: (name: string) => boolean): string[] {
	if (maxDepth < 0 || !fs.existsSync(dir)) {
		return [];
	}
	const found: string[] = [];
	try {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				found.push(...walkFiles(full, maxDepth - 1, matchFile));
			} else if (entry.isFile() && matchFile(entry.name)) {
				found.push(full);
			}
		}
	} catch {
		// Ignore unreadable directories
	}
	return found;
}

function scanOllamaManifests(home: string): LocalModel[] {
	const roots = [
		process.env.OLLAMA_MODELS ? path.join(process.env.OLLAMA_MODELS, 'manifests') : '',
		path.join(home, '.ollama', 'models', 'manifests'),
	].filter(Boolean);
	const out: LocalModel[] = [];
	const seen = new Set<string>();
	for (const manifestsRoot of roots) {
		const files = walkFiles(manifestsRoot, 4, () => true);
		for (const filePath of files) {
			const rel = path.relative(manifestsRoot, filePath).split(path.sep);
			// Standard layout: registry.ollama.ai/library/<name>/<tag>
			const name = rel.length >= 2
				? (rel[1] === 'library' && rel.length >= 4 ? `${rel[2]}:${rel[3]}` : `${rel[rel.length - 2]}:${rel[rel.length - 1]}`)
				: path.basename(filePath);
			if (seen.has(name.toLowerCase())) continue;
			seen.add(name.toLowerCase());
			out.push({
				id: `ollama-disk:${name}`,
				name,
				provider: 'ollama',
				providerLabel: 'Ollama (disk)',
				status: 'on-disk',
				filePath,
			});
		}
	}
	return out;
}

function scanModelFiles(home: string): LocalModel[] {
	const models: LocalModel[] = [];
	const ggufDirs = [
		{ dir: path.join(home, '.lmstudio', 'models'), label: 'LM Studio (disk)' },
		{ dir: path.join(home, '.cache', 'lm-studio', 'models'), label: 'LM Studio (disk)' },
		{ dir: path.join(home, 'models'), label: 'Local GGUF' },
		{ dir: path.join(home, '.local', 'share', 'nomic.ai', 'GPT4All'), label: 'GPT4All (disk)' },
	];

	for (const { dir, label } of ggufDirs) {
		for (const filePath of walkFiles(dir, 4, name => name.toLowerCase().endsWith('.gguf'))) {
			let sizeLabel: string | undefined;
			try {
				sizeLabel = formatBytes(fs.statSync(filePath).size);
			} catch {
				// Ignore stat failures
			}
			const name = path.basename(filePath);
			models.push({
				id: `file:${filePath}`,
				name,
				provider: 'local-file',
				providerLabel: label,
				status: 'on-disk',
				sizeLabel,
				filePath,
			});
		}
	}

	const hfHub = path.join(home, '.cache', 'huggingface', 'hub');
	if (fs.existsSync(hfHub)) {
		try {
			for (const entry of fs.readdirSync(hfHub, { withFileTypes: true })) {
				if (entry.isDirectory() && entry.name.startsWith('models--')) {
					const name = entry.name.slice('models--'.length).replace(/--/g, '/');
					models.push({
						id: `hf:${name}`,
						name,
						provider: 'local-file',
						providerLabel: 'HuggingFace cache',
						status: 'on-disk',
						filePath: path.join(hfHub, entry.name),
					});
				}
			}
		} catch {
			// Ignore unreadable cache
		}
	}

	return models;
}

export function deduplicateModels(models: LocalModel[]): LocalModel[] {
	const seen = new Map<string, LocalModel>();
	for (const model of models) {
		const key = `${model.provider}:${model.name.toLowerCase()}`;
		const existing = seen.get(key);
		if (!existing || (existing.status === 'on-disk' && model.status === 'running')) {
			seen.set(key, model);
		}
	}
	return Array.from(seen.values());
}

function modelPriority(m: LocalModel): number {
	const name = m.name.toLowerCase();
	const is3b = /\b(?:1b|1\.5b|2b|3b|4b)\b|athena-pro/.test(name);
	const isHeavy = /\b(?:14b|32b|70b|72b)\b/.test(name);
	if (m.status === 'running') {
		if (is3b) return 0;
		if (/athena/.test(name)) return 1;
		if (/coder|qwen|llama|mistral/.test(name) && !isHeavy) return 2;
		return 3;
	}
	if (is3b) return 4;
	if (/athena/.test(name)) return 5;
	if (/coder|qwen|llama|mistral/.test(name) && !isHeavy) return 6;
	return 7;
}

export async function detectLocalModels(
	homeDir = os.homedir(),
	customEndpoints: CustomLocalEndpoint[] = []
): Promise<LocalModel[]> {
	const [running, ollamaDisk, fileDisk] = await Promise.all([
		probeRunningServers(customEndpoints),
		Promise.resolve(scanOllamaManifests(homeDir)),
		Promise.resolve(scanModelFiles(homeDir)),
	]);
	return deduplicateModels([...running, ...ollamaDisk, ...fileDisk]).sort((a, b) => modelPriority(a) - modelPriority(b));
}

