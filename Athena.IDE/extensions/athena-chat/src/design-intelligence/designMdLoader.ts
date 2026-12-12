/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

export interface DesignMdReference {
	id: string;
	title: string;
	source: 'workspace' | 'curated';
	summary: string;
	tags: string[];
}

const CURATED_DESIGN_MD_REFS: ReadonlyArray<DesignMdReference> = [
	{
		id: 'designmd.linear',
		title: 'Linear-Style Dark Precision',
		source: 'curated',
		tags: ['dark', 'saas', 'dashboard', 'minimal', 'linear'],
		summary: 'DESIGN.md (Linear-inspired): Near-black canvas (#0b0d10), hairline 1px borders (rgba(255,255,255,0.08)), crisp Inter/Geist sans, tabular metrics, restrained indigo/violet focus accents.',
	},
	{
		id: 'designmd.vercel',
		title: 'Vercel-Style High-Contrast Monochrome',
		source: 'curated',
		tags: ['monochrome', 'developer', 'landing', 'vercel', 'minimal'],
		summary: 'DESIGN.md (Vercel-inspired): Pure #000/#fff high-contrast surfaces, Geist/monospace accents, generous negative space, crisp 1px borders (#eaeaea / #262626), zero decorative clutter.',
	},
	{
		id: 'designmd.stripe',
		title: 'Stripe-Style Editorial Fintech',
		source: 'curated',
		tags: ['fintech', 'calculator', 'landing', 'light', 'stripe'],
		summary: 'DESIGN.md (Stripe-inspired): Clean light canvas (#f6f9fc), elevated white cards with subtle layered shadows, slate-900 headings (#0a2540), vibrant indigo primary CTA (#635bff).',
	},
];

export function loadWorkspaceDesignMd(workspaceDir?: string): string {
	if (!workspaceDir) return '';
	for (const rel of ['DESIGN.md', 'design.md', '.athena/DESIGN.md']) {
		const candidate = path.join(workspaceDir, rel);
		if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
			try {
				const raw = fs.readFileSync(candidate, 'utf8').trim();
				if (raw) {
					return `Workspace DESIGN.md:\n${raw.slice(0, 700)}`;
				}
			} catch {
				// Ignore unreadable DESIGN.md
			}
		}
	}
	return '';
}

export function getDesignMdContext(prompt: string, workspaceDir?: string): string {
	const wsDesign = loadWorkspaceDesignMd(workspaceDir);
	if (wsDesign) {
		return wsDesign;
	}
	const lower = prompt.toLowerCase();
	const matched = CURATED_DESIGN_MD_REFS.find(ref => ref.tags.some(t => lower.includes(t)));
	return matched ? matched.summary : '';
}

