/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildModelConversation, executeToolCall, getCommandDirCandidate, isMutatingTool, isPathInsideDir, parseTextToolCalls, requiresPermission, resolveDevicePath, rewriteHtmlLocalRefs, stripToolMarkup } from '../out/agentTools.js';
import { appendAthenaLog, getWindowsDesktopDir } from '../out/athenaLogger.js';

test('rewriteHtmlLocalRefs converts relative local assets while preserving external URLs', () => {
	const html = '<html><head><link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="https://cdn.example.com/a.css"></head><body><script src="app.js"></script><img src="data:image/png;base64,AAA"></body></html>';
	const out = rewriteHtmlLocalRefs(html, (rel: string) => `vscode-webview://host/${rel}`, 'vscode-webview://host/');
	assert.ok(out.includes('href="vscode-webview://host/./style.css"'));
	assert.ok(out.includes('href="https://cdn.example.com/a.css"'));
	assert.ok(out.includes('src="vscode-webview://host/app.js"'));
	assert.ok(out.includes('src="data:image/png;base64,AAA"'));
	assert.ok(out.includes('<base href="vscode-webview://host/">'));
});

test('stripToolMarkup hides raw tool tags and JSON from chat display', () => {
	const cleaned = stripToolMarkup('Sure!\n<athena_tool>{"tool":"list_dir","args":{"path":"."}}</athena_tool>');
	assert.equal(cleaned, 'Sure!');
	assert.equal(stripToolMarkup('{"name":"list_dir","arguments":{"path":"."}}'), '');
});

test('appendAthenaLog writes Date, Time, User/Athena lines and resolves Desktop', () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-log-'));
	try {
		const logFile = path.join(tmp, 'Logs', 'athena.log');
		appendAthenaLog('User', 'Create Ansh 1', logFile);
		appendAthenaLog('Athena', 'Done', logFile);
		const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n');
		assert.equal(lines.length, 2);
		assert.match(lines[0], /^\d{4}-\d{2}-\d{2}, \d{2}:\d{2}:\d{2}, User: Create Ansh 1$/);
		assert.match(lines[1], /^\d{4}-\d{2}-\d{2}, \d{2}:\d{2}:\d{2}, Athena: Done$/);
		assert.equal(resolveDevicePath('Desktop', tmp), getWindowsDesktopDir());
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test('parseTextToolCalls parses <athena_tool> tags and fenced JSON', () => {
	const calls = parseTextToolCalls('Let me check.\n<athena_tool>{"tool":"read_file","args":{"path":"a.txt"}}</athena_tool>');
	assert.equal(calls.length, 1);
	assert.equal(calls[0].name, 'read_file');
	assert.equal(calls[0].args.path, 'a.txt');

	const fenced = parseTextToolCalls('```json\n{"tool":"list_dir","args":{"path":"."}}\n```');
	assert.equal(fenced.length, 1);
	assert.equal(fenced[0].name, 'list_dir');

	const bare = parseTextToolCalls('{"name": "list_dir", "arguments": {"path": "."}}');
	assert.equal(bare.length, 1);
	assert.equal(bare[0].name, 'list_dir');
	assert.equal(bare[0].args.path, '.');

	const qwenTag = parseTextToolCalls('<tool_call>{"name":"write_file","arguments":{"path":"x.txt","content":"hi"}}</tool_call>');
	assert.equal(qwenTag.length, 1);
	assert.equal(qwenTag[0].name, 'write_file');

	const rawNewlineTag = parseTextToolCalls('<tool_call>{"name":"write_file","arguments":{"path":"a.html","content":"<div>\nhi\tthere\n</div>"}}</tool_call>');
	assert.equal(rawNewlineTag.length, 1);
	assert.equal(rawNewlineTag[0].args.content, '<div>\nhi\tthere\n</div>');
});

test('read/write/edit/create_dir/list/search/run_command operate on device directory', async () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-agent-'));
	try {
		assert.equal(isMutatingTool('read_file'), false);
		assert.equal(isMutatingTool('create_dir'), true);
		assert.equal(isMutatingTool('write_file'), true);
		assert.equal(isMutatingTool('edit_file'), true);
		assert.equal(isMutatingTool('run_command'), true);

		assert.equal(isPathInsideDir(path.join(tmp, 'src', 'index.html'), tmp), true);
		assert.equal(isPathInsideDir(path.resolve(tmp, '..', 'outside.txt'), tmp), false);
		assert.equal(requiresPermission('write_file', { path: 'index.html' }, tmp, 'ask'), false);
		assert.equal(requiresPermission('write_file', { path: '../outside.txt' }, tmp, 'ask'), true);
		assert.equal(requiresPermission('run_command', { command: 'ls' }, tmp, 'ask'), true);
		assert.equal(requiresPermission('run_command', { command: 'ls' }, tmp, 'auto'), false);

		const dirRes = await executeToolCall('create_dir', { path: 'my-project' }, tmp);
		assert.ok(dirRes.includes('Created folder'));
		const badDirRes = await executeToolCall('create_dir', { path: 'index.html' }, tmp);
		assert.ok(badDirRes.includes('Error:'));
		const emptyWriteRes = await executeToolCall('write_file', { path: '', content: 'x' }, tmp);
		assert.ok(emptyWriteRes.includes('Error: file path is required'));
		assert.equal(getCommandDirCandidate('New-Item -ItemType Directory -Force -Path "my-project-2"', tmp), path.join(tmp, 'my-project-2'));
		assert.equal(getCommandDirCandidate('mkdir app_dir', tmp), path.join(tmp, 'app_dir'));

		const writeRes = await executeToolCall('write_file', { path: 'sub/hello.txt', content: 'alpha\nbeta' }, tmp);
		assert.ok(writeRes.includes('Wrote 10 chars'));

		const editRes = await executeToolCall('edit_file', { path: 'sub/hello.txt', target: 'beta', replacement: 'gamma' }, tmp);
		assert.ok(editRes.includes('Edited'));

		const readRes = await executeToolCall('read_file', { path: 'sub/hello.txt' }, tmp);
		assert.ok(readRes.includes('2: gamma'));

		const listRes = await executeToolCall('list_dir', { path: '.' }, tmp);
		assert.ok(listRes.includes('[DIR] sub'));

		const searchRes = await executeToolCall('search_files', { query: 'gamma', path: '.' }, tmp);
		assert.ok(searchRes.includes('hello.txt:2: gamma'));

		const cmdRes = await executeToolCall('run_command', { command: 'Write-Output "ATHENA_OK"' }, tmp);
		assert.ok(cmdRes.includes('Exit code: 0'));
		assert.ok(cmdRes.includes('ATHENA_OK'));

		// delete_path handles folders with spaces and contentsOnly safely
		assert.equal(isMutatingTool('delete_path'), true);
		assert.equal(requiresPermission('delete_path', { path: 'Ollama test 1' }, tmp, 'ask'), true);
		await executeToolCall('write_file', { path: 'Ollama test 1/Index.html', content: '<h1>hi</h1>' }, tmp);
		await executeToolCall('write_file', { path: 'Ollama test 1/app.js', content: 'console.log(1);' }, tmp);
		const delContentsRes = await executeToolCall('delete_path', { path: 'Ollama test 1', contentsOnly: true }, tmp);
		assert.ok(delContentsRes.includes('Deleted 2 item(s)'));
		assert.equal(fs.existsSync(path.join(tmp, 'Ollama test 1')), true);
		assert.deepEqual(fs.readdirSync(path.join(tmp, 'Ollama test 1')), []);

		const delProtectedRes = await executeToolCall('delete_path', { path: getWindowsDesktopDir() }, tmp);
		assert.ok(delProtectedRes.includes('refusing to delete protected directory'));
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test('buildModelConversation focuses on latest command and current project without preview bias', () => {
	const longOld = 'x'.repeat(1000);
	const msgs = [
		{ role: 'user', content: 'old task 1' },
		{ role: 'assistant', content: longOld },
		{ role: 'user', content: 'old task 2' },
		{ role: 'assistant', content: 'done 2' },
		{ role: 'user', content: 'old task 3' },
		{ role: 'assistant', content: 'done 3' },
		{ role: 'user', content: 'old task 4' },
		{ role: 'assistant', content: 'done 4' },
		{ role: 'user', content: 'delete files inside folder' },
	];
	const conv = buildModelConversation('C:\\ProjA', 'C:\\Desktop', true, msgs);
	assert.equal(conv[0].role, 'system');
	assert.ok(conv[0].content.includes('Current Project: C:\\ProjA'));
	assert.ok(!conv[0].content.includes('call preview_app'));
	assert.equal(conv[1].role, 'user');
	assert.equal(conv[conv.length - 1].content, 'delete files inside folder');
	assert.equal(conv.some((m: { content: string }) => m.content === 'old task 1'), false);
});
