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
	DesignKnowledgeBase,
	loadKnowledgeBaseFromDir,
	validateDataset,
	validateRecord,
} from '../out/design-intelligence/index.js';

test('loadKnowledgeBaseFromDir loads and validates all 5 seed categories', () => {
	const kb = loadKnowledgeBaseFromDir();
	const counts = kb.getCounts();

	assert.equal(counts.principles, 6);
	assert.equal(counts.patterns, 4);
	assert.equal(counts.tokens, 4);
	assert.equal(counts.components, 4);
	assert.equal(counts.examples, 2);
	assert.equal(kb.getAll().length, 20);
	assert.equal(kb.getVerifiedOnly().length, 20);

	const btn = kb.getById('component.button');
	assert.equal(btn?.category, 'components');
	if (btn?.category === 'components') {
		assert.ok(btn.mappings.htmlCss && btn.mappings.reactTailwind && btn.mappings.shadcn);
	}

	// Cross-check that examples reference existing principle and pattern IDs
	for (const ex of kb.getByCategory('examples')) {
		assert.ok(ex.source.license && ex.source.license.length > 0);
		assert.equal(ex.reviewed, true);
		for (const pId of ex.principlesUsed) {
			assert.ok(kb.getById(pId), `Missing referenced principle: ${pId}`);
		}
		for (const patId of ex.patternsUsed) {
			assert.ok(kb.getById(patId), `Missing referenced pattern: ${patId}`);
		}
	}
});

test('validator rejects duplicate IDs, invalid categories, missing fields, and provenance violations', () => {
	const base = {
		id: 'principle.demo',
		category: 'principles',
		title: 'Demo',
		description: 'Desc',
		tags: ['layout'],
		applicability: ['web'],
		source: { type: 'recognized-principle', title: 'Test' },
		version: '1.0.0',
		verificationStatus: 'verified',
		meaning: 'M',
		whyItMatters: 'W',
		whenToApply: 'A',
		guidance: ['G'],
		antiPatterns: ['AP'],
	};

	// Duplicate IDs
	const dup = validateDataset([base, base]);
	assert.equal(dup.ok, false);
	assert.ok(dup.issues.some(i => i.message.includes('Duplicate record id')));

	// Invalid category
	const badCat = validateRecord({ ...base, id: 'bad.cat', category: 'unknown' }, new Set());
	assert.ok(badCat.some(i => i.field === 'category'));

	// Missing required principle field
	const missingMeaning = validateRecord({ ...base, id: 'bad.mean', meaning: '' }, new Set());
	assert.ok(missingMeaning.some(i => i.field === 'meaning'));

	// Unverified source marked as verified
	const badProv = validateRecord({
		...base,
		id: 'bad.prov',
		source: { type: 'unverified', title: 'Random blog' },
		verificationStatus: 'verified',
	}, new Set());
	assert.ok(badProv.some(i => i.field === 'verificationStatus'));

	// Example missing license
	const badEx = validateRecord({
		id: 'ex.nolicense',
		category: 'examples',
		title: 'No License',
		description: 'Desc',
		tags: ['html'],
		applicability: ['web'],
		source: { type: 'curated-example', title: 'Src' },
		version: '1.0.0',
		verificationStatus: 'reviewed',
		demonstrates: 'Demo',
		principlesUsed: ['principle.visual-hierarchy'],
		patternsUsed: [],
		frameworks: ['html-css'],
		reviewed: true,
		code: '<div>ok</div>',
	}, new Set());
	assert.ok(badEx.some(i => i.field === 'source.license'));

	// Constructor throws on invalid dataset
	assert.throws(() => new DesignKnowledgeBase([base, base] as never), /Invalid design knowledge dataset/);
});

test('loadKnowledgeBaseFromDir rejects missing files and malformed JSON', () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-di-bad-'));
	try {
		assert.throws(() => loadKnowledgeBaseFromDir(tmp), /Missing design knowledge file/);
		fs.writeFileSync(path.join(tmp, 'principles.json'), '{not-valid-json', 'utf8');
		assert.throws(() => loadKnowledgeBaseFromDir(tmp), /Malformed JSON/);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

