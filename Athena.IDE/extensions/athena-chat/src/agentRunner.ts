/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'node:vm';
import { AgentToolName, isDeletionOnlyPrompt } from './agentTools.js';

export interface RequirementItem {
	id: string;
	label: string;
	status: 'pending' | 'completed' | 'failed';
	evidence?: string;
}

export interface TaskPlan {
	isWebTask: boolean;
	wantsPreview: boolean;
	wantsCreation: boolean;
	wantsDeletionOnly: boolean;
	wantsInspect: boolean;
	dirsCreated: string[];
	filesWritten: string[];
	htmlFiles: string[];
	cssFiles: string[];
	jsFiles: string[];
	syntaxChecked: boolean;
	verified: boolean;
	previewOpened: boolean;
	browserInspected: boolean;
	browserIssues: string[];
	requirements: RequirementItem[];
	readFiles: Set<string>;
	deletedPaths: Set<string>;
}

export interface VerificationResult {
	ok: boolean;
	entryHtmlPath?: string;
	issues: string[];
	summary: string;
}

const WEB_TASK_RE = /\b(html|css|website|webpage|web\s*app|landing|dashboard|calculator|clock|portfolio|frontend|ui|preview)\b/i;
const CREATION_TASK_RE = /\b(create|write|make|build|implement|generate|develop|fix|update|edit|redesign|improve|calculator|website|app|script|program)\b/i;
const PREVIEW_INTENT_RE = /\b(preview|show\s+(?:me\s+)?(?:the\s+)?(?:output|preview|result|ui)|open\s+preview)\b/i;

export function createTaskPlan(prompt: string): TaskPlan {
	const wantsDeletionOnly = isDeletionOnlyPrompt(prompt);
	const isWebTask = !wantsDeletionOnly && WEB_TASK_RE.test(prompt);
	const wantsPreview = isWebTask && (PREVIEW_INTENT_RE.test(prompt) || /\b(html|website|webpage|web\s*app|calculator|ui)\b/i.test(prompt));
	const wantsCreation = !wantsDeletionOnly && CREATION_TASK_RE.test(prompt);
	const wantsInspect = !wantsDeletionOnly && (isWebTask || /\b(inspect|audit|browser|screenshot|verify|check)\b/i.test(prompt));
	const requirements: RequirementItem[] = [];
	if (wantsDeletionOnly) {
		requirements.push({ id: 'delete_target', label: 'Delete requested files/folders', status: 'pending' });
	} else {
		if (wantsCreation || isWebTask) {
			requirements.push({ id: 'write_files', label: 'Create or update deliverable files', status: 'pending' });
		}
		if (isWebTask) {
			requirements.push({ id: 'verify_deliverables', label: 'Verify HTML/CSS/JS deliverables', status: 'pending' });
		}
		if (wantsPreview) {
			requirements.push({ id: 'open_preview', label: 'Open live preview', status: 'pending' });
		}
		if (wantsInspect) {
			requirements.push({ id: 'inspect_browser', label: 'Inspect rendered output in Chromium', status: 'pending' });
		}
	}
	return {
		isWebTask,
		wantsPreview,
		wantsCreation,
		wantsDeletionOnly,
		wantsInspect,
		dirsCreated: [],
		filesWritten: [],
		htmlFiles: [],
		cssFiles: [],
		jsFiles: [],
		syntaxChecked: false,
		verified: false,
		previewOpened: false,
		browserInspected: false,
		browserIssues: [],
		requirements,
		readFiles: new Set<string>(),
		deletedPaths: new Set<string>(),
	};
}

function setReq(plan: TaskPlan, id: string, status: RequirementItem['status'], evidence?: string): void {
	const item = plan.requirements.find(r => r.id === id);
	if (item) {
		item.status = status;
		if (evidence !== undefined) item.evidence = evidence;
	}
}

export function formatPendingRequirements(plan: TaskPlan): string {
	const pending = plan.requirements.filter(r => r.status !== 'completed');
	if (pending.length === 0) return '';
	return `Remaining requirements: ${pending.map(r => `[${r.status}] ${r.label}`).join('; ')}`;
}

export function sanitizeCompletionClaims(reply: string, plan: TaskPlan, executedTools: Set<string>): string {
	let out = reply.trim();
	const claimsBrowser = /\b(inspect_browser|browser\s+audit|browser\s+inspection|inspected\s+in\s+(?:the\s+)?browser|checked\s+in\s+chromium)\b/i.test(out);
	const claimsVisual = /\b(visually\s+inspected|visual\s+inspection|screenshot\s+analys(?:is|ed)|analysed\s+(?:the\s+)?screenshot)\b/i.test(out);
	if (claimsBrowser && !plan.browserInspected && !executedTools.has('inspect_browser')) {
		out = out.replace(/[^.!?\n]*(?:inspect_browser|browser\s+audit|browser\s+inspection|inspected\s+in\s+(?:the\s+)?browser|checked\s+in\s+chromium)[^.!?\n]*[.!?]?/gi, '').trim();
		out = `${out}${out ? '\n' : ''}Note: inspect_browser was not executed in this run.`;
	} else if (claimsVisual && !executedTools.has('vision_screenshot_analysis')) {
		out = `${out}${out ? '\n' : ''}Note: DOM/layout audit ran via inspect_browser without vision-model screenshot analysis.`;
	}
	if (plan.wantsDeletionOnly && plan.deletedPaths.size === 0 && !executedTools.has('delete_path')) {
		out = `No files or folders were deleted (delete_path was not executed).`;
	}
	return out;
}

export function recordTaskStep(plan: TaskPlan, action: AgentToolName, ok: boolean, resolvedPath?: string): void {
	if (!ok) {
		if (action === 'inspect_browser') setReq(plan, 'inspect_browser', 'failed');
		if (action === 'preview_app') setReq(plan, 'open_preview', 'failed');
		return;
	}
	if (action === 'create_dir' && resolvedPath && !plan.dirsCreated.includes(resolvedPath)) {
		plan.dirsCreated.push(resolvedPath);
	}
	if ((action === 'write_file' || action === 'edit_file') && resolvedPath) {
		if (!plan.filesWritten.includes(resolvedPath)) plan.filesWritten.push(resolvedPath);
		if (/\.html?$/i.test(resolvedPath) && !plan.htmlFiles.includes(resolvedPath)) plan.htmlFiles.push(resolvedPath);
		if (/\.css$/i.test(resolvedPath) && !plan.cssFiles.includes(resolvedPath)) plan.cssFiles.push(resolvedPath);
		if (/\.m?js$/i.test(resolvedPath) && !plan.jsFiles.includes(resolvedPath)) plan.jsFiles.push(resolvedPath);
		plan.verified = false;
		plan.browserInspected = false;
		setReq(plan, 'write_files', 'completed', resolvedPath);
		setReq(plan, 'verify_deliverables', 'pending');
		setReq(plan, 'inspect_browser', 'pending');
	}
	if (action === 'delete_path') {
		if (resolvedPath) plan.deletedPaths.add(path.resolve(resolvedPath));
		setReq(plan, 'delete_target', 'completed', resolvedPath);
	}
	if (action === 'preview_app') {
		plan.previewOpened = true;
		setReq(plan, 'open_preview', 'completed', resolvedPath);
	}
	if (action === 'inspect_browser') {
		plan.browserInspected = true;
		setReq(plan, 'inspect_browser', 'completed', resolvedPath);
	}
}

export function buildBlockedToolGuidance(
	blockedTool: AgentToolName,
	plan: TaskPlan,
	baseDir: string,
	hasMcpTools: boolean,
	originalPrompt: string,
): string {
	const taskSnippet = originalPrompt.trim().replace(/\s+/g, ' ').slice(0, 160);
	const pending = formatPendingRequirements(plan);
	if (blockedTool === 'create_dir') {
		return `The directory in "${baseDir}" already exists. Do NOT call create_dir again. Proceed to the next step for "${taskSnippet}": ${hasMcpTools ? 'retrieve relevant design/component resources with available MCP tools if helpful, or ' : ''}create the required files (e.g. index.html) using write_file.${pending ? ` ${pending}` : ''}`;
	}
	if (plan.filesWritten.length === 0 && (plan.wantsCreation || plan.isWebTask)) {
		return `Do NOT repeat ${blockedTool}. Next action for "${taskSnippet}": write the required files inside "${baseDir}" using write_file${hasMcpTools ? ' (or query MCP tools once if needed)' : ''}.${pending ? ` ${pending}` : ''}`;
	}
	return `Do NOT repeat ${blockedTool}. Proceed to the next pending step for "${taskSnippet}".${pending ? ` ${pending}` : ''}`;
}

export class ExecutionTracker {
	private readonly callCounts = new Map<string, number>();
	private readonly failCounts = new Map<string, number>();
	private readonly fatalErrors = new Set<string>();
	private readonly blockedToolCounts = new Map<string, number>();
	public consecutiveFailedSteps = 0;

	public signature(name: AgentToolName, args: Record<string, unknown>): string {
		const keys = Object.keys(args).sort();
		const sorted: Record<string, unknown> = {};
		for (const k of keys) {
			sorted[k] = args[k];
		}
		return `${name}:${JSON.stringify(sorted)}`;
	}

	public shouldHideTool(name: AgentToolName): boolean {
		const blocked = this.blockedToolCounts.get(String(name)) ?? 0;
		return name === 'create_dir' ? blocked >= 1 : blocked >= 2;
	}

	/** Returns a blocking error message if this exact call is repeating futilely, otherwise undefined. */
	public checkBeforeRun(name: AgentToolName, args: Record<string, unknown>): string | undefined {
		const sig = this.signature(name, args);
		if (this.fatalErrors.has(sig)) {
			this.blockedToolCounts.set(String(name), (this.blockedToolCounts.get(String(name)) ?? 0) + 1);
			return `Error: blocked retry of ${name} after an unrecoverable policy/guard error. Fix the underlying issue or change your approach.`;
		}
		const fails = this.failCounts.get(sig) ?? 0;
		if (fails >= 2) {
			this.blockedToolCounts.set(String(name), (this.blockedToolCounts.get(String(name)) ?? 0) + 1);
			return `Error: blocked repeated failed call to ${name} with identical arguments (${fails} prior failures). Change your approach or fix the missing prerequisite first.`;
		}
		const total = this.callCounts.get(sig) ?? 0;
		const isSingleSuccessTool = String(name).startsWith('mcp__') || name === 'list_dir' || name === 'read_file' || name === 'search_files' || name === 'create_dir';
		const limit = isSingleSuccessTool ? (fails === 0 ? 1 : 2) : 2;
		if (total >= limit) {
			this.blockedToolCounts.set(String(name), (this.blockedToolCounts.get(String(name)) ?? 0) + 1);
			return `Error: blocked redundant identical call to ${name}. Use the results you already received or proceed to the next step.`;
		}
		return undefined;
	}

	public recordResult(name: AgentToolName, args: Record<string, unknown>, ok: boolean, resultText?: string): void {
		const sig = this.signature(name, args);
		this.callCounts.set(sig, (this.callCounts.get(sig) ?? 0) + 1);
		if (ok) {
			this.failCounts.delete(sig);
			this.fatalErrors.delete(sig);
			this.consecutiveFailedSteps = 0;
		} else {
			this.failCounts.set(sig, (this.failCounts.get(sig) ?? 0) + 1);
			if (resultText && /(?:PSSecurityException|running scripts is disabled|outside the permitted workspace|was deleted in this task|refused to overwrite)/i.test(resultText)) {
				this.fatalErrors.add(sig);
			}
		}
	}
}

function validateCssBraces(css: string, label: string): string | undefined {
	let depth = 0;
	let inStr: string | null = null;
	let inComment = false;
	for (let i = 0; i < css.length; i++) {
		const ch = css[i];
		const next = css[i + 1];
		if (inComment) {
			if (ch === '*' && next === '/') { inComment = false; i++; }
			continue;
		}
		if (!inStr && ch === '/' && next === '*') { inComment = true; i++; continue; }
		if (inStr) {
			if (ch === '\\') { i++; continue; }
			if (ch === inStr) inStr = null;
			continue;
		}
		if (ch === '"' || ch === "'") { inStr = ch; continue; }
		if (ch === '{') depth++;
		else if (ch === '}') {
			depth--;
			if (depth < 0) return `Malformed CSS in ${label}: unexpected closing '}'.`;
		}
	}
	if (depth !== 0) {
		return `Malformed CSS in ${label}: unclosed '{' block (brace depth ${depth}).`;
	}
	return undefined;
}

function validateJsSyntax(code: string, label: string): string | undefined {
	try {
		new vm.Script(code, { filename: label });
		return undefined;
	} catch (err) {
		return `JavaScript syntax error in ${label}: ${(err as Error).message}`;
	}
}

function findEntryHtml(baseDir: string, plan: TaskPlan): string | undefined {
	const existingHtml = plan.htmlFiles.find(f => fs.existsSync(f));
	if (existingHtml) return existingHtml;
	for (const rel of ['index.html', 'public/index.html', 'src/index.html']) {
		const candidate = path.join(baseDir, rel);
		if (fs.existsSync(candidate)) return candidate;
	}
	for (const dir of plan.dirsCreated) {
		const candidate = path.join(dir, 'index.html');
		if (fs.existsSync(candidate)) return candidate;
	}
	return undefined;
}

/** Verifies actual on-disk project deliverables against the tracked task plan before reporting completion. */
export function verifyProjectDeliverables(baseDir: string, plan: TaskPlan): VerificationResult {
	const issues: string[] = [];

	for (const filePath of plan.filesWritten) {
		if (!fs.existsSync(filePath)) {
			issues.push(`Expected written file does not exist on disk: ${filePath}`);
		}
	}

	if (plan.wantsCreation && plan.filesWritten.length === 0 && !plan.isWebTask) {
		issues.push('No files were created or updated on disk.');
	}

	let entryHtmlPath: string | undefined;
	if (plan.isWebTask) {
		entryHtmlPath = findEntryHtml(baseDir, plan);
		if (!entryHtmlPath) {
			issues.push('Missing required HTML file (e.g. index.html). Write a complete HTML file with write_file.');
		} else {
			const html = fs.readFileSync(entryHtmlPath, 'utf8');
			if (html.trim().length < 60) {
				issues.push(`HTML file ${entryHtmlPath} is too short/empty.`);
			}
			if (/<!--[^>]*(?:will be inserted|goes here|buttons here|placeholder)[^>]*-->/i.test(html)
				|| /\/\/[^\n]*(?:code goes here|javascript goes here|todo)/i.test(html)
				|| (/\bhello,?\s*world\b/i.test(html) && html.length < 400)) {
				issues.push(`HTML file ${entryHtmlPath} contains placeholder comments or stub content instead of real implementation.`);
			}

			const htmlDir = path.dirname(entryHtmlPath);
			const assetRefs = [...html.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]);
			for (const ref of assetRefs) {
				if (/^(?:https?:|data:|mailto:|#|\/\/)/i.test(ref)) continue;
				const cleanRef = ref.split(/[?#]/)[0];
				if (!cleanRef) continue;
				const resolvedAsset = path.resolve(htmlDir, cleanRef);
				if (!fs.existsSync(resolvedAsset)) {
					issues.push(`HTML references missing asset "${ref}" (expected at ${resolvedAsset}).`);
				}
			}

			// Validate inline <style> blocks and external .css files
			const styleBlocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
			styleBlocks.forEach((m, idx) => {
				const err = validateCssBraces(m[1], `${path.basename(entryHtmlPath!)} <style #${idx + 1}>`);
				if (err) issues.push(err);
			});
			for (const cssFile of plan.cssFiles) {
				if (fs.existsSync(cssFile)) {
					const cssText = fs.readFileSync(cssFile, 'utf8');
					if (cssText.trim().length < 20 || (cssText.trim().length < 150 && /\/\*\s*(?:Add|Your|TODO|placeholder)/i.test(cssText))) {
						issues.push(`CSS file ${cssFile} is too short or contains placeholder comments. Write complete styling rules.`);
					}
					const err = validateCssBraces(cssText, cssFile);
					if (err) issues.push(err);
				}
			}

			// Validate inline <script> blocks and external .js files
			const scriptBlocks = [...html.matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)];
			scriptBlocks.forEach((m, idx) => {
				const body = m[1].trim();
				if (body) {
					const err = validateJsSyntax(body, `${path.basename(entryHtmlPath!)} <script #${idx + 1}>`);
					if (err) issues.push(err);
				}
			});
			for (const jsFile of plan.jsFiles) {
				if (fs.existsSync(jsFile)) {
					const jsText = fs.readFileSync(jsFile, 'utf8');
					if (jsText.trim().length < 15 || (jsText.trim().length < 150 && /\/\/\s*(?:Add|Your|TODO|placeholder|code goes here)/i.test(jsText))) {
						issues.push(`JS file ${jsFile} is too short or contains placeholder comments. Write complete interactive logic.`);
					}
					const err = validateJsSyntax(jsText, jsFile);
					if (err) issues.push(err);
				}
			}
			plan.syntaxChecked = true;
		}
	} else {
		for (const jsFile of plan.jsFiles) {
			if (fs.existsSync(jsFile)) {
				const err = validateJsSyntax(fs.readFileSync(jsFile, 'utf8'), jsFile);
				if (err) issues.push(err);
			}
		}
		if (plan.jsFiles.length > 0) plan.syntaxChecked = true;
	}

	const ok = issues.length === 0;
	plan.verified = ok;
	const summary = ok
		? `Verified ${plan.filesWritten.length} file(s)${entryHtmlPath ? ` (entry: ${entryHtmlPath})` : ''}.`
		: `Verification failed (${issues.length} issue(s)):\n- ${issues.join('\n- ')}`;
	setReq(plan, 'verify_deliverables', ok ? 'completed' : 'failed', summary);
	return { ok, entryHtmlPath, issues, summary };
}
