/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import { DesignKnowledgeRecord, KnowledgeCategory, KnowledgeDatasetFile } from './types.js';
import { VALID_CATEGORIES, validateDataset, validateRecord } from './validator.js';

export function resolveDefaultDataDir(): string {
	const localData = path.join(__dirname, 'data');
	if (fs.existsSync(localData)) {
		return localData;
	}
	return path.resolve(__dirname, '../../src/design-intelligence/data');
}

export class DesignKnowledgeBase {
	private readonly records: DesignKnowledgeRecord[];
	private readonly byId = new Map<string, DesignKnowledgeRecord>();

	constructor(records: ReadonlyArray<DesignKnowledgeRecord>) {
		const result = validateDataset(records);
		if (!result.ok) {
			const summary = result.issues.slice(0, 5).map(i => `${i.recordId ?? 'record'}.${i.field ?? ''}: ${i.message}`).join('; ');
			throw new Error(`Invalid design knowledge dataset (${result.issues.length} issue(s)): ${summary}`);
		}
		this.records = [...records];
		for (const rec of this.records) {
			this.byId.set(rec.id, rec);
		}
	}

	public getAll(): ReadonlyArray<DesignKnowledgeRecord> {
		return this.records;
	}

	public getById(id: string): DesignKnowledgeRecord | undefined {
		return this.byId.get(id);
	}

	public getByCategory<C extends KnowledgeCategory>(category: C): ReadonlyArray<Extract<DesignKnowledgeRecord, { category: C }>> {
		return this.records.filter((r): r is Extract<DesignKnowledgeRecord, { category: C }> => r.category === category);
	}

	public getVerifiedOnly(): ReadonlyArray<DesignKnowledgeRecord> {
		return this.records.filter(r => r.verificationStatus === 'verified' || r.verificationStatus === 'reviewed');
	}

	public getCounts(): Record<KnowledgeCategory, number> {
		const counts: Record<KnowledgeCategory, number> = {
			principles: 0,
			patterns: 0,
			tokens: 0,
			components: 0,
			examples: 0,
		};
		for (const rec of this.records) {
			counts[rec.category]++;
		}
		return counts;
	}
}

export function loadKnowledgeBaseFromDir(dataDir = resolveDefaultDataDir()): DesignKnowledgeBase {
	const allRecords: DesignKnowledgeRecord[] = [];
	const seenIds = new Set<string>();

	for (const category of VALID_CATEGORIES) {
		const filePath = path.join(dataDir, `${category}.json`);
		if (!fs.existsSync(filePath)) {
			throw new Error(`Missing design knowledge file: ${filePath}`);
		}
		let parsed: KnowledgeDatasetFile;
		try {
			parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as KnowledgeDatasetFile;
		} catch (err) {
			throw new Error(`Malformed JSON in ${filePath}: ${(err as Error).message}`);
		}
		if (!parsed || parsed.category !== category || !Array.isArray(parsed.records)) {
			throw new Error(`Invalid dataset envelope in ${filePath}.`);
		}
		for (const rec of parsed.records) {
			const issues = validateRecord(rec, seenIds, category);
			if (issues.length > 0) {
				const detail = issues.map(i => `${i.field ?? 'record'}: ${i.message}`).join('; ');
				throw new Error(`Invalid record in ${filePath} (${issues[0].recordId ?? 'unknown'}): ${detail}`);
			}
			allRecords.push(rec);
		}
	}

	return new DesignKnowledgeBase(allRecords);
}
