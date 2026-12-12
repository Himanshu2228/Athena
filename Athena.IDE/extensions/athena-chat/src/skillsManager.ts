/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface DiscoveredSkill {
	id: string;
	name: string;
	description: string;
	source: 'builtin' | 'managed' | 'workspace' | 'global';
	filePath?: string;
	instructions: string;
	enabled: boolean;
}

const BUILTIN_TASTE_SKILL: Omit<DiscoveredSkill, 'enabled'> = {
	id: 'taste-frontend',
	name: 'Taste Skill (Anti-Slop Frontend)',
	description: 'Elevates typography, spatial rhythm, unified corner radii, and avoids generic AI templates.',
	source: 'builtin',
	instructions: [
		'Taste Skill Directives:',
		'- Typography: Avoid default Inter/Arial monotony when a distinctive display/sans pairing fits; use clear weight/size contrast and tabular-nums for metrics.',
		'- Shape & Surface Lock: Keep a single unified border-radius scale across cards, inputs, and buttons; use crisp 1px subtle borders instead of heavy black drop shadows.',
		'- Layout Variety: Avoid repetitive centered hero + 3 identical cards when an asymmetric split, bento grid, or compact utility layout fits better.',
		'- Dependency Safety: Only import packages verified in package.json.',
	].join('\n'),
};

function parseSkillMarkdown(raw: string, fallbackName: string): { name: string; description: string; body: string } {
	const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
	let name = fallbackName;
	let description = '';
	let body = raw.trim();
	if (fmMatch) {
		const fm = fmMatch[1];
		body = fmMatch[2].trim();
		const nameMatch = fm.match(/^name:\s*(.+)$/m);
		const descMatch = fm.match(/^description:\s*(.+)$/m);
		if (nameMatch?.[1]) name = nameMatch[1].trim().replace(/^["']|["']$/g, '');
		if (descMatch?.[1]) description = descMatch[1].trim().replace(/^["']|["']$/g, '');
	}
	return { name, description: description || `Agent skill (${name})`, body };
}

function scanSkillDir(dir: string, source: 'managed' | 'workspace' | 'global'): DiscoveredSkill[] {
	if (!fs.existsSync(dir)) return [];
	const out: DiscoveredSkill[] = [];
	try {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isDirectory()) continue;
			const skillFile = path.join(dir, entry.name, 'SKILL.md');
			if (!fs.existsSync(skillFile)) continue;
			try {
				const raw = fs.readFileSync(skillFile, 'utf8');
				const parsed = parseSkillMarkdown(raw, entry.name);
				out.push({
					id: `${source}:${entry.name}`,
					name: parsed.name,
					description: parsed.description,
					source,
					filePath: skillFile,
					instructions: parsed.body.slice(0, 900),
					enabled: true,
				});
			} catch {
				// Ignore unreadable skill file
			}
		}
	} catch {
		// Ignore directory read errors
	}
	return out;
}

export function discoverAgentSkills(workspaceDir?: string, disabledIds: ReadonlySet<string> = new Set(), managedSkillsDir?: string): DiscoveredSkill[] {
	const skills: DiscoveredSkill[] = [
		{ ...BUILTIN_TASTE_SKILL, enabled: !disabledIds.has(BUILTIN_TASTE_SKILL.id) },
	];
	const dirs: Array<{ dir: string; source: 'managed' | 'workspace' | 'global' }> = [];
	if (managedSkillsDir) {
		dirs.push({ dir: managedSkillsDir, source: 'managed' });
	}
	if (workspaceDir) {
		dirs.push({ dir: path.join(workspaceDir, '.agents', 'skills'), source: 'workspace' });
		dirs.push({ dir: path.join(workspaceDir, '.claude', 'skills'), source: 'workspace' });
	}
	const home = os.homedir();
	dirs.push({ dir: path.join(home, '.agents', 'skills'), source: 'global' });

	const seen = new Set<string>([BUILTIN_TASTE_SKILL.id]);
	for (const d of dirs) {
		for (const s of scanSkillDir(d.dir, d.source)) {
			if (seen.has(s.id)) continue;
			seen.add(s.id);
			skills.push({ ...s, enabled: !disabledIds.has(s.id) });
		}
	}
	return skills;
}

export function getActiveSkillContext(prompt: string, workspaceDir?: string, disabledIds: ReadonlySet<string> = new Set(), managedSkillsDir?: string): string {
	const skills = discoverAgentSkills(workspaceDir, disabledIds, managedSkillsDir).filter(s => s.enabled);
	if (skills.length === 0) return '';
	const isUi = /\b(ui|ux|design|website|webpage|landing|dashboard|html|css|tailwind|react|frontend|component|card|form|calculator|interface)\b/i.test(prompt);
	const tokens = new Set((prompt.toLowerCase().match(/[a-z0-9-]+/g) ?? []).filter(t => t.length >= 3));
	const chunks: string[] = [];
	for (const s of skills) {
		if (s.id === 'taste-frontend') {
			if (isUi) chunks.push(s.instructions);
			continue;
		}
		const hay = `${s.name} ${s.description}`.toLowerCase();
		const matched = [...tokens].some(t => hay.includes(t));
		if (matched) {
			chunks.push(`Skill (${s.name}):\n${s.instructions.slice(0, 500)}`);
		}
	}
	return chunks.join('\n').slice(0, 1200);
}

