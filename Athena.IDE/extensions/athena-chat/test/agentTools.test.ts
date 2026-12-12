/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'node:vm';
import { buildFallbackSceneSvg, buildModelConversation, compactChatReply, executeToolCall, getAgentSystemPrompt, getCommandDirCandidate, getToolsForModel, getUiDesignContext, isDeletionOnlyPrompt, isMutatingTool, isPathInsideDir, isSmallLocalModel, normalizeWindowsCommand, parseTextToolCalls, requiresPermission, requiresToolExecution, resolveDevicePath, rewriteHtmlLocalRefs, scopeToolArgsToProject, stripToolMarkup, userExplicitlyRequestedExternalPath } from '../out/agentTools.js';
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

test('stripToolMarkup hides raw tool tags, think tags, and JSON from chat display', () => {
	const cleaned = stripToolMarkup('<think>planning...</think>\nSure!\n<athena_tool>{"tool":"list_dir","args":{"path":"."}}</athena_tool>');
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

	const stringifiedArgsTag = parseTextToolCalls('<athena_tool>{"tool":"create_dir","args":"{\\"path\\":\\"clock\\"}"}</athena_tool>');
	assert.equal(stringifiedArgsTag.length, 1);
	assert.equal(stringifiedArgsTag[0].name, 'create_dir');
	assert.equal(stringifiedArgsTag[0].args.path, 'clock');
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

		const binErr = await executeToolCall('write_file', { path: 'cat.jpg', content: '[binary data]' }, tmp);
		assert.ok(binErr.includes('generate_image'));
		assert.equal(fs.existsSync(path.join(tmp, 'cat.jpg')), false);
		assert.ok(buildFallbackSceneSvg('Cute Cat', 512, 512).includes('<svg'));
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
	assert.ok(conv[0].content.includes('Open Project Folder'));
	assert.ok(!conv[0].content.includes('Desktop:'));
	assert.ok(!conv[0].content.includes('call preview_app'));
	assert.equal(conv[1].role, 'user');
	assert.equal(conv[conv.length - 1].content, 'delete files inside folder');
	assert.equal(conv.some((m: { content: string }) => m.content === 'old task 1'), false);

	// Hallucinated Admin/Desktop paths stay inside open workspace unless user explicitly asked for external path
	assert.equal(userExplicitlyRequestedExternalPath('Create a simple website'), false);
	assert.equal(userExplicitlyRequestedExternalPath('Create folder on Desktop'), true);
	const remappedAdmin = scopeToolArgsToProject('create_dir', { path: 'C:\\Users\\Admin\\OneDrive\\Desktop\\Website' }, 'C:\\Users\\nidhi\\test', true, false);
	assert.equal(remappedAdmin.path, 'Website');
	const remappedTilde = scopeToolArgsToProject('write_file', { path: '~/Desktop/PortfolioDemo/index.html', content: 'x' }, 'C:\\Users\\nidhi\\chandan-testing', true, false);
	assert.equal(remappedTilde.path, path.join('PortfolioDemo', 'index.html'));

	// compactChatReply strips dumped code blocks when files were written on disk
	const dumped = 'Created the website.\n\nHere is what index.html looks like:\n```html\n<!DOCTYPE html>\n<html>\n<body>\n<h1>Hi</h1>\n</body>\n</html>\n```';
	const compacted = compactChatReply(dumped, true);
	assert.equal(compacted.includes('<!DOCTYPE html>'), false);
	assert.ok(compacted.includes('Created the website.'));

	// Multi-turn history strips prior fake "Files created/edited:" templates so subsequent turns keep calling tools
	const multiTurn = buildModelConversation('C:\\ProjA', 'C:\\Desktop', true, [
		{ role: 'user', content: 'create hello-world folder' },
		{ role: 'assistant', content: 'Files created/edited:\n- Folder: hello-world\n```html\n<h1>Hi</h1>\n```' },
		{ role: 'user', content: 'write a C++ program and run it' },
	]);
	assert.equal(multiTurn[2].content.includes('<h1>Hi</h1>'), false);
	assert.equal(requiresToolExecution('write a program in C++ to print numbers 1 to 50 and run it'), true);
	assert.equal(requiresToolExecution('Try again... and I know you will make it'), true);
	assert.equal(requiresToolExecution('what is a closure in javascript?'), false);

	const imgConv = buildModelConversation('C:\\ProjA', 'C:\\Desktop', true, [
		{ role: 'user', content: '', images: ['data:image/png;base64,AAA'] },
	]);
	assert.equal(imgConv.length, 2);
	assert.equal(imgConv[1].content, 'Please analyze this image.');
	assert.deepEqual(imgConv[1].images, ['data:image/png;base64,AAA']);
});

test('athena-chat webview script compiles cleanly after template literal evaluation', () => {
	const rel = path.join('out', 'extension.js');
	const outPath = fs.existsSync(rel) ? rel : path.join('Athena.IDE', 'extensions', 'athena-chat', 'out', 'extension.js');
	const outJs = fs.readFileSync(outPath, 'utf8');
	const fnIdx = outJs.indexOf('getHtml(webview)');
	const scriptStart = outJs.indexOf('<script nonce=', fnIdx);
	const scriptEnd = outJs.indexOf('</script>', scriptStart);
	assert.ok(scriptStart > 0 && scriptEnd > scriptStart);
	const body = outJs.slice(outJs.indexOf('>', scriptStart) + 1, scriptEnd);
	const evaluated = vm.runInNewContext('`' + body.replace(/`/g, '\\`') + '`') as string;
	assert.doesNotThrow(() => new vm.Script(evaluated));
	assert.ok(evaluated.includes('autoResizePrompt'));
	assert.ok(evaluated.includes('extractImageSrcFromTransfer'));
});

test('small local 3B models get trimmed tool schemas and compact system prompt', () => {
	assert.equal(isSmallLocalModel('qwen2.5-coder:3b'), true);
	assert.equal(isSmallLocalModel('qwen2.5-coder:14b'), false);

	const htmlTools = getToolsForModel('qwen2.5-coder:3b', 'Create a simple functional calculator using Html');
	assert.equal(htmlTools.some(t => t.function.name === 'write_file'), true);
	assert.equal(htmlTools.some(t => t.function.name === 'preview_app'), true);
	assert.equal(htmlTools.some(t => t.function.name === 'generate_image'), false);
	assert.equal(htmlTools.some(t => t.function.name === 'generate_video'), false);

	const fullPrompt = getAgentSystemPrompt('C:\\ProjA', 'C:\\Desktop', true, false, false);
	const compactPrompt = getAgentSystemPrompt('C:\\ProjA', 'C:\\Desktop', true, false, true);
	assert.ok(compactPrompt.length < fullPrompt.length * 0.5);

	assert.ok(getUiDesignContext('Create a simple functional calculator using Html').includes('Design Guidance:'));
	assert.equal(getUiDesignContext('Write a C++ binary search'), '');
});

test('mcp__ tools preserve args, respect Ask/Full permissions, and parse text tool calls', () => {
	const args = { path: 'C:\\external\\registry.json', registries: ['@shadcn'] };
	assert.deepEqual(scopeToolArgsToProject('mcp__shadcn__get_project_registries', args, 'C:\\ProjA', true, false), args);

	assert.equal(requiresPermission('mcp__shadcn__get_project_registries', {}, 'C:\\ProjA', 'ask'), true);
	assert.equal(requiresPermission('mcp__shadcn__get_project_registries', {}, 'C:\\ProjA', 'auto'), false);

	const parsed = parseTextToolCalls('<tool_call>{"name":"mcp__shadcn__get_project_registries","arguments":{}}</tool_call>');
	assert.equal(parsed.length, 1);
	assert.equal(parsed[0].name, 'mcp__shadcn__get_project_registries');
});

test('deletion priority, deleted path recreation guard, file preservation, and Windows npm.cmd rewrite', async () => {
	assert.equal(isDeletionOnlyPrompt("It's fine delete everything"), true);
	assert.equal(isDeletionOnlyPrompt('Delete old.txt and create new.txt'), false);

	const delTools = getToolsForModel('qwen2.5-coder:3b', "It's fine delete everything", 'ready').map(t => t.function.name);
	assert.deepEqual(delTools.sort(), ['delete_path', 'list_dir', 'read_file']);

	assert.equal(normalizeWindowsCommand('npm install && npx tsc -p .'), 'npm.cmd install && npx.cmd tsc -p .');

	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-guard-'));
	const readFiles = new Set<string>();
	const deletedPaths = new Set<string>();
	try {
		const targetFile = path.join(tmp, 'index.html');
		fs.writeFileSync(targetFile, '<!DOCTYPE html><html><head><title>App</title></head><body><main><h1>Working App</h1><p>Complete content here.</p></main></body></html>', 'utf8');

		// 1. Refuse overwriting unread file with shorter content
		const unreadShort = await executeToolCall('write_file', { path: 'index.html', content: '<h1>Stub</h1>' }, tmp, undefined, { hasOpenProject: true, readFiles, deletedPaths });
		assert.ok(unreadShort.includes('Call read_file("index.html") first'));

		// 2. Refuse placeholder overwrite even after reading
		await executeToolCall('read_file', { path: 'index.html' }, tmp, undefined, { hasOpenProject: true, readFiles, deletedPaths });
		const placeholderWrite = await executeToolCall('write_file', { path: 'index.html', content: '<!-- Add your HTML content here -->' }, tmp, undefined, { hasOpenProject: true, readFiles, deletedPaths });
		assert.ok(placeholderWrite.includes('refused to overwrite'));

		// 3. Delete folder and block recreating it
		fs.mkdirSync(path.join(tmp, 'Last day'), { recursive: true });
		const delRes = await executeToolCall('delete_path', { path: 'Last day' }, tmp, undefined, { hasOpenProject: true, readFiles, deletedPaths });
		assert.ok(delRes.includes('Deleted'));
		const recreateRes = await executeToolCall('write_file', { path: 'Last day/index.html', content: '<h1>Hi</h1>' }, tmp, undefined, { hasOpenProject: true, readFiles, deletedPaths });
		assert.ok(recreateRes.includes('was deleted in this task'));

		// 4. Calling create_dir on active workspace root guides directly to write_file
		const rootDirRes = await executeToolCall('create_dir', { path: tmp }, tmp, undefined, { hasOpenProject: true });
		assert.ok(rootDirRes.includes('already exists'));
		assert.ok(rootDirRes.includes('write_file'));

		// 5. Unrelated external path is remapped inside active workspace when not explicitly requested
		const remapped = scopeToolArgsToProject('write_file', { path: 'C:\\Users\\nidhi\\OneDrive\\Desktop\\Last day\\index.html', content: 'x' }, tmp, true, false);
		assert.equal(String(remapped.path).includes('Last day'), true);
		assert.equal(path.isAbsolute(String(remapped.path)), false);

		// 6. parseTextToolCalls validates against registered tool schemas when provided
		const allowed = [
			{ function: { name: 'mcp__shadcn__search_items_in_registries', parameters: { required: ['registries', 'query'] } } },
			{ function: { name: 'write_file', parameters: { required: ['path', 'content'] } } },
		];
		assert.equal(parseTextToolCalls('<tool_call>{"name":"mcp__shadcn__fake_tool","arguments":{}}</tool_call>', allowed).length, 0);
		assert.equal(parseTextToolCalls('<tool_call>{"name":"mcp__shadcn__search_items_in_registries","arguments":{"query":"card"}}</tool_call>', allowed).length, 0);
		assert.equal(parseTextToolCalls('<tool_call>{"name":"mcp__shadcn__search_items_in_registries","arguments":{"registries":["@shadcn"],"query":"card"}}</tool_call>', allowed).length, 1);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});
