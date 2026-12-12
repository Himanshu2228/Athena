/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import {
	DesignKnowledgeBase,
	DesignRetriever,
	formatDesignContext,
	loadKnowledgeBaseFromDir,
} from '../out/design-intelligence/index.js';
import { getUiDesignContext } from '../out/agentTools.js';

test('DesignRetriever retrieves calculator, EMI, dashboard, and form intents accurately', () => {
	const kb = loadKnowledgeBaseFromDir();
	const retriever = new DesignRetriever(kb);

	// 1. Calculator intent
	const calc = retriever.retrieve('Create a simple functional calculator using Html');
	assert.equal(calc.query.intents.includes('calculator'), true);
	assert.equal(calc.ranked[0].record.id, 'pattern.calculator');
	assert.ok(calc.estimatedTokens <= 250);
	assert.ok(calc.formattedContext.includes('Interactive Calculator'));

	// 2. EMI calculator wording (without the word "calculator")
	const emi = retriever.retrieve('Build me an interface to calculate loan EMIs');
	assert.equal(emi.query.intents.includes('calculator'), true);
	assert.equal(emi.ranked[0].record.id, 'pattern.calculator');
	assert.ok(emi.formattedContext.includes('Design Guidance:'));

	// 3. Dashboard retrieval
	const dash = retriever.retrieve('Build an analytics dashboard with KPI cards in React');
	assert.equal(dash.query.intents.includes('dashboard'), true);
	assert.equal(dash.query.framework, 'react');
	assert.equal(dash.ranked[0].record.id, 'pattern.dashboard');
	assert.ok(dash.estimatedTokens <= 250);

	// 4. Form retrieval
	const form = retriever.retrieve('Create a user settings form with validation');
	assert.equal(form.query.intents.includes('form'), true);
	assert.equal(form.ranked[0].record.id, 'pattern.form');
	assert.ok(form.estimatedTokens <= 250);

	// 5. Relevance ranking is strictly non-increasing
	for (let i = 1; i < dash.ranked.length; i++) {
		assert.ok(dash.ranked[i - 1].score >= dash.ranked[i].score);
	}
});

test('DesignRetriever respects framework filtering, budget, deduplication, and empty/non-UI inputs', () => {
	const kb = loadKnowledgeBaseFromDir();
	const retriever = new DesignRetriever(kb);

	// Framework filtering: shadcn component mapping surfaces when shadcn is requested
	const shadcnForm = retriever.retrieve('Build a form with shadcn', { maxRecords: 8 });
	assert.equal(shadcnForm.query.framework, 'shadcn');
	assert.ok(shadcnForm.ranked.some(r => r.record.id === 'component.input' || r.record.id === 'component.button'));

	// Non-UI prompt returns empty
	const nonUi = retriever.retrieve('Write a C++ binary search algorithm');
	assert.equal(nonUi.query.isUiTask, false);
	assert.equal(nonUi.formattedContext, '');
	assert.equal(nonUi.ranked.length, 0);

	// Empty KB returns empty cleanly
	const emptyRetriever = new DesignRetriever(new DesignKnowledgeBase([]));
	const emptyRes = emptyRetriever.retrieve('Create a dashboard');
	assert.equal(emptyRes.formattedContext, '');
	assert.equal(emptyRes.ranked.length, 0);

	// Strict token budget enforcement
	const tight = retriever.retrieve('Build a responsive dashboard with forms', { tokenBudget: 60 });
	assert.ok(tight.estimatedTokens <= 60, `Expected <= 60 tokens, got ${tight.estimatedTokens}`);

	// Duplicate guidance suppression
	const dupTest = formatDesignContext([
		{
			record: {
				id: 'p1', category: 'principles', title: 'P1', description: 'D', tags: ['ui'], applicability: ['web'],
				source: { type: 'recognized-principle', title: 'T' }, version: '1.0.0', verificationStatus: 'verified',
				meaning: 'M', whyItMatters: 'W', whenToApply: 'A',
				guidance: ['Use 8pt spacing consistently.'], antiPatterns: ['Random margins.'],
			},
			score: 10,
			matchedReasons: [],
		},
		{
			record: {
				id: 'p2', category: 'principles', title: 'P1', description: 'D', tags: ['ui'], applicability: ['web'],
				source: { type: 'recognized-principle', title: 'T' }, version: '1.0.0', verificationStatus: 'verified',
				meaning: 'M', whyItMatters: 'W', whenToApply: 'A',
				guidance: ['Use 8pt spacing consistently.'], antiPatterns: ['Random margins.'],
			},
			score: 9,
			matchedReasons: [],
		},
	]);
	assert.equal(dupTest.split('Use 8pt spacing consistently.').length - 1, 1);
});

test('DesignRetriever caches by prompt, framework, and budget, and getUiDesignContext fails gracefully', () => {
	const kb = loadKnowledgeBaseFromDir();
	const retriever = new DesignRetriever(kb);

	const r1 = retriever.retrieve('Create a dashboard', { framework: 'html', tokenBudget: 200 });
	const r2 = retriever.retrieve('Create a dashboard', { framework: 'html', tokenBudget: 200 });
	const r3 = retriever.retrieve('Create a dashboard', { framework: 'react', tokenBudget: 200 });
	const r4 = retriever.retrieve('Create a dashboard', { framework: 'html', tokenBudget: 100 });

	assert.deepEqual(r1, r2);
	assert.notEqual(r1.query.framework, r3.query.framework);
	assert.ok(r4.estimatedTokens <= 100);
	assert.equal(retriever.getCacheStats().hotEntries >= 3, true);

	// getUiDesignContext integration
	assert.ok(getUiDesignContext('Build me an interface to calculate loan EMIs').includes('Interactive Calculator'));
	assert.equal(getUiDesignContext('Explain TCP handshake'), '');
});

