/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getWindowsDesktopDir } from './athenaLogger.js';
import { DesignRetriever, loadKnowledgeBaseFromDir, TargetFramework } from './design-intelligence/index.js';

export type AgentToolName = 'create_dir' | 'read_file' | 'list_dir' | 'search_files' | 'write_file' | 'edit_file' | 'delete_path' | 'run_command' | 'preview_app' | 'inspect_browser' | 'generate_image' | 'generate_video' | (string & {});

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

const VALID_TOOLS = new Set<AgentToolName>(['create_dir', 'read_file', 'list_dir', 'search_files', 'write_file', 'edit_file', 'delete_path', 'run_command', 'preview_app', 'inspect_browser', 'generate_image', 'generate_video']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.build', 'out', 'dist', '.next', '.gradle']);
const BINARY_MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|ico|mp4|webm|mov|avi|mp3|wav|ogg)$/i;

export function isMutatingTool(name: AgentToolName): boolean {
	return name === 'create_dir' || name === 'write_file' || name === 'edit_file' || name === 'delete_path' || name === 'run_command' || name === 'generate_image' || name === 'generate_video' || String(name).startsWith('mcp__');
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
	if (name === 'run_command' || name === 'delete_path' || String(name).startsWith('mcp__')) {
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
					path: { type: 'string', description: 'Directory path to create relative to the current project folder (e.g. src or website).' },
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
	{
		type: 'function',
		function: {
			name: 'generate_image',
			description: 'Generate a real image file (.png, .jpg, .webp, or .svg) inside the workspace. Uses a running local AI image server (Stable Diffusion/Forge/LocalAI) if available, otherwise renders the detailed SVG artwork you pass in `svg` directly into a real PNG/JPG/SVG image.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Output image file path (e.g. cat.png, assets/hero.jpg, logo.svg).' },
					prompt: { type: 'string', description: 'Detailed description of the image to generate.' },
					svg: { type: 'string', description: 'Detailed standalone <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">...</svg> artwork depicting the prompt cleanly as a fallback when no GPU diffusion server is running.' },
					width: { type: 'number', description: 'Image width in pixels (default 512).' },
					height: { type: 'number', description: 'Image height in pixels (default 512).' },
				},
				required: ['path', 'prompt'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'generate_video',
			description: 'Generate a real animated video file (.webm) inside the workspace for a website or project.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Output video file path (e.g. promo.webm).' },
					prompt: { type: 'string', description: 'Visual description of the video animation.' },
					durationSec: { type: 'number', description: 'Duration in seconds (default 3, max 8).' },
				},
				required: ['path', 'prompt'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'inspect_browser',
			description: 'Open a local HTML file or running dev server URL in headless Chromium via Playwright to check desktop/mobile layout overflow, console errors, failed network requests, and capture a screenshot.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Workspace-relative HTML file path (e.g. index.html) when not passing a URL.' },
					url: { type: 'string', description: 'Running local server URL (e.g. http://127.0.0.1:3000).' },
				},
			},
		},
	},
];

export function buildFallbackSceneSvg(prompt: string, width = 512, height = 512): string {
	const safeText = prompt.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]!)).slice(0, 60);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#818cf8"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#bg)"/>
  <circle cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.42)}" r="${Math.round(Math.min(width, height) * 0.22)}" fill="url(#accent)" opacity="0.22"/>
  <circle cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.42)}" r="${Math.round(Math.min(width, height) * 0.14)}" fill="url(#accent)" opacity="0.55"/>
  <text x="50%" y="${Math.round(height * 0.78)}" text-anchor="middle" fill="#e2e8f0" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="600">${safeText || 'Generated Image'}</text>
</svg>`;
}

export function isSmallLocalModel(modelName: string): boolean {
	return /\b(?:0\.5b|1b|1\.5b|2b|3b|4b|7b|8b)\b|athena-pro|moondream/i.test(modelName);
}

let cachedDesignRetriever: DesignRetriever | undefined;

function getDesignRetriever(): DesignRetriever | undefined {
	if (!cachedDesignRetriever) {
		cachedDesignRetriever = new DesignRetriever(loadKnowledgeBaseFromDir());
	}
	return cachedDesignRetriever;
}

/** Returns a compact (<=250-token) retrieved design-guidance block for UI/web prompts. */
export function getUiDesignContext(prompt: string, options?: { tokenBudget?: number; framework?: TargetFramework }): string {
	try {
		const retriever = getDesignRetriever();
		const base = retriever ? retriever.retrieve(prompt, options).formattedContext : '';
		if (/\b(portfolio|personal\s*site|showcase|landing\s*page)\b/i.test(prompt)) {
			const portfolioGuide = [
				'Portfolio/Landing Pattern:',
				'- Sections: Sticky header nav (brand + links + mobile toggle), Hero (eyebrow, h1, lead, primary + ghost CTA), Filterable Projects grid (category filter buttons + cards with tags/stack), About + 3 metrics, Contact form (name/email/message + status feedback), Footer.',
				'- Palette: Dark slate (#0b0f17 bg, #121826 surface, #232d42 border, #f1f5f9 text, #94a3b8 muted, #38bdf8 accent).',
				'- Write complete, working HTML, CSS, and JS (either self-contained index.html or index.html + styles.css + script.js) with zero placeholder text.',
			].join('\n');
			return base ? `${base}\n${portfolioGuide}` : portfolioGuide;
		}
		return base;
	} catch {
		return '';
	}
}

/** Trims heavy/unused tool schemas for <=8B local models and stages preview_app until files exist. */
export function isDeletionOnlyPrompt(prompt: string): boolean {
	const hasDelete = /\b(delete|remove|erase|wipe|clean\s*up)\b/i.test(prompt);
	const hasCreateOrEdit = /\b(create|write|make|build|implement|generate|develop|add|edit|modify|update|fix|redesign|preview)\b/i.test(prompt);
	return hasDelete && !hasCreateOrEdit;
}

export function getToolsForModel(modelName: string, prompt: string, stage: 'initial' | 'ready' = 'ready') {
	if (isDeletionOnlyPrompt(prompt)) {
		return AGENT_TOOLS_SCHEMA.filter(t => t.function.name === 'delete_path' || t.function.name === 'list_dir' || t.function.name === 'read_file');
	}
	const isSmall = isSmallLocalModel(modelName);
	const wantMedia = /\b(image|picture|photo|icon|logo|svg|draw|render|video|animation|webm|mp4)\b/i.test(prompt);
	const wantSearchOrDelete = /\b(search|find|grep|delete|remove|clean)\b/i.test(prompt);
	const wantEdit = /\b(edit|modify|update|fix|change|replace|improve|redesign|polish|refactor)\b/i.test(prompt);
	return AGENT_TOOLS_SCHEMA.filter(t => {
		const n = t.function.name;
		if (stage === 'initial' && (n === 'preview_app' || n === 'inspect_browser')) return false;
		if (!isSmall) return true;
		if (n === 'generate_image' || n === 'generate_video') return wantMedia;
		if (n === 'search_files' || n === 'delete_path') return wantSearchOrDelete;
		if (stage === 'initial' && n === 'edit_file' && !wantEdit) return false;
		return true;
	});
}

export function getAgentSystemPrompt(baseDir: string, desktopDir = getWindowsDesktopDir(), hasOpenProject = true, includeTextToolHint = false, compact = false): string {
	const shell = process.platform === 'win32' ? 'PowerShell' : 'sh';
	if (compact) {
		const lines = [
			`You are Athena in Athena.IDE (${process.platform}/${shell}). ${hasOpenProject ? 'Active Workspace (already exists, do NOT call create_dir on it)' : 'Dir'}: ${baseDir}`,
			'Sequence: 1) If MCP design/docs tools are relevant, query once; 2) Write complete real files via write_file using relative paths (for web/HTML tasks, put HTML, <style>, and <script> into index.html first); 3) Call preview_app and inspect_browser.',
			'Rules: NEVER repeat an identical succeeded tool call, NEVER write placeholder comments ("<!-- ... -->", "// code goes here"), and NEVER switch to unrelated folders. On Windows PowerShell use `;` (not `&&`). Summarize in 1-2 sentences after tools finish.',
		];
		if (includeTextToolHint) {
			lines.push('Tool format: <athena_tool>{"tool":"write_file","args":{"path":"index.html","content":"..."}}</athena_tool>');
		}
		return lines.join('\n');
	}
	const lines = [
		'You are Athena, an expert multi-language AI software engineer inside Athena.IDE.',
		`OS: ${process.platform} (${shell})`,
		hasOpenProject ? `Open Project Folder (ALL files & folders MUST go inside here): ${baseDir}` : `Working Directory: ${baseDir}`,
		...(hasOpenProject ? [] : [`Desktop: ${desktopDir}`]),
		'Rules:',
		'- Follow ONLY the user\'s latest request using the real tools below.',
		hasOpenProject
			? '- ALWAYS create and edit files/folders directly inside the Open Project Folder using relative paths (e.g. "sum.cpp", "clock/index.html"). NEVER invent C:\\Users\\Admin or Desktop unless explicitly asked.'
			: '- Work inside Working Directory unless the user explicitly gives another path.',
		'- Support ANY programming language requested (C++, C, Python, Java, Rust, Go, JavaScript, TypeScript, HTML/CSS, C#, etc.) by writing real files via create_dir / write_file / edit_file.',
		'- For images or videos, NEVER call write_file on .png/.jpg/.webp/.mp4/.webm. Use generate_image (and provide clean detailed <svg> markup in `svg`) or generate_video instead.',
		'- NEVER reply with "Files created/edited" or paste source code in chat without calling write_file/create_dir first. Always execute tools first, then summarize in 1-3 short sentences without code blocks.',
		'- On Windows PowerShell, use `;` instead of `&&` in run_command, and `.\` to run executables (e.g. `g++ -o sum.exe sum.cpp; if ($?) { .\\sum.exe }`).',
		'- For UI/web/image design, use cohesive RGB/RGBA/Hex color grading (e.g., rich dark surfaces `rgb(15, 23, 42)`, vibrant accents `rgb(56, 189, 248)` / `rgb(244, 114, 182)`, soft gradients, and accessible contrast >= 4.5:1).',
		'- If the user only asks a question/explanation, answer directly without running tools.',
		'- Only report file paths, outputs, and errors tools actually returned.',
	];
	if (includeTextToolHint) {
		lines.push('To call a tool, output ONLY: <athena_tool>{"tool":"write_file","args":{"path":"main.py","content":"print(1)"}}</athena_tool> (tools: create_dir, write_file, edit_file, read_file, list_dir, search_files, delete_path, run_command, preview_app).');
	}
	return lines.join('\n');
}

const PURE_QUESTION_RE = /^(?:what|why|how|who|when|where|explain|describe|tell me|can you explain)\b/i;
const ACTION_INTENT_RE = /\b(create|write|make|build|implement|generate|develop|draw|render|add|edit|modify|update|fix|delete|remove|rename|run|execute|compile|test|check|audit|verify|inspect|review|improve|enhance|polish|redesign|style|refactor|change|replace|try again|retry|redo|folder|sub-?folder|file|image|picture|photo|icon|logo|video|website|webpage|app|program|script|code|clock|portfolio)\b/i;

export function requiresToolExecution(prompt: string): boolean {
	const trimmed = prompt.trim();
	if (!trimmed) {
		return false;
	}
	if (PURE_QUESTION_RE.test(trimmed) && !/\b(create|write|make|build|run|execute|compile|edit|fix|delete|check|audit|verify|inspect|review|update|preview)\b/i.test(trimmed)) {
		return false;
	}
	return ACTION_INTENT_RE.test(trimmed);
}

export function userExplicitlyRequestedExternalPath(prompt: string): boolean {
	return /\bdesktop\b|\bdocuments\b|\bdownloads\b|[a-z]:[\\/]|~[\\/]/i.test(prompt);
}

/** Keeps tool paths inside the open project folder when local models hallucinate Desktop/Admin paths unprompted. */
export function scopeToolArgsToProject(
	name: AgentToolName,
	args: Record<string, unknown>,
	baseDir: string,
	hasOpenProject: boolean,
	allowExternalPath: boolean,
): Record<string, unknown> {
	if (!hasOpenProject || allowExternalPath || String(name).startsWith('mcp__')) {
		return args;
	}
	const out = { ...args };
	if (name === 'run_command') {
		if (typeof out.cwd === 'string' && out.cwd.trim()) {
			const resolvedCwd = resolveDevicePath(out.cwd, baseDir);
			if (!isPathInsideDir(resolvedCwd, baseDir)) {
				out.cwd = baseDir;
			}
		}
		return out;
	}
	if (name === 'delete_path') {
		const rawDel = typeof out.path === 'string' ? out.path.trim() : '';
		if (rawDel) {
			const resolvedDel = resolveDevicePath(rawDel, baseDir);
			if (!isPathInsideDir(resolvedDel, baseDir)) {
				return out;
			}
		}
		return out;
	}
	const raw = typeof out.path === 'string' ? out.path.trim() : '';
	if (!raw) {
		return out;
	}
	const resolved = resolveDevicePath(raw, baseDir);
	if (isPathInsideDir(resolved, baseDir)) {
		return out;
	}
	const desktopMatch = raw.match(/(?:^|[\\/])desktop[\\/](.+)$/i);
	let candidateRel = desktopMatch?.[1]?.replace(/^[\\/]+/, '') ?? '';
	if (!candidateRel) {
		const parts = resolved.split(/[\\/]+/).filter(Boolean);
		const usersIdx = parts.findIndex(p => /^users$/i.test(p));
		if (usersIdx >= 0 && parts.length > usersIdx + 2) {
			candidateRel = parts.slice(usersIdx + 2).join(path.sep);
		} else {
			candidateRel = path.basename(resolved);
		}
	}
	if (!candidateRel || /^(?:desktop|documents|downloads)$/i.test(candidateRel)) {
		return out;
	}
	const remapped = path.resolve(baseDir, candidateRel);
	if (isPathInsideDir(remapped, baseDir)) {
		out.path = path.relative(baseDir, remapped) || '.';
	}
	return out;
}

/** Strips large pasted code blocks from final chat prose once files were already modified on disk. */
export function compactChatReply(text: string, didModifyFiles: boolean): string {
	if (!didModifyFiles || !text) {
		return text.trim();
	}
	let stripped = text
		.replace(/```[a-z0-9_-]*\r?\n([\s\S]*?)```/gi, (full, body: string) => {
			const lines = body.trim().split(/\r?\n/);
			return lines.length >= 4 || body.length > 180 ? '' : full;
		})
		.replace(/\r?\n?(?:Here(?:'s| is) (?:the |what )?(?:full )?(?:content|code) (?:of|for)[^\n:]*:\s*)$/gim, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	if (stripped.length > 650) {
		stripped = `${stripped.slice(0, 647).trimEnd()}...`;
	}
	return stripped;
}

const MAX_CONTEXT_MESSAGES = 6;
const MAX_PRIOR_ASSISTANT_CHARS = 240;

export interface ConversationInputMessage {
	role: string;
	content: string;
	images?: string[];
}

export interface ConversationOutputMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
	images?: string[];
}

function sanitizePriorAssistantText(text: string): string {
	// Strip code dumps & "Files created/edited:" templates so later turns don't mimic text instead of calling real tools.
	const stripped = text
		.replace(/```[\s\S]*?```/g, '')
		.replace(/Files created\/edited:[\s\S]*/i, 'Completed the previous workspace action.')
		.replace(/\s+/g, ' ')
		.trim();
	if (!stripped) {
		return 'Completed the previous step.';
	}
	return stripped.length > MAX_PRIOR_ASSISTANT_CHARS
		? `${stripped.slice(0, MAX_PRIOR_ASSISTANT_CHARS)}...`
		: stripped;
}

export function buildModelConversation(
	baseDir: string,
	desktopDir: string,
	hasOpenProject: boolean,
	messages: ReadonlyArray<ConversationInputMessage>,
	compact = false,
): ConversationOutputMessage[] {
	const clean = messages.filter(
		(m): m is ConversationInputMessage & { role: 'user' | 'assistant' } =>
			(m.role === 'user' || m.role === 'assistant') &&
			typeof m.content === 'string' &&
			(m.content.trim().length > 0 || (m.role === 'user' && Array.isArray(m.images) && m.images.length > 0)),
	);
	let windowed = clean.slice(-MAX_CONTEXT_MESSAGES);
	const firstUserIdx = windowed.findIndex(m => m.role === 'user');
	if (firstUserIdx > 0) {
		windowed = windowed.slice(firstUserIdx);
	}
	const lastIdx = windowed.length - 1;
	const formatted: ConversationOutputMessage[] = windowed.map((m, idx) => {
		const imgs = m.role === 'user' && Array.isArray(m.images)
			? m.images.filter((s): s is string => typeof s === 'string' && s.length > 0)
			: undefined;
		const content = idx < lastIdx && m.role === 'assistant'
			? sanitizePriorAssistantText(m.content)
			: (m.content.trim().length > 0 ? m.content : 'Please analyze this image.');
		return imgs && imgs.length > 0
			? { role: m.role, content, images: imgs }
			: { role: m.role, content };
	});
	return [
		{ role: 'system', content: getAgentSystemPrompt(baseDir, desktopDir, hasOpenProject, false, compact) },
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

/** Removes raw/partial <think>, <athena_tool>, <tool_call>, and JSON tool blobs from visible chat text. */
export function stripToolMarkup(text: string): string {
	let out = text
		.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
		.replace(/<(?:athena_tool|tool_call|tool_response)>[\s\S]*?(?:<\/(?:athena_tool|tool_call|tool_response)>|$)/gi, '')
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

export function parseTextToolCalls(
	text: string,
	allowedTools?: ReadonlyArray<{ function: { name: string; parameters?: Record<string, unknown> } }>,
): ParsedToolCall[] {
	const allowedMap = allowedTools
		? new Map<string, string[]>(
			allowedTools.map(t => [
				t.function.name,
				Array.isArray(t.function.parameters?.required)
					? (t.function.parameters!.required as unknown[]).filter((r): r is string => typeof r === 'string')
					: [],
			]),
		)
		: undefined;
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
		if (!name) {
			return;
		}
		if (allowedMap) {
			if (!allowedMap.has(String(name))) {
				return;
			}
		} else if (!VALID_TOOLS.has(name) && !String(name).startsWith('mcp__')) {
			return;
		}
		let rawArgs = parsed.args ?? parsed.arguments;
		if (typeof rawArgs === 'string') {
			const rawStr = rawArgs;
			try {
				rawArgs = JSON.parse(rawStr) as unknown;
			} catch {
				try {
					rawArgs = JSON.parse(repairJsonControlChars(rawStr)) as unknown;
				} catch {
					rawArgs = {};
				}
			}
		}
		const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs as Record<string, unknown> : {};
		if (allowedMap) {
			const reqKeys = allowedMap.get(String(name)) ?? [];
			if (reqKeys.some(k => !(k in args) || args[k] === undefined || args[k] === null || args[k] === '')) {
				return;
			}
		}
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
		case 'inspect_browser':
			return { summary: `Inspect ${String(args.url ?? args.path ?? 'index.html')} in Chromium`, detail: String(args.url ?? resolveDevicePath(args.path ?? 'index.html', baseDir)) };
		case 'generate_image':
			return { summary: `Generate image ${String(args.path ?? 'image.png')}`, detail: `${resolveDevicePath(args.path ?? 'image.png', baseDir)}\nPrompt: ${String(args.prompt ?? '')}` };
		case 'generate_video':
			return { summary: `Generate video ${String(args.path ?? 'video.webm')}`, detail: `${resolveDevicePath(args.path ?? 'video.webm', baseDir)}\nPrompt: ${String(args.prompt ?? '')}` };
		default: {
			const label = String(name).startsWith('mcp__') ? `MCP ${String(name).slice(5).replace(/__/g, '/')}` : String(name);
			return { summary: `Run ${label}`, detail: JSON.stringify(args) };
		}
	}
}

export function getCommandDirCandidate(command: string, cwd: string): string | undefined {
	const match = command.match(/(?:mkdir|md|New-Item(?:\s+[^;|\n]*?-Path)?)\s+(?:-ItemType\s+Directory\s+)?(?:-Force\s+)?(?:"([^"]+)"|'([^']+)'|([^\s;|&]+))/i);
	const raw = match?.[1] || match?.[2] || match?.[3];
	return raw ? resolveDevicePath(raw, cwd) : undefined;
}

export interface ToolExecutionOptions {
	hasOpenProject?: boolean;
	allowExternalPath?: boolean;
	desktopDir?: string;
	readFiles?: Set<string>;
	deletedPaths?: Set<string>;
}

function isDeletedPath(target: string, deletedPaths?: Set<string>): boolean {
	if (!deletedPaths || deletedPaths.size === 0) return false;
	const resolved = path.resolve(target).toLowerCase();
	for (const d of deletedPaths) {
		const norm = path.resolve(d).toLowerCase();
		if (resolved === norm || resolved.startsWith(norm + path.sep)) {
			return true;
		}
	}
	return false;
}

export function normalizeWindowsCommand(command: string): string {
	return command.replace(/(^|[\s;|&({])(npm|npx)(?=\s|$|[;|&)}])/gi, '$1$2.cmd');
}

/** Resolves a tool path and blocks traversal outside permitted workspace/Desktop roots. */
export function resolveScopedPath(
	rawPath: unknown,
	baseDir: string,
	opts: ToolExecutionOptions = {},
): { ok: true; path: string } | { ok: false; error: string } {
	const desktopDir = opts.desktopDir ?? getWindowsDesktopDir();
	const resolved = path.resolve(resolveDevicePath(rawPath, baseDir, desktopDir));
	if (isPathInsideDir(resolved, baseDir)) {
		return { ok: true, path: resolved };
	}
	const raw = typeof rawPath === 'string' ? rawPath.trim() : '';
	const explicitDesktop = /^~?[\\/]?desktop(?:[\\/]|$)/i.test(raw) || isPathInsideDir(resolved, desktopDir);
	if (opts.allowExternalPath && (explicitDesktop || !opts.hasOpenProject || path.isAbsolute(raw))) {
		return { ok: true, path: resolved };
	}
	if (!opts.hasOpenProject && explicitDesktop) {
		return { ok: true, path: resolved };
	}
	return {
		ok: false,
		error: `Error: path "${raw || '.'}" resolves to "${resolved}", which is outside the permitted workspace "${baseDir}". Use a relative path inside the active workspace.`,
	};
}

export async function executeToolCall(
	name: AgentToolName,
	args: Record<string, unknown>,
	baseDir: string,
	signal?: AbortSignal,
	opts: ToolExecutionOptions = {},
): Promise<string> {
	const resolveChecked = (rawPath: unknown): string => {
		const res = resolveScopedPath(rawPath, baseDir, opts);
		if (!res.ok) {
			throw new Error(res.error.replace(/^Error:\s*/, ''));
		}
		return res.path;
	};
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
				const dirPath = resolveChecked(raw);
				if (isDeletedPath(dirPath, opts.deletedPaths)) {
					return `Error: "${raw}" was deleted in this task. Do not recreate deleted folders unless the user explicitly asks.`;
				}
				if (path.resolve(dirPath).toLowerCase() === path.resolve(baseDir).toLowerCase() && fs.existsSync(dirPath)) {
					return `Workspace folder ${dirPath} already exists. Do not call create_dir on it again; proceed directly to write_file (e.g. "index.html") or relevant MCP tools.`;
				}
				fs.mkdirSync(dirPath, { recursive: true });
				return `Created folder ${dirPath}`;
			}
			case 'read_file': {
				const filePath = resolveChecked(args.path);
				const raw = fs.readFileSync(filePath, 'utf8');
				opts.readFiles?.add(path.resolve(filePath));
				const lines = raw.split(/\r?\n/);
				const start = Math.max(1, Number(args.startLine) || 1);
				const end = Math.min(lines.length, Number(args.endLine) || Math.min(lines.length, start + 299));
				const numbered = lines.slice(start - 1, end).map((l, idx) => `${start + idx}: ${l}`).join('\n');
				const truncated = end < lines.length ? `\n... (${lines.length - end} more lines)` : '';
				return `${filePath}:\n${numbered}${truncated}`.slice(0, 24000);
			}
			case 'list_dir': {
				const dirPath = resolveChecked(args.path);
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
				const root = resolveChecked(args.path);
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
				if (BINARY_MEDIA_EXT_RE.test(rawPath)) {
					return `Error: write_file writes text files only and cannot create binary media "${rawPath}". Call generate_image (with path, prompt, and optional svg artwork) or generate_video instead.`;
				}
				const filePath = resolveChecked(rawPath);
				if (isDeletedPath(filePath, opts.deletedPaths)) {
					return `Error: "${rawPath}" was deleted in this task. Do not recreate deleted files unless the user explicitly asks.`;
				}
				const content = typeof args.content === 'string' ? args.content : '';
				if (/\.(?:css|m?js)$/i.test(rawPath) && content.trim().length < 80 && /(?:\/\*\s*(?:Add|Your|TODO|placeholder)|\/\/\s*(?:Add|Your|TODO|placeholder|code goes here))/i.test(content)) {
					return `Error: refused to write placeholder stub to "${rawPath}" (${content.length} chars). Write the complete, working ${path.extname(rawPath)} implementation now.`;
				}
				if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
					const existing = fs.readFileSync(filePath, 'utf8');
					if (existing.trim().length > 80) {
						const hasPlaceholder = /(?:<!--\s*(?:Add|Your|TODO|placeholder)|\/\/\s*(?:TODO|placeholder|code goes here))/i.test(content);
						if (hasPlaceholder && content.trim().length < existing.trim().length) {
							return `Error: refused to overwrite "${rawPath}" (${existing.length} chars) with placeholder/incomplete content. Call read_file("${rawPath}") and use edit_file to preserve working code.`;
						}
						if (opts.readFiles && !opts.readFiles.has(path.resolve(filePath)) && content.trim().length < existing.trim().length * 0.5) {
							return `Error: "${rawPath}" already has ${existing.length} chars of existing code. Call read_file("${rawPath}") first and use edit_file for targeted changes instead of overwriting with a shorter file.`;
						}
					}
				}
				fs.mkdirSync(path.dirname(filePath), { recursive: true });
				fs.writeFileSync(filePath, content, 'utf8');
				opts.readFiles?.add(path.resolve(filePath));
				return `Wrote ${content.length} chars to ${filePath}`;
			}
			case 'edit_file': {
				const rawPath = typeof args.path === 'string' ? args.path.trim() : '';
				if (!rawPath) {
					return 'Error: file path is required for edit_file.';
				}
				const filePath = resolveChecked(rawPath);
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
				const target = resolveChecked(rawPath);
				const desktopRoot = path.resolve(getWindowsDesktopDir());
				const protectedRoots = new Set([path.parse(target).root, path.resolve(os.homedir()), desktopRoot].map(p => p.toLowerCase()));
				if (protectedRoots.has(target.toLowerCase())) {
					return `Error: refusing to delete protected directory ${target}`;
				}
				if (!fs.existsSync(target)) {
					return `Nothing to delete: ${target} does not exist.`;
				}
				const stat = fs.statSync(target);
				const contentsOnly = Boolean(args.contentsOnly) || target.toLowerCase() === path.resolve(baseDir).toLowerCase();
				if (contentsOnly && stat.isDirectory()) {
					const entries = fs.readdirSync(target);
					for (const entry of entries) {
						const child = path.join(target, entry);
						fs.rmSync(child, { recursive: true, force: true });
						opts.deletedPaths?.add(path.resolve(child));
					}
					return `Deleted ${entries.length} item(s) inside ${target}`;
				}
				fs.rmSync(target, { recursive: true, force: true });
				opts.deletedPaths?.add(path.resolve(target));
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
				if (process.platform === 'win32') {
					command = normalizeWindowsCommand(command);
					if (/\s&&\s/.test(command)) {
						// PowerShell 5.1 rejects bash `&&`; convert unquoted separators to sequential execution that halts on non-zero exit.
						command = command.replace(/\s+&&\s+/g, '; if ($? -and ($null -eq $LASTEXITCODE -or $LASTEXITCODE -eq 0)) { ') + ' }'.repeat((command.match(/\s+&&\s+/g) ?? []).length);
					}
				}
				const cwd = resolveChecked(args.cwd);
				return await runHiddenCommand(command, cwd, signal);
			}
			case 'preview_app':
				return 'Preview handled by Athena.IDE extension host.';
			case 'generate_image':
			case 'generate_video':
				return 'Media generation handled by Athena.IDE extension host.';
			default:
				return `Error: unknown tool "${String(name)}".`;
		}
	} catch (err) {
		return `Error executing ${name}: ${(err as Error).message}`;
	}
}

export interface CommandRunOptions {
	timeoutMs?: number;
	onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void;
}

export interface ProjectPreflightInfo {
	exists: boolean;
	hasPackageJson: boolean;
	packageManager: 'npm' | 'pnpm' | 'yarn' | 'none';
	hasNodeModules: boolean;
	scripts: string[];
	hasGit: boolean;
	hasGitRemote: boolean;
}

export function inspectProjectPreflight(dir: string): ProjectPreflightInfo {
	if (!dir || !fs.existsSync(dir)) {
		return { exists: false, hasPackageJson: false, packageManager: 'none', hasNodeModules: false, scripts: [], hasGit: false, hasGitRemote: false };
	}
	const pkgPath = path.join(dir, 'package.json');
	const hasPackageJson = fs.existsSync(pkgPath);
	let scripts: string[] = [];
	if (hasPackageJson) {
		try {
			const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
			scripts = Object.keys(pkg.scripts ?? {});
		} catch {
			// Ignore malformed package.json
		}
	}
	let packageManager: ProjectPreflightInfo['packageManager'] = hasPackageJson ? 'npm' : 'none';
	if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) packageManager = 'pnpm';
	else if (fs.existsSync(path.join(dir, 'yarn.lock'))) packageManager = 'yarn';

	const hasNodeModules = fs.existsSync(path.join(dir, 'node_modules'));
	const gitDir = path.join(dir, '.git');
	const hasGit = fs.existsSync(gitDir);
	let hasGitRemote = false;
	if (hasGit) {
		try {
			const gitCfg = fs.readFileSync(path.join(gitDir, 'config'), 'utf8');
			hasGitRemote = /\[remote\s+"[^"]+"\]/.test(gitCfg);
		} catch {
			// Ignore unreadable git config
		}
	}
	return { exists: true, hasPackageJson, packageManager, hasNodeModules, scripts, hasGit, hasGitRemote };
}

function inferCommandTimeoutMs(command: string, explicitTimeoutMs?: number): number {
	if (explicitTimeoutMs && Number.isFinite(explicitTimeoutMs) && explicitTimeoutMs > 0) {
		return explicitTimeoutMs;
	}
	const lower = command.toLowerCase();
	if (/\b(npm|pnpm|yarn|pip|cargo|winget)\s+(install|i|add|ci|create)\b|npx\s+create-/.test(lower)) {
		return 180_000;
	}
	if (/\b(build|test|compile|tsc|vite|webpack|next)\b/.test(lower)) {
		return 120_000;
	}
	return 45_000;
}

function killProcessTree(pid: number | undefined, child: ReturnType<typeof spawn>): void {
	if (!pid) {
		try { child.kill('SIGKILL'); } catch { /* ignore */ }
		return;
	}
	if (process.platform === 'win32') {
		try {
			spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
		} catch {
			try { child.kill(); } catch { /* ignore */ }
		}
	} else {
		try {
			process.kill(-pid, 'SIGKILL');
		} catch {
			try { child.kill('SIGKILL'); } catch { /* ignore */ }
		}
	}
}

function runHiddenCommand(command: string, cwd: string, signal?: AbortSignal, options?: CommandRunOptions): Promise<string> {
	return new Promise(resolve => {
		const isWin = process.platform === 'win32';
		const bin = isWin ? 'powershell.exe' : '/bin/sh';
		const argv = isWin ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command] : ['-c', command];
		const child = spawn(bin, argv, {
			cwd,
			windowsHide: true,
			detached: !isWin,
			stdio: ['ignore', 'pipe', 'pipe'],
		});

		const timeoutMs = inferCommandTimeoutMs(command, options?.timeoutMs);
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
			killProcessTree(child.pid, child);
			finish(`Command timed out after ${Math.round(timeoutMs / 1000)}s (PID ${child.pid ?? 'unknown'}).`);
		}, timeoutMs);

		signal?.addEventListener('abort', () => {
			killProcessTree(child.pid, child);
			finish('Command aborted by user.');
		}, { once: true });

		child.stdout?.on('data', (chunk: Buffer) => {
			const text = chunk.toString('utf8');
			options?.onOutput?.('stdout', text);
			if (stdout.length < 16000) {
				stdout += text;
			}
		});
		child.stderr?.on('data', (chunk: Buffer) => {
			const text = chunk.toString('utf8');
			options?.onOutput?.('stderr', text);
			if (stderr.length < 8000) {
				stderr += text;
			}
		});
		child.on('error', err => finish(`Failed to spawn: ${err.message}`));
		child.on('close', code => finish(`Exit code: ${code ?? 0}`));
	});
}

