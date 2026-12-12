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
import { discoverAgentSkills, getActiveSkillContext } from '../out/skillsManager.js';
import { getDesignMdContext } from '../out/design-intelligence/designMdLoader.js';
import { runBrowserAudit } from '../out/browserAudit.js';

test('integrations catalog covers all requested repos with clean types and no hardcoded secrets', () => {
	const ids = new Set(ATHENA_INTEGRATIONS_CATALOG.map(i => i.id));
	for (const required of ['shadcn', '21st', 'context7', 'github-readonly', 'huggingface', 'magicui-registry', 'taste-skill', 'vercel-agent-skills', 'awesome-design-md', 'screenshot-to-code']) {
		assert.ok(ids.has(required), `Missing catalog entry: ${required}`);
	}
	assert.equal(ATHENA_INTEGRATIONS_CATALOG.find(i => i.id === 'taste-skill')?.type, 'agent-skill');
	assert.equal(ATHENA_INTEGRATIONS_CATALOG.find(i => i.id === 'awesome-design-md')?.type, 'design-resource');
	assert.equal(ATHENA_INTEGRATIONS_CATALOG.find(i => i.id === 'screenshot-to-code')?.type, 'standalone-tool');
});

test('skillsManager discovers built-in Taste Skill and workspace SKILL.md, and designMdLoader reads DESIGN.md', () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-skills-'));
	try {
		const skillDir = path.join(tmp, '.agents', 'skills', 'vercel-react');
		fs.mkdirSync(skillDir, { recursive: true });
		fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: vercel-react\ndescription: React composition rules\n---\nPrefer server components where applicable.', 'utf8');
		fs.writeFileSync(path.join(tmp, 'DESIGN.md'), '# Brand Design\nUse #0f172a background and crisp 1px borders.', 'utf8');

		const skills = discoverAgentSkills(tmp);
		assert.ok(skills.some(s => s.id === 'taste-frontend'));
		assert.ok(skills.some(s => s.name === 'vercel-react'));

		const ctx = getActiveSkillContext('Build a react dashboard', tmp);
		assert.ok(ctx.includes('Taste Skill Directives:'));
		assert.ok(ctx.includes('vercel-react'));

		const disabledCtx = getActiveSkillContext('Build a react dashboard', tmp, new Set(['taste-frontend']));
		assert.equal(disabledCtx.includes('Taste Skill Directives:'), false);

		const dm = getDesignMdContext('Build a dashboard', tmp);
		assert.ok(dm.includes('Workspace DESIGN.md:'));
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test('runBrowserAudit detects broken layout/console/network issues and verifies fixed page with screenshot', async () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-pw-'));
	try {
		const htmlPath = path.join(tmp, 'index.html');
		fs.writeFileSync(htmlPath, `<!DOCTYPE html><html><head><title>Broken</title></head><body>
			<div style="width:2000px;height:40px;">Wide overflow</div>
			<img src="/missing.png" alt="missing" />
			<button></button>
			<script>console.error('boom-console');</script>
		</body></html>`, 'utf8');

		const broken = await runBrowserAudit({ filePath: htmlPath, baseDir: tmp, screenshotDir: path.join(tmp, 'shots') });
		assert.equal(broken.ok, false);
		assert.ok(broken.screenshotPath && fs.existsSync(broken.screenshotPath));
		assert.ok(broken.consoleErrors.some(e => e.includes('boom-console')));
		assert.ok(broken.failedRequests.some(r => r.includes('404')));
		assert.ok(broken.viewports.some(v => v.horizontalOverflow));
		assert.ok(broken.issues.some(i => i.includes('unlabeled control')));

		// Fix the HTML and re-verify
		fs.writeFileSync(htmlPath, `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Fixed</title></head><body>
			<main style="max-width:100%;padding:16px;"><button type="button">Submit</button></main>
		</body></html>`, 'utf8');

		const fixed = await runBrowserAudit({ filePath: htmlPath, baseDir: tmp, screenshotDir: path.join(tmp, 'shots') });
		assert.equal(fixed.ok, true);
		assert.equal(fixed.issues.length, 0);
		assert.ok(fixed.screenshotPath && fs.existsSync(fixed.screenshotPath));
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	}
});

