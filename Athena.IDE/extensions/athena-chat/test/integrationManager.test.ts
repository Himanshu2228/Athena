/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ATHENA_INTEGRATIONS_CATALOG } from '../out/integrationsCatalog.js';
import { AthenaIntegrationManager, CURATED_REMOTE_SKILLS } from '../out/integrationManager.js';
import { loadAthenaMcpModule } from '../out/mcpLoader.js';
import { discoverAgentSkills, getActiveSkillContext } from '../out/skillsManager.js';

test('AthenaIntegrationManager initializes fresh app-data storage and preserves existing config', () => {
	const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-fresh-app-'));
	try {
		const mgr = new AthenaIntegrationManager(tmpStorage);
		const seeded = mgr.ensureInitialized();
		assert.ok(seeded.mcpServers.shadcn);
		assert.ok(seeded.mcpServers.context7);
		assert.ok(seeded.mcpServers.huggingface);
		assert.ok(fs.existsSync(mgr.mcpConfigPath));

		// Calling ensureInitialized again preserves user customizations
		const mcp = loadAthenaMcpModule();
		seeded.mcpServers.customDemo = { command: 'node', args: ['-v'] };
		mcp.saveMcpConfig(mgr.mcpConfigPath, seeded);
		const reloaded = mgr.ensureInitialized();
		assert.ok(reloaded.mcpServers.customDemo);
	} finally {
		fs.rmSync(tmpStorage, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});

test('AthenaIntegrationManager installs shadcn into isolated app-data dir and connects via McpManager', async () => {
	const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-pkg-install-'));
	const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-pkg-ws-'));
	const mcp = loadAthenaMcpModule();
	const mcpMgr = new mcp.McpManager();
	try {
		const mgr = new AthenaIntegrationManager(tmpStorage);
		const shadcnCat = ATHENA_INTEGRATIONS_CATALOG.find(c => c.id === 'shadcn');
		assert.ok(shadcnCat);

		const { config, record } = await mgr.installLocalMcpPackage(shadcnCat);
		assert.ok(record.installedVersion);
		assert.ok(record.binEntry && fs.existsSync(record.binEntry));
		assert.equal(config.env?.ELECTRON_RUN_AS_NODE, '1');

		const statuses = await mcpMgr.syncFromConfig({ mcpServers: { shadcn: config } }, tmpWs);
		assert.equal(statuses[0].status, 'connected');
		assert.equal(statuses[0].tools.length, 7);

		mgr.recordSuccessfulConnection('shadcn');
		assert.ok(mgr.loadManifest().packages.shadcn.lastConnectedAt);

		mcpMgr.dispose();
		await new Promise(r => setTimeout(r, 80));
		mgr.removeLocalMcpPackage('shadcn');
		assert.equal(fs.existsSync(path.join(mgr.packagesDir, 'shadcn')), false);
	} finally {
		mcpMgr.dispose();
		await new Promise(r => setTimeout(r, 80));
		fs.rmSync(tmpStorage, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
		fs.rmSync(tmpWs, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});

test('AthenaIntegrationManager downloads, validates, loads, and removes curated remote skills', async () => {
	const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-skill-dl-'));
	try {
		const mgr = new AthenaIntegrationManager(tmpStorage);
		const tasteRemote = CURATED_REMOTE_SKILLS.find(s => s.id === 'remote:taste-skill');
		assert.ok(tasteRemote);

		const installedPath = await mgr.installRemoteSkill(tasteRemote);
		assert.ok(fs.existsSync(installedPath));

		const discovered = discoverAgentSkills(undefined, new Set(), mgr.skillsDir);
		assert.ok(discovered.some(s => s.source === 'managed'));

		const ctx = getActiveSkillContext('Build a frontend taste dashboard', undefined, new Set(), mgr.skillsDir);
		assert.ok(ctx.length > 0);

		mgr.removeManagedSkill(tasteRemote.id);
		assert.equal(fs.existsSync(installedPath), false);
	} finally {
		fs.rmSync(tmpStorage, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});
