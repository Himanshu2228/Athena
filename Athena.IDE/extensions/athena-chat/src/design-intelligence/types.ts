/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type KnowledgeCategory = 'principles' | 'patterns' | 'tokens' | 'components' | 'examples';

export type SourceType =
	| 'official-documentation'
	| 'recognized-principle'
	| 'curated-example'
	| 'athena-suggestion'
	| 'unverified';

export type VerificationStatus = 'verified' | 'reviewed' | 'draft' | 'unverified';

export interface KnowledgeSource {
	type: SourceType;
	title: string;
	url?: string;
	author?: string;
	license?: string;
}

export interface BaseKnowledgeRecord {
	id: string;
	category: KnowledgeCategory;
	title: string;
	description: string;
	tags: string[];
	applicability: string[];
	source: KnowledgeSource;
	version: string;
	verificationStatus: VerificationStatus;
}

export interface PrincipleRecord extends BaseKnowledgeRecord {
	category: 'principles';
	meaning: string;
	whyItMatters: string;
	whenToApply: string;
	guidance: string[];
	antiPatterns: string[];
}

export interface PatternRecord extends BaseKnowledgeRecord {
	category: 'patterns';
	purpose: string;
	structure: string[];
	useCases: string[];
	guidance: string[];
	antiPatterns: string[];
}

export type TokenKind =
	| 'palette'
	| 'semantic-color'
	| 'typography'
	| 'spacing'
	| 'radius'
	| 'shadow'
	| 'breakpoint'
	| 'motion';

export interface TokenRecord extends BaseKnowledgeRecord {
	category: 'tokens';
	tokenType: TokenKind;
	themes?: {
		light?: Record<string, string>;
		dark?: Record<string, string>;
	};
	values?: Record<string, string | number>;
	guidance: string[];
	antiPatterns?: string[];
}

export interface ComponentMappings {
	htmlCss?: string;
	reactTailwind?: string;
	shadcn?: string;
}

export interface ComponentRecord extends BaseKnowledgeRecord {
	category: 'components';
	role: string;
	anatomy: string[];
	states: string[];
	accessibility: string[];
	guidance: string[];
	antiPatterns: string[];
	mappings: ComponentMappings;
}

export interface ExampleRecord extends BaseKnowledgeRecord {
	category: 'examples';
	demonstrates: string;
	principlesUsed: string[];
	patternsUsed: string[];
	frameworks: string[];
	reviewed: boolean;
	code: string;
}

export type DesignKnowledgeRecord =
	| PrincipleRecord
	| PatternRecord
	| TokenRecord
	| ComponentRecord
	| ExampleRecord;

export interface KnowledgeDatasetFile {
	schemaVersion: string;
	category: KnowledgeCategory;
	records: DesignKnowledgeRecord[];
}

