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
	executeToolCall,
	getToolsForModel,
	requiresToolExecution,
	resolveScopedPath,
	userExplicitlyRequestedExternalPath,
} from '../out/agentTools.js';
import { getWindowsDesktopDir } from '../out/athenaLogger.js';
import {
	buildBlockedToolGuidance,
	createTaskPlan,
	ExecutionTracker,
	formatPendingRequirements,
	recordTaskStep,
	sanitizeCompletionClaims,
	verifyProjectDeliverables,
} from '../out/agentRunner.js';

test('workspace path resolution, explicit Desktop requests, and traversal protection', async () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-ws-'));
	const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-out-'));
	try {
		// 1. Relative path resolves inside active workspace
		const rel = resolveScopedPath('calculator/index.html', tmp, { hasOpenProject: true, allowExternalPath: false });
		assert.equal(rel.ok, true);
		if (rel.ok) assert.equal(rel.path, path.join(tmp, 'calculator', 'index.html'));

		// 2. Explicit Desktop request resolves to Desktop when allowExternalPath is true
		assert.equal(userExplicitlyRequestedExternalPath('Create folder on Desktop'), true);
		const desk = resolveScopedPath('Desktop/DemoProj', tmp, {
			hasOpenProject: true,
			allowExternalPath: true,
			desktopDir: getWindowsDesktopDir(),
		});
		assert.equal(desk.ok, true);
		if (desk.ok) assert.equal(desk.path, path.join(getWindowsDesktopDir(), 'DemoProj'));

		// 3. Traversal outside active workspace is blocked for write_file & delete_path
		const travWrite = await executeToolCall(
			'write_file',
			{ path: '../escaped.txt', content: 'nope' },
			tmp,
			undefined,
			{ hasOpenProject: true, allowExternalPath: false },
		);
		assert.ok(travWrite.includes('outside the permitted workspace'));
		assert.equal(fs.existsSync(path.resolve(tmp, '../escaped.txt')), false);

		const outsideFile = path.join(outside, 'keep.txt');
		fs.writeFileSync(outsideFile, 'safe', 'utf8');
		const travDel = await executeToolCall(
			'delete_path',
			{ path: outsideFile },
			tmp,
			undefined,
			{ hasOpenProject: true, allowExternalPath: false },
		);
		assert.ok(travDel.includes('outside the permitted workspace'));
		assert.equal(fs.existsSync(outsideFile), true);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
		fs.rmSync(outside, { recursive: true, force: true });
	}
});

test('intent detection and staged tool availability for 3B models', () => {
	assert.equal(requiresToolExecution('Create a simple functional calculator using Html'), true);
	assert.equal(requiresToolExecution('can you write a code in a folder?'), true);
	assert.equal(requiresToolExecution('Where did you edit the code?'), true);
	assert.equal(requiresToolExecution('What is a closure in JavaScript?'), false);

	const initialTools = getToolsForModel('qwen2.5-coder:3b', 'Create a calculator in Html', 'initial').map(t => t.function.name);
	assert.equal(initialTools.includes('create_dir'), true);
	assert.equal(initialTools.includes('write_file'), true);
	assert.equal(initialTools.includes('read_file'), true);
	assert.equal(initialTools.includes('list_dir'), true);
	assert.equal(initialTools.includes('run_command'), true);
	assert.equal(initialTools.includes('preview_app'), false);

	const readyTools = getToolsForModel('qwen2.5-coder:3b', 'Create a calculator in Html', 'ready').map(t => t.function.name);
	assert.equal(readyTools.includes('preview_app'), true);
	assert.equal(readyTools.includes('edit_file'), true);
});

test('ExecutionTracker detects repeated failed and redundant tool calls', () => {
	const tracker = new ExecutionTracker();
	const args = { path: 'calculator/index.html' };

	assert.equal(tracker.checkBeforeRun('preview_app', args), undefined);
	tracker.recordResult('preview_app', args, false);
	assert.equal(tracker.checkBeforeRun('preview_app', args), undefined);
	tracker.recordResult('preview_app', args, false);

	// 3rd identical attempt after 2 failures is blocked with strategy-change directive
	const blocked = tracker.checkBeforeRun('preview_app', args);
	assert.ok(blocked?.includes('blocked repeated failed call'));

	// MCP calls: block redundant identical success after 1 run, allow different args, allow 1 retry on failure
	assert.equal(tracker.checkBeforeRun('mcp__shadcn__get_project_registries', {}), undefined);
	tracker.recordResult('mcp__shadcn__get_project_registries', {}, true);
	assert.ok(tracker.checkBeforeRun('mcp__shadcn__get_project_registries', {})?.includes('blocked redundant identical call'));
	assert.equal(tracker.checkBeforeRun('mcp__shadcn__list_items_in_registries', { registries: ['@shadcn'] }), undefined);

	assert.equal(tracker.checkBeforeRun('mcp__shadcn__search_items_in_registries', { query: 'button' }), undefined);
	tracker.recordResult('mcp__shadcn__search_items_in_registries', { query: 'button' }, false);
	assert.equal(tracker.checkBeforeRun('mcp__shadcn__search_items_in_registries', { query: 'button' }), undefined);
	tracker.recordResult('mcp__shadcn__search_items_in_registries', { query: 'button' }, false);
	assert.ok(tracker.checkBeforeRun('mcp__shadcn__search_items_in_registries', { query: 'button' })?.includes('blocked repeated failed call'));
});

test('TaskPlan, verification, malformed CSS/JS detection, and missing-file recovery in temp workspace', async () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-e2e-'));
	try {
		const plan = createTaskPlan('Create a functional calculator in Html and show preview');
		assert.equal(plan.isWebTask, true);
		assert.equal(plan.wantsPreview, true);

		// Simulate the real calculator failure: model creates dir, styles.css, calculator.js, but forgets index.html
		await executeToolCall('create_dir', { path: 'calculator' }, tmp, undefined, { hasOpenProject: true });
		recordTaskStep(plan, 'create_dir', true, path.join(tmp, 'calculator'));

		await executeToolCall('write_file', {
			path: 'calculator/styles.css',
			content: 'click { button { color: red; }', // malformed CSS
		}, tmp, undefined, { hasOpenProject: true });
		recordTaskStep(plan, 'write_file', true, path.join(tmp, 'calculator', 'styles.css'));

		await executeToolCall('write_file', {
			path: 'calculator/calculator.js',
			content: 'function calc( { return 1; }', // JS syntax error
		}, tmp, undefined, { hasOpenProject: true });
		recordTaskStep(plan, 'write_file', true, path.join(tmp, 'calculator', 'calculator.js'));

		// Verification must fail and catch missing index.html + malformed CSS + JS syntax error
		const failCheck = verifyProjectDeliverables(tmp, plan);
		assert.equal(failCheck.ok, false);
		assert.ok(failCheck.issues.some(i => i.includes('Missing required HTML file')));

		// Recovery step 1: write index.html referencing missing asset + broken CSS/JS
		await executeToolCall('write_file', {
			path: 'calculator/index.html',
			content: '<!DOCTYPE html><html><head><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="missing.css"></head><body><button>1</button><script src="calculator.js"></script></body></html>',
		}, tmp, undefined, { hasOpenProject: true });
		recordTaskStep(plan, 'write_file', true, path.join(tmp, 'calculator', 'index.html'));

		const assetCheck = verifyProjectDeliverables(tmp, plan);
		assert.equal(assetCheck.ok, false);
		assert.ok(assetCheck.issues.some(i => i.includes('missing.css')));
		assert.ok(assetCheck.issues.some(i => i.includes('Malformed CSS')));
		assert.ok(assetCheck.issues.some(i => i.includes('JavaScript syntax error')));

		// Recovery step 2: fix HTML, CSS, and JS
		await executeToolCall('write_file', {
			path: 'calculator/styles.css',
			content: 'button { color: #fff; background: #0f172a; }',
		}, tmp, undefined, { hasOpenProject: true });
		await executeToolCall('write_file', {
			path: 'calculator/calculator.js',
			content: 'function add(a, b) { return a + b; }',
		}, tmp, undefined, { hasOpenProject: true });
		await executeToolCall('write_file', {
			path: 'calculator/index.html',
			content: '<!DOCTYPE html><html><head><link rel="stylesheet" href="styles.css"></head><body><div id="d">0</div><script src="calculator.js"></script></body></html>',
		}, tmp, undefined, { hasOpenProject: true });

		const passCheck = verifyProjectDeliverables(tmp, plan);
		assert.equal(passCheck.ok, true);
		assert.equal(passCheck.entryHtmlPath, path.join(tmp, 'calculator', 'index.html'));
		assert.equal(plan.verified, true);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test('ExecutionTracker blocks duplicate read/MCP calls and fatal policy errors immediately', () => {
	const tracker = new ExecutionTracker();
	// 1. Read-only / MCP tool blocked after 1 identical success
	assert.equal(tracker.checkBeforeRun('mcp__shadcn__get_project_registries', {}), undefined);
	tracker.recordResult('mcp__shadcn__get_project_registries', {}, true, '["@shadcn"]');
	assert.ok(tracker.checkBeforeRun('mcp__shadcn__get_project_registries', {})?.includes('blocked redundant identical call'));

	// 2. Fatal policy error (PSSecurityException) blocks retry after 1 failure
	const cmdArgs = { command: 'npm run build' };
	assert.equal(tracker.checkBeforeRun('run_command', cmdArgs), undefined);
	tracker.recordResult('run_command', cmdArgs, false, 'PSSecurityException: running scripts is disabled on this system');
	assert.ok(tracker.checkBeforeRun('run_command', cmdArgs)?.includes('unrecoverable policy/guard error'));

	// 3. Repeated create_dir blocked after 1 success and hidden from subsequent steps
	const dirArgs = { path: 'my-app' };
	assert.equal(tracker.checkBeforeRun('create_dir', dirArgs), undefined);
	tracker.recordResult('create_dir', dirArgs, true, 'Created folder my-app');
	assert.ok(tracker.checkBeforeRun('create_dir', dirArgs)?.includes('blocked redundant identical call'));
	assert.equal(tracker.shouldHideTool('create_dir'), true);

	const plan = createTaskPlan('Build a financial dashboard in index.html');
	const guidance = buildBlockedToolGuidance('create_dir', plan, 'C:\\Proj', true, 'Build a financial dashboard in index.html');
	assert.ok(guidance.includes('Do NOT call create_dir again'));
	assert.ok(guidance.includes('write_file'));
	assert.ok(guidance.includes('Build a financial dashboard'));
});

test('TaskPlan requirement tracking and sanitizeCompletionClaims prevent false completion claims', () => {
	const plan = createTaskPlan('Build a landing page website with preview');
	assert.equal(plan.requirements.some(r => r.id === 'write_files' && r.status === 'pending'), true);
	assert.equal(plan.requirements.some(r => r.id === 'inspect_browser' && r.status === 'pending'), true);

	recordTaskStep(plan, 'write_file', true, 'index.html');
	assert.equal(plan.requirements.find(r => r.id === 'write_files')?.status, 'completed');
	assert.ok(formatPendingRequirements(plan).includes('Inspect rendered output in Chromium'));

	// Model claims inspect_browser ran when it did not
	const sanitized = sanitizeCompletionClaims(
		'I built the page and it was inspected using inspect_browser.',
		plan,
		new Set(['write_file', 'preview_app']),
	);
	assert.equal(sanitized.includes('inspected using inspect_browser'), false);
	assert.ok(sanitized.includes('inspect_browser was not executed'));

	// After inspect_browser runs, claiming visual inspection without vision model clarifies DOM audit
	recordTaskStep(plan, 'inspect_browser', true, 'index.html');
	const visualSanitized = sanitizeCompletionClaims(
		'I visually inspected the page and fixed the spacing.',
		plan,
		new Set(['write_file', 'preview_app', 'inspect_browser']),
	);
	assert.ok(visualSanitized.includes('without vision-model screenshot analysis'));
});
