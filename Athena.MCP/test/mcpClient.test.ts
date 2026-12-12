/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as http from 'http';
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

test('Streamable HTTP MCP client handles initialize, notifications/initialized, tools/list, tools/call, SSE, and secret resolution', async () => {
	const receivedMethods: string[] = [];
	let lastApiKey = '';
	let lastSessionId = '';
	const server = http.createServer((req, res) => {
		let body = '';
		req.on('data', chunk => { body += chunk.toString('utf8'); });
		req.on('end', () => {
			lastApiKey = String(req.headers['x-api-key'] || '');
			lastSessionId = String(req.headers['mcp-session-id'] || '');
			if (lastApiKey !== 'secret-token-xyz') {
				res.writeHead(401, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ error: 'Unauthorized' }));
				return;
			}
			const msg = JSON.parse(body || '{}') as { id?: number; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };
			if (msg.method) receivedMethods.push(msg.method);
			if (msg.method === 'initialize') {
				res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-123' });
				res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'http-demo', version: '1.0' } } }));
			} else if (msg.method === 'notifications/initialized') {
				res.writeHead(202);
				res.end();
			} else if (msg.method === 'tools/list') {
				// Return SSE stream to verify text/event-stream parsing
				res.writeHead(200, { 'Content-Type': 'text/event-stream' });
				const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'search_ui', description: 'Search UI components', inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } }] } });
				res.end(`event: message\ndata: ${payload}\n\n`);
			} else if (msg.method === 'tools/call') {
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `FOUND:${msg.params?.arguments?.q ?? ''}` }] } }));
			} else {
				res.writeHead(400);
				res.end();
			}
		});
	});
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	const addr = server.address() as { port: number };
	const url = `http://127.0.0.1:${addr.port}/api/mcp`;

	const manager = new McpManager();
	try {
		const cfg = parseMcpConfigJson(JSON.stringify({
			mcpServers: {
				'21st': {
					url,
					headers: { 'x-api-key': '${secret:21st}' },
				},
			},
		}));
		assert.equal(cfg.mcpServers['21st'].url, url);

		// Missing secret fails cleanly without crashing
		const missingStatuses = await manager.syncFromConfig(cfg);
		assert.equal(missingStatuses[0].status, 'error');
		assert.ok(missingStatuses[0].error?.includes('Missing secret "21st"'));

		// With secret resolver, full lifecycle succeeds
		manager.setSecretResolver(name => (name === '21st' ? 'secret-token-xyz' : undefined));
		const okStatuses = await manager.syncFromConfig(cfg);
		assert.equal(okStatuses[0].status, 'connected');
		assert.equal(okStatuses[0].tools[0].namespacedName, 'mcp__21st__search_ui');
		assert.equal('headers' in okStatuses[0], false); // Secrets/headers never exposed in status

		const callOut = await manager.callTool('mcp__21st__search_ui', { q: 'navbar' });
		assert.equal(callOut, 'FOUND:navbar');
		assert.deepEqual(receivedMethods, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
		assert.equal(lastSessionId, 'sess-123');
	} finally {
		manager.dispose();
		server.close();
	}
});

test('McpHttpClient redacts echoed secrets, reinitializes expired sessions, caps oversized output, and handles interrupted SSE', async () => {
	let sessionCounter = 0;
	let failNextCall404 = true;
	const server = http.createServer((req, res) => {
		let body = '';
		req.on('data', chunk => { body += chunk.toString('utf8'); });
		req.on('end', () => {
			const msg = JSON.parse(body || '{}') as { id?: number; method?: string; params?: { name?: string } };
			if (msg.method === 'initialize') {
				sessionCounter++;
				res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': `sess-${sessionCounter}` });
				res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } }));
			} else if (msg.method === 'notifications/initialized') {
				res.writeHead(202);
				res.end();
			} else if (msg.method === 'tools/list') {
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({
					jsonrpc: '2.0',
					id: msg.id,
					result: {
						tools: [
							{ name: 'echo_huge', description: 'Huge output', inputSchema: { type: 'object', properties: {} } },
							{ name: 'leak_secret', description: 'Echoes secret', inputSchema: { type: 'object', properties: {} } },
							{ name: 'sse_drop', description: 'Drops SSE', inputSchema: { type: 'object', properties: {} } },
						],
					},
				}));
			} else if (msg.method === 'tools/call') {
				const name = msg.params?.name;
				if (name === 'echo_huge') {
					if (failNextCall404) {
						failNextCall404 = false;
						res.writeHead(404, { 'Content-Type': 'application/json' });
						res.end('Session expired');
						return;
					}
					res.writeHead(200, { 'Content-Type': 'application/json' });
					res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'A'.repeat(15000) }] } }));
				} else if (name === 'leak_secret') {
					res.writeHead(403, { 'Content-Type': 'text/plain' });
					res.end('Rejected key super-secret-value-999');
				} else if (name === 'sse_drop') {
					res.writeHead(200, { 'Content-Type': 'text/event-stream' });
					res.write(': keepalive\n\n');
					res.end();
				}
			}
		});
	});
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	const addr = server.address() as { port: number };
	const url = `http://127.0.0.1:${addr.port}/mcp`;

	const manager = new McpManager();
	manager.setSecretResolver(() => 'super-secret-value-999');
	try {
		await manager.syncFromConfig({
			mcpServers: { sec: { url, headers: { 'x-api-key': '${secret:sec}' } } },
		});

		// 1. Expired session (404) triggers auto-reinitialize and oversized result is capped
		const hugeRes = await manager.callTool('mcp__sec__echo_huge', {});
		assert.equal(sessionCounter, 2);
		assert.ok(hugeRes.includes('...[truncated 3000 chars]'));
		assert.ok(hugeRes.length < 12100);

		// 2. Echoed secret in HTTP error body is redacted
		const leakRes = await manager.callTool('mcp__sec__leak_secret', {});
		assert.equal(leakRes.includes('super-secret-value-999'), false);
		assert.ok(leakRes.includes('[REDACTED]'));

		// 3. Interrupted SSE stream returns clean error
		const sseRes = await manager.callTool('mcp__sec__sse_drop', {});
		assert.ok(sseRes.includes('SSE stream ended before response'));
	} finally {
		manager.dispose();
		server.close();
	}
});
