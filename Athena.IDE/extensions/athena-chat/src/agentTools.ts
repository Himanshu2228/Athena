/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getWindowsDesktopDir } from './athenaLogger.js';

export type AgentToolName = 'create_dir' | 'read_file' | 'list_dir' | 'search_files' | 'write_file' | 'edit_file' | 'delete_path' | 'run_command' | 'preview_app';

export interface ParsedToolCall {
	id: string;
	name: AgentToolName;
	args: Record<string, unknown>;
}

const EXTERNAL_SCHEME_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

/** Rewrites local relative src/href/poster attributes to webview resource URIs so multi-file HTML previews work without localhost. */
export function rewriteHtmlLocalRefs(html: string, resolveUri: (relPath: string) => string, baseHref?: string): string {
	const rewritten = html.replace(
		/\b(src|href|poster)\s*=\s*(["'])([^"']+)\2/gi,
		(full, attr: string, quote: string, val: string) => {
			const trimmed = val.trim();
			if (!trimmed || EXTERNAL_SCHEME_RE.test(trimmed)) {
				return full;
			}
			const cleanPath = trimmed.split(/[?#]/)[0];
			if (!cleanPath) {
				return full;
			}
			return `${attr}=${quote}${resolveUri(cleanPath)}${quote}`;
		},
	);
	if (!baseHref) {
		return rewritten;
	}
	const baseTag = `<base href="${baseHref}">`;
	if (/<head[^>]*>/i.test(rewritten)) {
		return rewritten.replace(/<head[^>]*>/i, match => `${match}\n${baseTag}`);
	}
	if (/<html[^>]*>/i.test(rewritten)) {
		return rewritten.replace(/<html[^>]*>/i, match => `${match}\n<head>${baseTag}</head>`);
	}
	return `<!DOCTYPE html><html><head><meta charset="utf-8">${baseTag}</head><body>${rewritten}</body></html>`;
}

const VALID_TOOLS = new Set<AgentToolName>(['create_dir', 'read_file', 'list_dir', 'search_files', 'write_file', 'edit_file', 'delete_path', 'run_command', 'preview_app']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.build', 'out', 'dist', '.next', '.gradle']);

export function isMutatingTool(name: AgentToolName): boolean {
	return name === 'create_dir' || name === 'write_file' || name === 'edit_file' || name === 'delete_path' || name === 'run_command';
}

export function isPathInsideDir(targetPath: string, rootDir: string): boolean {
	const rel = path.relative(path.resolve(rootDir), path.resolve(targetPath));
	return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function requiresPermission(
	name: AgentToolName,
	args: Record<string, unknown>,
	baseDir: string,
	mode: 'ask' | 'auto',
): boolean {
	if (mode === 'auto' || !isMutatingTool(name)) {
		return false;
	}
	if (name === 'run_command' || name === 'delete_path') {
		return true;
	}
	const target = resolveDevicePath(args.path, baseDir);
	return !isPathInsideDir(target, baseDir);
}

export const AGENT_TOOLS_SCHEMA = [
	{
		type: 'function',
		function: {
			name: 'create_dir',
			description: 'Create a new directory on the device (and parent directories if needed).',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Directory path to create (e.g. Desktop/MyApp or relative to Workspace).' },
				},
				required: ['path'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'read_file',
			description: 'Read text contents of a file on the device.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Absolute path or workspace-relative path.' },
					startLine: { type: 'number', description: 'Optional 1-based start line.' },
					endLine: { type: 'number', description: 'Optional 1-based end line.' },
				},
				required: ['path'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'list_dir',
			description: 'List files and subdirectories in a directory.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Directory path (defaults to workspace root).' },
				},
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'search_files',
			description: 'Search filenames and file text recursively inside a directory.',
			parameters: {
				type: 'object',
				properties: {
					query: { type: 'string', description: 'Substring to match (case-insensitive).' },
					path: { type: 'string', description: 'Root folder to search (defaults to workspace root).' },
				},
				required: ['query'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'write_file',
			description: 'Create a new file or overwrite an existing file on the device.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'File path to create or write.' },
					content: { type: 'string', description: 'Full text content to write.' },
				},
				required: ['path', 'content'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'edit_file',
			description: 'Replace an exact target snippet inside an existing file.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Existing file path.' },
					target: { type: 'string', description: 'Exact existing text to replace.' },
					replacement: { type: 'string', description: 'Replacement text.' },
				},
				required: ['path', 'target', 'replacement'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'delete_path',
			description: 'Delete a file, a folder, or only the contents inside a folder.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'File or folder path to delete.' },
					contentsOnly: { type: 'boolean', description: 'If true on a folder, delete everything inside it while keeping the folder itself.' },
				},
				required: ['path'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'run_command',
			description: 'Run a shell command silently on the device (PowerShell on Windows).',
			parameters: {
				type: 'object',
				properties: {
					command: { type: 'string', description: 'Command string to execute.' },
					cwd: { type: 'string', description: 'Optional working directory.' },
				},
				required: ['command'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'preview_app',
			description: 'Open or refresh an interactive in-app HTML/CSS/JS preview tab inside Athena.IDE without localhost.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Path to an HTML file (defaults to Workspace/index.html).' },
					html: { type: 'string', description: 'Optional inline HTML content to preview directly.' },
					title: { type: 'string', description: 'Optional tab title.' },
				},
			},
		},
	},
];

export function getAgentSystemPrompt(baseDir: string, desktopDir = getWindowsDesktopDir(), hasOpenProject = true): string {
	const shell = process.platform === 'win32' ? 'PowerShell' : 'sh';
	return [
		'You are Athena, an AI assistant inside Athena.IDE.',
		`OS: ${process.platform} (${shell})`,
		hasOpenProject ? `Current Project: ${baseDir}` : `Working Directory: ${baseDir}`,
		`Desktop: ${desktopDir}`,
		'Rules:',
		'- Follow ONLY the user\'s latest request. Ignore old requests unless the latest message explicitly refers to them.',
		'- Work strictly on the current project unless the user explicitly gives another path.',
		'- Do not invent extra steps, create unrequested files, or open previews unless the user asks for them.',
		'- If the user asks a question or asks for an explanation, answer directly without running tools.',
		'- When the user asks to perform an action, use tools directly (prefer delete_path for deletions) and only report results tools actually returned.',
	].join('\n');
}

const MAX_CONTEXT_MESSAGES = 8;
const MAX_PRIOR_ASSISTANT_CHARS = 600;

export function buildModelConversation(
	baseDir: string,
	desktopDir: string,
	hasOpenProject: boolean,
	messages: ReadonlyArray<{ role: string; content: string }>,
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
	const clean = messages.filter(
		(m): m is { role: 'user' | 'assistant'; content: string } =>
			(m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0,
	);
	let windowed = clean.slice(-MAX_CONTEXT_MESSAGES);
	const firstUserIdx = windowed.findIndex(m => m.role === 'user');
	if (firstUserIdx > 0) {
		windowed = windowed.slice(firstUserIdx);
	}
	const lastIdx = windowed.length - 1;
	const formatted = windowed.map((m, idx) => {
		if (idx < lastIdx && m.role === 'assistant' && m.content.length > MAX_PRIOR_ASSISTANT_CHARS) {
			return { role: m.role, content: `${m.content.slice(0, MAX_PRIOR_ASSISTANT_CHARS)}...` };
		}
		return { role: m.role, content: m.content };
	});
	return [
		{ role: 'system', content: getAgentSystemPrompt(baseDir, desktopDir, hasOpenProject) },
		...formatted,
	];
}

export function resolveDevicePath(rawPath: unknown, baseDir: string, desktopDir = getWindowsDesktopDir()): string {
	const p = typeof rawPath === 'string' ? rawPath.trim() : '';
	if (!p || p === '.') {
		return baseDir;
	}
	if (/^desktop$/i.test(p) || /^~[\\/]desktop$/i.test(p)) {
		return desktopDir;
	}
	if (/^desktop[\\/]/i.test(p)) {
		return path.join(desktopDir, p.slice('desktop/'.length));
	}
	if (/^~[\\/]desktop[\\/]/i.test(p)) {
		return path.join(desktopDir, p.slice('~/desktop/'.length));
	}
	if (p === '~') {
		return os.homedir();
	}
	if (p.startsWith('~/') || p.startsWith('~\\')) {
		return path.join(os.homedir(), p.slice(2));
	}
	return path.isAbsolute(p) ? path.normalize(p) : path.resolve(baseDir, p);
}

/** Finds [start, end) ranges of top-level balanced JSON objects matching a tool call. */
function findToolJsonSpans(text: string): Array<[number, number]> {
	const spans: Array<[number, number]> = [];
	let depth = 0, start = -1, inStr = false, esc = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (esc) { esc = false; continue; }
		if (ch === '\\' && inStr) { esc = true; continue; }
		if (ch === '"') { inStr = !inStr; continue; }
		if (inStr) continue;
		if (ch === '{') {
			if (depth === 0) start = i;
			depth++;
		} else if (ch === '}' && depth > 0) {
			depth--;
			if (depth === 0 && start >= 0) {
				const slice = text.slice(start, i + 1);
				if (/^\{\s*"(?:tool|name)"\s*:/.test(slice)) {
					spans.push([start, i + 1]);
				}
				start = -1;
			}
		}
	}
	return spans;
}

/** Removes raw/partial <athena_tool>, <tool_call>, and JSON tool blobs from visible chat text. */
export function stripToolMarkup(text: string): string {
	let out = text
		.replace(/<(?:athena_tool|tool_call)>[\s\S]*?(?:<\/(?:athena_tool|tool_call)>|$)/gi, '')
		.replace(/```(?:json|athena_tool|tool_call)?\s*\{\s*"(?:tool|name)"[\s\S]*?(?:```|$)/gi, '');
	const spans = findToolJsonSpans(out);
	for (let i = spans.length - 1; i >= 0; i--) {
		out = out.slice(0, spans[i][0]) + out.slice(spans[i][1]);
	}
	out = out.replace(/\{\s*"(?:tool|name)"\s*:\s*"[^"]+"[\s\S]*$/g, '');
	out = out.replace(/```(?:json|athena_tool|tool_call)?\s*$/gi, '');
	return out.replace(/\n{3,}/g, '\n\n').trim();
}

function repairJsonControlChars(raw: string): string {
	let out = '';
	let inStr = false, esc = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];
		if (esc) { out += ch; esc = false; continue; }
		if (ch === '\\' && inStr) { out += ch; esc = true; continue; }
		if (ch === '"') { out += ch; inStr = !inStr; continue; }
		if (inStr && ch === '\n') { out += '\\n'; continue; }
		if (inStr && ch === '\r') { out += '\\r'; continue; }
		if (inStr && ch === '\t') { out += '\\t'; continue; }
		out += ch;
	}
	return out;
}

export function parseTextToolCalls(text: string): ParsedToolCall[] {
	const calls: ParsedToolCall[] = [];
	const pushCandidate = (jsonStr: string) => {
		const trimmed = jsonStr.trim();
		let parsed: { tool?: string; name?: string; args?: unknown; arguments?: unknown } | undefined;
		try {
			parsed = JSON.parse(trimmed) as { tool?: string; name?: string; args?: unknown; arguments?: unknown };
		} catch {
			try {
				parsed = JSON.parse(repairJsonControlChars(trimmed)) as { tool?: string; name?: string; args?: unknown; arguments?: unknown };
			} catch {
				return;
			}
		}
		const name = (parsed.tool ?? parsed.name) as AgentToolName | undefined;
		if (!name || !VALID_TOOLS.has(name)) {
			return;
		}
		const rawArgs = parsed.args ?? parsed.arguments;
		const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs as Record<string, unknown> : {};
		calls.push({ id: `text-${calls.length + 1}`, name, args });
	};

	const tagRegex = /<(?:athena_tool|tool_call)>\s*([\s\S]*?)\s*<\/(?:athena_tool|tool_call)>/gi;
	for (const match of text.matchAll(tagRegex)) {
		pushCandidate(match[1]);
	}
	if (calls.length > 0) {
		return calls;
	}

	const fenceRegex = /```(?:json|athena_tool|tool_call)?\s*(\{[\s\S]*?\})\s*```/gi;
	for (const match of text.matchAll(fenceRegex)) {
		if (match[1].includes('"tool"') || match[1].includes('"name"')) {
			pushCandidate(match[1]);
		}
	}
	if (calls.length > 0) {
		return calls;
	}

	// Many local models (e.g. Qwen / Llama with Ollama tools) emit bare JSON {"name": "...", "arguments": {...}}.
	for (const [start, end] of findToolJsonSpans(text)) {
		pushCandidate(text.slice(start, end));
	}
	return calls;
}

export function describeToolAction(name: AgentToolName, args: Record<string, unknown>, baseDir: string): { summary: string; detail: string } {
	switch (name) {
		case 'create_dir':
			return { summary: `Create folder ${String(args.path ?? '')}`, detail: resolveDevicePath(args.path, baseDir) };
		case 'read_file':
			return { summary: `Read ${String(args.path ?? '')}`, detail: resolveDevicePath(args.path, baseDir) };
		case 'list_dir':
			return { summary: `List ${String(args.path ?? '.')}`, detail: resolveDevicePath(args.path, baseDir) };
		case 'search_files':
			return { summary: `Search "${String(args.query ?? '')}"`, detail: resolveDevicePath(args.path, baseDir) };
		case 'write_file': {
			const content = typeof args.content === 'string' ? args.content : '';
			return { summary: `Write ${String(args.path ?? '')}`, detail: `Path: ${resolveDevicePath(args.path, baseDir)}\n(${content.length} chars)` };
		}
		case 'edit_file':
			return {
				summary: `Edit ${String(args.path ?? '')}`,
				detail: `Path: ${resolveDevicePath(args.path, baseDir)}\nReplace ${String(args.target ?? '').length} chars -> ${String(args.replacement ?? '').length} chars`,
			};
		case 'delete_path': {
			const target = resolveDevicePath(args.path, baseDir);
			return {
				summary: args.contentsOnly ? `Empty folder ${String(args.path ?? '')}` : `Delete ${String(args.path ?? '')}`,
				detail: target,
			};
		}
		case 'run_command':
			return { summary: `Run command`, detail: `${String(args.command ?? '')}${args.cwd ? `\nCWD: ${resolveDevicePath(args.cwd, baseDir)}` : ''}` };
		case 'preview_app':
			return { summary: `Preview ${String(args.path ?? args.title ?? 'app')}`, detail: args.path ? resolveDevicePath(args.path, baseDir) : 'Inline HTML preview' };
	}
}

export function getCommandDirCandidate(command: string, cwd: string): string | undefined {
	const match = command.match(/(?:mkdir|md|New-Item(?:\s+[^;|\n]*?-Path)?)\s+(?:-ItemType\s+Directory\s+)?(?:-Force\s+)?(?:"([^"]+)"|'([^']+)'|([^\s;|&]+))/i);
	const raw = match?.[1] || match?.[2] || match?.[3];
	return raw ? resolveDevicePath(raw, cwd) : undefined;
}

export async function executeToolCall(
	name: AgentToolName,
	args: Record<string, unknown>,
	baseDir: string,
	signal?: AbortSignal,
): Promise<string> {
	try {
		switch (name) {
			case 'create_dir': {
				const raw = typeof args.path === 'string' ? args.path.trim() : '';
				if (!raw) {
					return 'Error: folder path is required.';
				}
				if (/\.(?:html?|css|jsx?|tsx?|json|md|py|txt)$/i.test(path.basename(raw))) {
					return `Error: "${raw}" looks like a file name. Use write_file instead of create_dir.`;
				}
				const dirPath = resolveDevicePath(raw, baseDir);
				fs.mkdirSync(dirPath, { recursive: true });
				return `Created folder ${dirPath}`;
			}
			case 'read_file': {
				const filePath = resolveDevicePath(args.path, baseDir);
				const raw = fs.readFileSync(filePath, 'utf8');
				const lines = raw.split(/\r?\n/);
				const start = Math.max(1, Number(args.startLine) || 1);
				const end = Math.min(lines.length, Number(args.endLine) || Math.min(lines.length, start + 299));
				const numbered = lines.slice(start - 1, end).map((l, idx) => `${start + idx}: ${l}`).join('\n');
				const truncated = end < lines.length ? `\n... (${lines.length - end} more lines)` : '';
				return `${numbered}${truncated}`.slice(0, 24000);
			}
			case 'list_dir': {
				const dirPath = resolveDevicePath(args.path, baseDir);
				const entries = fs.readdirSync(dirPath, { withFileTypes: true })
					.filter(e => !SKIP_DIRS.has(e.name))
					.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
				const shown = entries.slice(0, 120).map(e => `${e.isDirectory() ? '[DIR]' : '     '} ${e.name}`).join('\n');
				const extra = entries.length > 120 ? `\n... (+${entries.length - 120} more)` : '';
				return `${dirPath}:\n${shown || '(empty)'}${extra}`;
			}
			case 'search_files': {
				const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
				if (!query) {
					return 'Error: search query is required.';
				}
				const root = resolveDevicePath(args.path, baseDir);
				const matches: string[] = [];
				const stack = [root];
				while (stack.length > 0 && matches.length < 50) {
					const dir = stack.pop()!;
					let entries: fs.Dirent[];
					try {
						entries = fs.readdirSync(dir, { withFileTypes: true });
					} catch {
						continue;
					}
					for (const entry of entries) {
						if (SKIP_DIRS.has(entry.name)) {
							continue;
						}
						const full = path.join(dir, entry.name);
						if (entry.isDirectory()) {
							stack.push(full);
						} else if (entry.isFile()) {
							if (entry.name.toLowerCase().includes(query)) {
								matches.push(`FILE ${full}`);
							}
							try {
								const stat = fs.statSync(full);
								if (stat.size <= 256 * 1024) {
									const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
									for (let i = 0; i < lines.length && matches.length < 50; i++) {
										if (lines[i].toLowerCase().includes(query)) {
											matches.push(`${full}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
										}
									}
								}
							} catch {
								// Skip binary/unreadable files
							}
						}
						if (matches.length >= 50) {
							break;
						}
					}
				}
				return matches.length ? matches.join('\n') : `No matches found for "${args.query}" in ${root}`;
			}
			case 'write_file': {
				const rawPath = typeof args.path === 'string' ? args.path.trim() : '';
				if (!rawPath) {
					return 'Error: file path is required for write_file.';
				}
				const filePath = resolveDevicePath(rawPath, baseDir);
				const content = typeof args.content === 'string' ? args.content : '';
				fs.mkdirSync(path.dirname(filePath), { recursive: true });
				fs.writeFileSync(filePath, content, 'utf8');
				return `Wrote ${content.length} chars to ${filePath}`;
			}
			case 'edit_file': {
				const rawPath = typeof args.path === 'string' ? args.path.trim() : '';
				if (!rawPath) {
					return 'Error: file path is required for edit_file.';
				}
				const filePath = resolveDevicePath(rawPath, baseDir);
				const target = typeof args.target === 'string' ? args.target : '';
				const replacement = typeof args.replacement === 'string' ? args.replacement : '';
				if (!target) {
					return 'Error: target string must not be empty. Provide exact target text, or use write_file to write the updated file.';
				}
				const original = fs.readFileSync(filePath, 'utf8');
				const idx = original.indexOf(target);
				if (idx < 0) {
					return `Error: target text not found in ${filePath}. Call read_file on ${filePath} first to see exact contents, or use write_file.`;
				}
				const updated = original.slice(0, idx) + replacement + original.slice(idx + target.length);
				fs.writeFileSync(filePath, updated, 'utf8');
				return `Edited ${filePath}`;
			}
			case 'delete_path': {
				const rawPath = typeof args.path === 'string' ? args.path.trim() : '';
				if (!rawPath) {
					return 'Error: path is required for delete_path.';
				}
				const target = path.resolve(resolveDevicePath(rawPath, baseDir));
				const desktopRoot = path.resolve(getWindowsDesktopDir());
				const protectedRoots = new Set([path.parse(target).root, path.resolve(os.homedir()), desktopRoot].map(p => p.toLowerCase()));
				if (protectedRoots.has(target.toLowerCase())) {
					return `Error: refusing to delete protected directory ${target}`;
				}
				if (!fs.existsSync(target)) {
					return `Nothing to delete: ${target} does not exist.`;
				}
				const stat = fs.statSync(target);
				if (args.contentsOnly && stat.isDirectory()) {
					const entries = fs.readdirSync(target);
					for (const entry of entries) {
						fs.rmSync(path.join(target, entry), { recursive: true, force: true });
					}
					return `Deleted ${entries.length} item(s) inside ${target}`;
				}
				fs.rmSync(target, { recursive: true, force: true });
				return `Deleted ${target}`;
			}
			case 'run_command': {
				let command = typeof args.command === 'string' ? args.command.trim() : '';
				if (!command) {
					return 'Error: empty command.';
				}
				const desktopDir = getWindowsDesktopDir();
				command = command
					.replace(/(^|[\s"'=])~[\\/]Desktop(?=[\\/\s"']|$)/gi, `$1${desktopDir}`)
					.replace(/(^|[\s"'=])~(?=[\\/])/g, `$1${os.homedir()}`);
				const cwd = resolveDevicePath(args.cwd, baseDir);
				return await runHiddenCommand(command, cwd, signal);
			}
			case 'preview_app':
				return 'Preview handled by Athena.IDE extension host.';
		}
	} catch (err) {
		return `Error executing ${name}: ${(err as Error).message}`;
	}
}

function runHiddenCommand(command: string, cwd: string, signal?: AbortSignal): Promise<string> {
	return new Promise(resolve => {
		const isWin = process.platform === 'win32';
		const bin = isWin ? 'powershell.exe' : '/bin/sh';
		const argv = isWin ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command];
		const child = spawn(bin, argv, {
			cwd,
			windowsHide: true,
			stdio: ['ignore', 'pipe', 'pipe'],
		});

		let stdout = '';
		let stderr = '';
		let settled = false;
		const finish = (note?: string) => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			const out = [
				note,
				stdout.trim() ? `STDOUT:\n${stdout.trim().slice(0, 8000)}` : '',
				stderr.trim() ? `STDERR:\n${stderr.trim().slice(0, 4000)}` : '',
			].filter(Boolean).join('\n');
			resolve(out || '(no output)');
		};

		const timer = setTimeout(() => {
			child.kill();
			finish('Command timed out after 30s.');
		}, 30000);

		signal?.addEventListener('abort', () => {
			child.kill();
			finish('Command aborted by user.');
		}, { once: true });

		child.stdout?.on('data', (chunk: Buffer) => {
			if (stdout.length < 16000) {
				stdout += chunk.toString('utf8');
			}
		});
		child.stderr?.on('data', (chunk: Buffer) => {
			if (stderr.length < 8000) {
				stderr += chunk.toString('utf8');
			}
		});
		child.on('error', err => finish(`Failed to spawn: ${err.message}`));
		child.on('close', code => finish(`Exit code: ${code ?? 0}`));
	});
}

