/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KnowledgeCategory, SourceType, VerificationStatus } from './types.js';

export const VALID_CATEGORIES: ReadonlySet<KnowledgeCategory> = new Set([
	'principles',
	'patterns',
	'tokens',
	'components',
	'examples',
]);

export const VALID_SOURCE_TYPES: ReadonlySet<SourceType> = new Set([
	'official-documentation',
	'recognized-principle',
	'curated-example',
	'athena-suggestion',
	'unverified',
]);

export const VALID_VERIFICATION_STATUSES: ReadonlySet<VerificationStatus> = new Set([
	'verified',
	'reviewed',
	'draft',
	'unverified',
]);

const VALID_TOKEN_KINDS = new Set([
	'palette',
	'semantic-color',
	'typography',
	'spacing',
	'radius',
	'shadow',
	'breakpoint',
	'motion',
]);

export interface ValidationIssue {
	recordId?: string;
	field?: string;
	message: string;
}

export interface ValidationResult {
	ok: boolean;
	issues: ValidationIssue[];
	validCount: number;
}

function isNonEmptyString(val: unknown): val is string {
	return typeof val === 'string' && val.trim().length > 0;
}

function isNonEmptyStringArray(val: unknown): val is string[] {
	return Array.isArray(val) && val.length > 0 && val.every(item => isNonEmptyString(item));
}

function isStringArray(val: unknown): val is string[] {
	return Array.isArray(val) && val.every(item => isNonEmptyString(item));
}

export function validateRecord(raw: unknown, seenIds: Set<string>, expectedCategory?: KnowledgeCategory): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		issues.push({ message: 'Record must be a JSON object.' });
		return issues;
	}

	const r = raw as Record<string, unknown>;
	const id = isNonEmptyString(r.id) ? r.id.trim() : undefined;
	if (!id) {
		issues.push({ field: 'id', message: 'Record is missing a non-empty string "id".' });
	} else if (seenIds.has(id)) {
		issues.push({ recordId: id, field: 'id', message: `Duplicate record id "${id}".` });
	} else {
		seenIds.add(id);
	}

	const cat = r.category as KnowledgeCategory;
	if (!isNonEmptyString(cat) || !VALID_CATEGORIES.has(cat)) {
		issues.push({ recordId: id, field: 'category', message: `Invalid category "${String(r.category)}".` });
	} else if (expectedCategory && cat !== expectedCategory) {
		issues.push({ recordId: id, field: 'category', message: `Expected category "${expectedCategory}" but found "${cat}".` });
	}

	for (const field of ['title', 'description', 'version'] as const) {
		if (!isNonEmptyString(r[field])) {
			issues.push({ recordId: id, field, message: `Missing required string field "${field}".` });
		}
	}

	if (!isNonEmptyStringArray(r.tags)) {
		issues.push({ recordId: id, field: 'tags', message: 'Field "tags" must be a non-empty string array.' });
	}
	if (!isNonEmptyStringArray(r.applicability)) {
		issues.push({ recordId: id, field: 'applicability', message: 'Field "applicability" must be a non-empty string array.' });
	}

	const verStatus = r.verificationStatus as VerificationStatus;
	if (!isNonEmptyString(verStatus) || !VALID_VERIFICATION_STATUSES.has(verStatus)) {
		issues.push({ recordId: id, field: 'verificationStatus', message: `Invalid verificationStatus "${String(r.verificationStatus)}".` });
	}

	const src = r.source as Record<string, unknown> | undefined;
	if (!src || typeof src !== 'object' || Array.isArray(src)) {
		issues.push({ recordId: id, field: 'source', message: 'Missing required "source" metadata object.' });
	} else {
		const srcType = src.type as SourceType;
		if (!isNonEmptyString(srcType) || !VALID_SOURCE_TYPES.has(srcType)) {
			issues.push({ recordId: id, field: 'source.type', message: `Invalid source.type "${String(src.type)}".` });
		}
		if (!isNonEmptyString(src.title)) {
			issues.push({ recordId: id, field: 'source.title', message: 'Missing required "source.title".' });
		}
		if (srcType === 'unverified' && (verStatus === 'verified' || verStatus === 'reviewed')) {
			issues.push({ recordId: id, field: 'verificationStatus', message: 'Unverified source cannot be marked verified or reviewed.' });
		}
	}

	if (cat === 'principles') {
		for (const field of ['meaning', 'whyItMatters', 'whenToApply'] as const) {
			if (!isNonEmptyString(r[field])) {
				issues.push({ recordId: id, field, message: `Principle missing "${field}".` });
			}
		}
		if (!isNonEmptyStringArray(r.guidance)) {
			issues.push({ recordId: id, field: 'guidance', message: 'Principle "guidance" must be a non-empty string array.' });
		}
		if (!isNonEmptyStringArray(r.antiPatterns)) {
			issues.push({ recordId: id, field: 'antiPatterns', message: 'Principle "antiPatterns" must be a non-empty string array.' });
		}
	} else if (cat === 'patterns') {
		if (!isNonEmptyString(r.purpose)) {
			issues.push({ recordId: id, field: 'purpose', message: 'Pattern missing "purpose".' });
		}
		for (const field of ['structure', 'useCases', 'guidance', 'antiPatterns'] as const) {
			if (!isNonEmptyStringArray(r[field])) {
				issues.push({ recordId: id, field, message: `Pattern "${field}" must be a non-empty string array.` });
			}
		}
	} else if (cat === 'tokens') {
		if (!isNonEmptyString(r.tokenType) || !VALID_TOKEN_KINDS.has(r.tokenType)) {
			issues.push({ recordId: id, field: 'tokenType', message: `Invalid tokenType "${String(r.tokenType)}".` });
		}
		const hasThemes = Boolean(r.themes && typeof r.themes === 'object' && !Array.isArray(r.themes));
		const hasValues = Boolean(r.values && typeof r.values === 'object' && !Array.isArray(r.values));
		if (!hasThemes && !hasValues) {
			issues.push({ recordId: id, field: 'values', message: 'Token record must define "themes" or "values".' });
		}
		if (!isNonEmptyStringArray(r.guidance)) {
			issues.push({ recordId: id, field: 'guidance', message: 'Token "guidance" must be a non-empty string array.' });
		}
	} else if (cat === 'components') {
		if (!isNonEmptyString(r.role)) {
			issues.push({ recordId: id, field: 'role', message: 'Component missing "role".' });
		}
		for (const field of ['anatomy', 'states', 'accessibility', 'guidance', 'antiPatterns'] as const) {
			if (!isNonEmptyStringArray(r[field])) {
				issues.push({ recordId: id, field, message: `Component "${field}" must be a non-empty string array.` });
			}
		}
		const mappings = r.mappings as Record<string, unknown> | undefined;
		if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings) ||
			(!isNonEmptyString(mappings.htmlCss) && !isNonEmptyString(mappings.reactTailwind) && !isNonEmptyString(mappings.shadcn))) {
			issues.push({ recordId: id, field: 'mappings', message: 'Component must define at least one framework mapping.' });
		}
	} else if (cat === 'examples') {
		if (!isNonEmptyString(r.demonstrates)) {
			issues.push({ recordId: id, field: 'demonstrates', message: 'Example missing "demonstrates".' });
		}
		if (!isNonEmptyStringArray(r.principlesUsed)) {
			issues.push({ recordId: id, field: 'principlesUsed', message: 'Example "principlesUsed" must be a non-empty string array.' });
		}
		if (!isStringArray(r.patternsUsed)) {
			issues.push({ recordId: id, field: 'patternsUsed', message: 'Example "patternsUsed" must be a string array.' });
		}
		if (!isNonEmptyStringArray(r.frameworks)) {
			issues.push({ recordId: id, field: 'frameworks', message: 'Example "frameworks" must be a non-empty string array.' });
		}
		if (typeof r.reviewed !== 'boolean') {
			issues.push({ recordId: id, field: 'reviewed', message: 'Example "reviewed" must be a boolean.' });
		}
		if (!isNonEmptyString(r.code)) {
			issues.push({ recordId: id, field: 'code', message: 'Example missing "code".' });
		}
		if (!src || !isNonEmptyString(src.license)) {
			issues.push({ recordId: id, field: 'source.license', message: 'Code examples must specify "source.license".' });
		}
		if (r.reviewed === true && (verStatus === 'unverified' || src?.type === 'unverified')) {
			issues.push({ recordId: id, field: 'reviewed', message: 'Reviewed example cannot have unverified status or source.' });
		}
	}

	return issues;
}

export function validateDataset(records: ReadonlyArray<unknown>): ValidationResult {
	const seenIds = new Set<string>();
	const issues: ValidationIssue[] = [];
	let validCount = 0;

	for (const rec of records) {
		const recIssues = validateRecord(rec, seenIds);
		if (recIssues.length === 0) {
			validCount++;
		} else {
			issues.push(...recIssues);
		}
	}

	return {
		ok: issues.length === 0,
		issues,
		validCount,
	};
}

