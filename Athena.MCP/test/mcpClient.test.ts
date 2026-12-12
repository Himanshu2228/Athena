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
	getDefaultMcpConfigPath,
	loadMcpConfig,
	McpManager,
	parseMcpConfigJson,
	resolveMcpCwd,
	saveMcpConfig,
} from '../out/mcpClient.js';

test('getDefaultMcpConfigPath points to Athena.MCP/mcp_config.json', () => {
	const p = getDefaultMcpConfigPath();
	assert.ok(p.endsWith(path.join('Athena.MCP', 'mcp_config.json')));
});

test('parseMcpConfigJson, saveMcpConfig, and loadMcpConfig support Antigravity mcpServers format', () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-mcp-cfg-'));
	try {
		const cfgPath = path.join(tmp, 'mcp_config.json');
		const cfg = parseMcpConfigJson(JSON.stringify({
			mcpServers: {
				demo: { command: 'node', args: ['-v'], env: { FOO: 'bar' }, disabled: false },
			},
		}));
		saveMcpConfig(cfgPath, cfg);
		const loaded = loadMcpConfig(cfgPath);
		assert.equal(loaded.mcpServers.demo.command, 'node');
		assert.deepEqual(loaded.mcpServers.demo.args, ['-v']);
		assert.equal(loaded.mcpServers.demo.env?.FOO, 'bar');
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test('McpManager connects to a real stdio JSON-RPC MCP server, lists tools, and executes tools/call', async () => {
	const serverScript = `
		const rl = require('readline').createInterface({ input: process.stdin });
		rl.on('line', line => {
			if (!line.trim()) return;
			const msg = JSON.parse(line);
			if (msg.method === 'initialize') {
				process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'demo', version: '1.0' } } }) + '\\n');
			} else if (msg.method === 'tools/list') {
				process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'ping_echo', description: 'Echoes text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] } }) + '\\n');
			} else if (msg.method === 'tools/call') {
				const txt = (msg.params && msg.params.arguments && msg.params.arguments.text) || '';
				process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'ECHO:' + txt }] } }) + '\\n');
			}
		});
	`;
	const manager = new McpManager();
	try {
		const statuses = await manager.syncFromConfig({
			mcpServers: {
				demo: { command: process.execPath, args: ['-e', serverScript] },
				off: { command: 'node', args: ['-v'], disabled: true },
			},
		});
		const demoStatus = statuses.find(s => s.name === 'demo');
		const offStatus = statuses.find(s => s.name === 'off');
		assert.equal(demoStatus?.status, 'connected');
		assert.equal(demoStatus?.tools.length, 1);
		assert.equal(offStatus?.status, 'disabled');

		const schema = manager.getOpenAIToolsSchema();
		assert.equal(schema.length, 1);
		assert.equal(schema[0].function.name, 'mcp__demo__ping_echo');

		const out = await manager.callTool('mcp__demo__ping_echo', { text: 'hello-athena' });
		assert.equal(out, 'ECHO:hello-athena');
	} finally {
		manager.dispose();
	}
});

test('resolveMcpCwd, optional cwd config, and McpManager workspace switching', async () => {
	const ws1 = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-mcp-ws1-'));
	const ws2 = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-mcp-ws2-'));
	const sub = path.join(ws1, 'sub');
	fs.mkdirSync(sub);

	const serverScript = `
		const rl = require('readline').createInterface({ input: process.stdin });
		rl.on('line', line => {
			if (!line.trim()) return;
			const msg = JSON.parse(line);
			if (msg.method === 'initialize') {
				process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'cwd', version: '1.0' } } }) + '\\n');
			} else if (msg.method === 'tools/list') {
				process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'pwd', description: 'Returns cwd', inputSchema: { type: 'object', properties: {} } }] } }) + '\\n');
			} else if (msg.method === 'tools/call') {
				process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: process.cwd() }] } }) + '\\n');
			}
		});
	`;
	const manager = new McpManager();
	try {
		assert.equal(resolveMcpCwd(undefined, ws1), path.resolve(ws1));
		assert.equal(resolveMcpCwd(undefined, undefined), os.homedir());
		assert.equal(resolveMcpCwd('${workspaceFolder}/sub', ws1), path.resolve(sub));
		assert.throws(() => resolveMcpCwd('${workspaceFolder}', undefined), /requires an open workspace/);
		assert.throws(() => resolveMcpCwd(path.join(ws1, 'missing-dir'), ws1), /Invalid cwd/);

		const cfg = parseMcpConfigJson(JSON.stringify({
			mcpServers: { cwdtest: { command: process.execPath, args: ['-e', serverScript] } },
		}));
		await manager.syncFromConfig(cfg, ws1);
		assert.equal(fs.realpathSync(await manager.callTool('mcp__cwdtest__pwd', {})), fs.realpathSync(ws1));

		await manager.onWorkspaceChanged(ws2);
		assert.equal(fs.realpathSync(await manager.callTool('mcp__cwdtest__pwd', {})), fs.realpathSync(ws2));
	} finally {
		manager.dispose();
		await new Promise(r => setTimeout(r, 80));
		fs.rmSync(ws1, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
		fs.rmSync(ws2, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});
