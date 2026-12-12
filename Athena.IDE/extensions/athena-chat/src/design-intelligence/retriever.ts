/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HotColdCompressedCache } from '../memoryManager.js';
import { DesignKnowledgeBase } from './knowledgeBase.js';
import {
	ComponentRecord,
	DesignKnowledgeRecord,
	ExampleRecord,
	KnowledgeCategory,
	PatternRecord,
	PrincipleRecord,
	TokenRecord,
} from './types.js';

export type DesignIntent =
	| 'calculator'
	| 'dashboard'
	| 'form'
	| 'landing'
	| 'settings'
	| 'auth'
	| 'table'
	| 'navigation'
	| 'general-ui';

export type TargetFramework = 'html' | 'react' | 'tailwind' | 'shadcn';

export interface DetectedDesignQuery {
	isUiTask: boolean;
	intents: DesignIntent[];
	framework?: TargetFramework;
	keywords: string[];
}

export interface RankedKnowledgeRecord {
	record: DesignKnowledgeRecord;
	score: number;
	matchedReasons: string[];
}

export interface RetrievalOptions {
	framework?: TargetFramework;
	tokenBudget?: number;
	maxRecords?: number;
}

export interface RetrievalResult {
	query: DetectedDesignQuery;
	ranked: RankedKnowledgeRecord[];
	formattedContext: string;
	estimatedTokens: number;
}

const STOP_WORDS = new Set([
	'a', 'an', 'and', 'are', 'as', 'at', 'be', 'build', 'by', 'can', 'create', 'do', 'for',
	'from', 'how', 'i', 'in', 'interface', 'into', 'is', 'it', 'make', 'me', 'my', 'of', 'on',
	'or', 'please', 'show', 'simple', 'that', 'the', 'this', 'to', 'use', 'using', 'with', 'you',
]);

const INTENT_RULES: ReadonlyArray<{ intent: DesignIntent; pattern: RegExp; boostTags: string[] }> = [
	{
		intent: 'calculator',
		pattern: /\b(calc(?:ulat(?:or|e|ion))?|emi|mortgage|interest|loan|tip|tax|bmi|converter|arithmetic|keypad|math)\b/i,
		boostTags: ['calculator', 'keypad', 'typography', 'interactive'],
	},
	{
		intent: 'dashboard',
		pattern: /\b(dashboard|analytics|kpi|metrics?|telemetry|monitor|overview|admin\s+panel|charts?|stats)\b/i,
		boostTags: ['dashboard', 'kpi', 'card', 'grid', 'responsive'],
	},
	{
		intent: 'form',
		pattern: /\b(form|input|checkout|survey|questionnaire|contact\s+us|onboarding|submit|field|validation)\b/i,
		boostTags: ['form', 'input', 'button', 'accessibility'],
	},
	{
		intent: 'settings',
		pattern: /\b(settings|preferences|configuration|config\s*page|account\s*settings)\b/i,
		boostTags: ['settings', 'form', 'input', 'card'],
	},
	{
		intent: 'auth',
		pattern: /\b(auth(?:entication)?|login|sign\s*in|sign\s*up|register|forgot\s*password)\b/i,
		boostTags: ['auth', 'form', 'input', 'button', 'accessibility'],
	},
	{
		intent: 'landing',
		pattern: /\b(landing\s*page|hero|marketing|portfolio|showcase|homepage|promo)\b/i,
		boostTags: ['hierarchy', 'typography', 'responsive', 'whitespace'],
	},
	{
		intent: 'table',
		pattern: /\b(data\s*table|table|spreadsheet|rows|columns|pagination)\b/i,
		boostTags: ['typography', 'responsive', 'spacing'],
	},
	{
		intent: 'navigation',
		pattern: /\b(nav(?:bar|igation)?|sidebar|menu|app\s*shell|header|tabs?|breadcrumbs?)\b/i,
		boostTags: ['shell', 'navigation', 'sidebar', 'responsive'],
	},
];

const GENERAL_UI_RE = /\b(ui|ux|design|website|webpage|web\s*app|page|screen|layout|frontend|html|css|tailwind|react|shadcn|component|card|button|dialog|modal|theme|dark\s*mode|light\s*mode|clock|interface)\b/i;

const CATEGORY_BASE_WEIGHT: Record<KnowledgeCategory, number> = {
	patterns: 1.5,
	principles: 1.2,
	tokens: 1.0,
	components: 1.0,
	examples: 0.4,
};

export function estimateTokens(text: string): number {
	return text ? Math.ceil(text.length / 4) : 0;
}

export function detectTargetFramework(prompt: string): TargetFramework | undefined {
	if (/\bshadcn\b/i.test(prompt)) return 'shadcn';
	if (/\b(react|tsx|jsx|next\.?js)\b/i.test(prompt)) return 'react';
	if (/\btailwind\b/i.test(prompt)) return 'tailwind';
	if (/\b(html|vanilla|css|webpage|website)\b/i.test(prompt)) return 'html';
	return undefined;
}

export function detectDesignIntent(prompt: string, explicitFramework?: TargetFramework): DetectedDesignQuery {
	const intents: DesignIntent[] = [];
	for (const rule of INTENT_RULES) {
		if (rule.pattern.test(prompt)) {
			intents.push(rule.intent);
		}
	}
	const isUiTask = intents.length > 0 || GENERAL_UI_RE.test(prompt);
	if (isUiTask && intents.length === 0) {
		intents.push('general-ui');
	}
	const rawTokens = prompt.toLowerCase().match(/[a-z0-9-]+/g) ?? [];
	const keywords = [...new Set(rawTokens.filter(t => t.length >= 2 && !STOP_WORDS.has(t)))];
	return {
		isUiTask,
		intents,
		framework: explicitFramework ?? detectTargetFramework(prompt),
		keywords,
	};
}

function isFrameworkCompatible(record: DesignKnowledgeRecord, framework?: TargetFramework): boolean {
	if (!framework) return true;
	if (record.category === 'examples') {
		const ex = record as ExampleRecord;
		if (framework === 'html') return ex.frameworks.some(f => f.includes('html'));
		if (framework === 'react' || framework === 'tailwind') return ex.frameworks.some(f => f.includes('react') || f.includes('tailwind'));
		if (framework === 'shadcn') return ex.frameworks.some(f => f.includes('shadcn') || f.includes('react'));
	}
	if (record.applicability.includes('web') || record.applicability.includes(framework)) {
		return true;
	}
	return true;
}

export function scoreRecord(record: DesignKnowledgeRecord, query: DetectedDesignQuery): RankedKnowledgeRecord | undefined {
	if (record.verificationStatus === 'unverified' || record.source.type === 'unverified') {
		return undefined;
	}
	if (!isFrameworkCompatible(record, query.framework)) {
		return undefined;
	}

	let score = CATEGORY_BASE_WEIGHT[record.category] ?? 0;
	const reasons: string[] = [];

	// Intent tag boost
	const intentTags = new Set<string>();
	for (const intent of query.intents) {
		const rule = INTENT_RULES.find(r => r.intent === intent);
		if (rule) {
			for (const t of rule.boostTags) intentTags.add(t);
		}
	}
	let intentHits = 0;
	for (const tag of record.tags) {
		if (intentTags.has(tag.toLowerCase())) {
			intentHits++;
		}
	}
	if (intentHits > 0) {
		score += intentHits * 3.5;
		reasons.push(`intent-tags:${intentHits}`);
	}

	// Keyword overlap with tags, title, and description
	const tagSet = new Set(record.tags.map(t => t.toLowerCase()));
	const titleWords = new Set(record.title.toLowerCase().match(/[a-z0-9-]+/g) ?? []);
	const descWords = new Set(record.description.toLowerCase().match(/[a-z0-9-]+/g) ?? []);

	for (const kw of query.keywords) {
		if (tagSet.has(kw)) {
			score += 3;
			reasons.push(`tag:${kw}`);
		} else if (titleWords.has(kw)) {
			score += 2.5;
			reasons.push(`title:${kw}`);
		} else if (descWords.has(kw)) {
			score += 1;
			reasons.push(`desc:${kw}`);
		}
	}

	// Framework applicability match
	if (query.framework && record.applicability.includes(query.framework)) {
		score += 2;
		reasons.push(`framework:${query.framework}`);
	}

	// General UI fallback ensures core hierarchy/contrast/spacing principles surface on broad UI prompts
	if (query.intents.includes('general-ui') && record.category === 'principles') {
		score += 1.5;
	}

	return {
		record,
		score: Number(score.toFixed(2)),
		matchedReasons: reasons,
	};
}

function normalizeLine(s: string): string {
	return s.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

function isNearDuplicate(candidate: string, existing: string[]): boolean {
	const norm = normalizeLine(candidate);
	if (!norm) return true;
	for (const prev of existing) {
		const prevNorm = normalizeLine(prev);
		if (prevNorm === norm || prevNorm.includes(norm) || norm.includes(prevNorm)) {
			return true;
		}
	}
	return false;
}

function extractRecordLines(rec: DesignKnowledgeRecord, framework?: TargetFramework): string[] {
	const lines: string[] = [];
	if (rec.category === 'patterns') {
		const p = rec as PatternRecord;
		lines.push(`${p.title}: ${p.structure.slice(0, 2).join(' ')}`);
		if (p.guidance[0]) lines.push(p.guidance[0]);
		if (p.antiPatterns[0]) lines.push(`Avoid: ${p.antiPatterns[0]}`);
	} else if (rec.category === 'principles') {
		const pr = rec as PrincipleRecord;
		if (pr.guidance[0]) lines.push(`${pr.title}: ${pr.guidance[0]}`);
		if (pr.guidance[1]) lines.push(pr.guidance[1]);
		if (pr.antiPatterns[0]) lines.push(`Avoid: ${pr.antiPatterns[0]}`);
	} else if (rec.category === 'tokens') {
		const tk = rec as TokenRecord;
		if (tk.guidance[0]) lines.push(`${tk.title}: ${tk.guidance[0]}`);
	} else if (rec.category === 'components') {
		const c = rec as ComponentRecord;
		if (c.accessibility[0]) lines.push(`${c.title} a11y: ${c.accessibility[0]}`);
		if (framework === 'shadcn' && c.mappings.shadcn) {
			lines.push(`${c.title} (${framework}): ${c.mappings.shadcn}`);
		} else if ((framework === 'react' || framework === 'tailwind') && c.mappings.reactTailwind) {
			lines.push(`${c.title} (${framework}): ${c.mappings.reactTailwind}`);
		}
	} else if (rec.category === 'examples') {
		const ex = rec as ExampleRecord;
		lines.push(`Example (${ex.title}): ${ex.demonstrates}`);
	}
	return lines;
}

export function formatDesignContext(
	ranked: ReadonlyArray<RankedKnowledgeRecord>,
	options: { tokenBudget?: number; framework?: TargetFramework } = {},
): string {
	if (ranked.length === 0) {
		return '';
	}
	const tokenBudget = Math.max(40, options.tokenBudget ?? 250);
	const charBudget = tokenBudget * 4;
	const header = 'Design Guidance:';
	const outLines: string[] = [header];
	const seenLines: string[] = [];
	let currentChars = header.length;

	for (const item of ranked) {
		const candidates = extractRecordLines(item.record, options.framework);
		for (const raw of candidates) {
			const bullet = `- ${raw.trim()}`;
			if (isNearDuplicate(raw, seenLines)) {
				continue;
			}
			if (currentChars + 1 + bullet.length > charBudget) {
				return outLines.length > 1 ? outLines.join('\n') : '';
			}
			outLines.push(bullet);
			seenLines.push(raw);
			currentChars += 1 + bullet.length;
		}
	}

	return outLines.length > 1 ? outLines.join('\n') : '';
}

export class DesignRetriever {
	private readonly cache = new HotColdCompressedCache<RetrievalResult>(16, 64);

	constructor(private readonly kb: DesignKnowledgeBase) {}

	public retrieve(prompt: string, options: RetrievalOptions = {}): RetrievalResult {
		const tokenBudget = options.tokenBudget ?? 250;
		const maxRecords = options.maxRecords ?? 5;
		const query = detectDesignIntent(prompt, options.framework);
		if (!query.isUiTask || this.kb.getAll().length === 0) {
			return { query, ranked: [], formattedContext: '', estimatedTokens: 0 };
		}

		const cacheKey = JSON.stringify({
			p: prompt.trim().toLowerCase(),
			f: query.framework ?? 'any',
			b: tokenBudget,
			m: maxRecords,
			n: this.kb.getAll().length,
		});
		const cached = this.cache.get(cacheKey);
		if (cached) {
			return cached;
		}

		const scored: RankedKnowledgeRecord[] = [];
		for (const rec of this.kb.getAll()) {
			const res = scoreRecord(rec, query);
			if (res) {
				scored.push(res);
			}
		}

		scored.sort((a, b) => (b.score - a.score) || a.record.id.localeCompare(b.record.id));
		const ranked = scored.slice(0, maxRecords);
		const formattedContext = formatDesignContext(ranked, {
			tokenBudget,
			framework: query.framework,
		});
		const result: RetrievalResult = {
			query,
			ranked,
			formattedContext,
			estimatedTokens: estimateTokens(formattedContext),
		};
		this.cache.set(cacheKey, result);
		return result;
	}

	public getCacheStats() {
		return this.cache.getStats();
	}
}

