/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { ATHENA_INTEGRATIONS_CATALOG, CatalogIntegration } from './integrationsCatalog.js';
import { loadAthenaMcpModule, McpConfigFile, McpServerConfig } from './mcpLoader.js';

const execFileAsync = promisify(execFile);

export interface ManagedPackageRecord {
	id: string;
	name: string;
	packageName?: string;
	installedVersion?: string;
	latestVersion?: string;
	installDir?: string;
	binEntry?: string;
	installedAt: string;
	updatedAt?: string;
	lastConnectedAt?: string;
	sourceUrl?: string;
}

export interface ManagedManifest {
	schemaVersion: string;
	initialized: boolean;
	packages: Record<string, ManagedPackageRecord>;
	skills: Record<string, { id: string; name: string; version: string; sourceUrl: string; installedAt: string }>;
}

export interface RemoteSkillCatalogItem {
	id: string;
	name: string;
	description: string;
	repo: string;
	rawUrl: string;
	version: string;
}

export const CURATED_REMOTE_SKILLS: ReadonlyArray<RemoteSkillCatalogItem> = [
	{
		id: 'remote:taste-skill',
		name: 'Taste Skill (GitHub)',
		description: 'Agency-grade frontend anti-slop rules from Leonxlnx/taste-skill.',
		repo: 'https://github.com/Leonxlnx/taste-skill',
		rawUrl: 'https://raw.githubusercontent.com/Leonxlnx/taste-skill/main/skills/taste-skill/SKILL.md',
		version: '1.0.0',
	},
	{
		id: 'remote:vercel-web-design',
		name: 'Vercel Web Design Guidelines',
		description: 'Vercel Labs web-design-guidelines SKILL.md for UI audit & polish.',
		repo: 'https://github.com/vercel-labs/agent-skills',
		rawUrl: 'https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/web-design-guidelines/SKILL.md',
		version: '1.0.0',
	},
	{
		id: 'remote:vercel-react-best-practices',
		name: 'Vercel React Best Practices',
		description: 'Vercel Labs react-best-practices SKILL.md for React & Next.js performance.',
		repo: 'https://github.com/vercel-labs/agent-skills',
		rawUrl: 'https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/react-best-practices/SKILL.md',
		version: '1.0.0',
	},
];

const LOCAL_NPM_PACKAGE_MAP: Record<string, { packageName: string; defaultVersion: string; binRelCandidates: string[] }> = {
	shadcn: {
		packageName: 'shadcn',
		defaultVersion: 'latest',
		binRelCandidates: ['node_modules/shadcn/dist/index.js', 'node_modules/shadcn/dist/cli.js'],
	},
};

export function resolveManagedRoot(globalStoragePath?: string): string {
	return globalStoragePath && globalStoragePath.trim()
		? path.resolve(globalStoragePath)
		: path.join(os.homedir(), '.athena', 'integrations');
}

function resolveNpmCommand(): string {
	return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

function resolveBinEntry(installDir: string, pkgName: string, candidates: string[]): string | undefined {
	for (const rel of candidates) {
		const full = path.join(installDir, rel);
		if (fs.existsSync(full)) return full;
	}
	const pkgJsonPath = path.join(installDir, 'node_modules', pkgName, 'package.json');
	if (fs.existsSync(pkgJsonPath)) {
		try {
			const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as { bin?: string | Record<string, string> };
			const binRel = typeof pkg.bin === 'string'
				? pkg.bin
				: (pkg.bin && typeof pkg.bin === 'object' ? (pkg.bin[pkgName] ?? Object.values(pkg.bin)[0]) : undefined);
			if (binRel) {
				const full = path.resolve(path.dirname(pkgJsonPath), binRel);
				if (fs.existsSync(full)) return full;
			}
		} catch {
			// Ignore malformed package.json
		}
	}
	return undefined;
}

export class AthenaIntegrationManager {
	public readonly rootDir: string;
	public readonly mcpConfigPath: string;
	public readonly packagesDir: string;
	public readonly skillsDir: string;
	private readonly manifestPath: string;

	constructor(globalStoragePath?: string, private readonly legacySeedConfigPath?: string) {
		this.rootDir = resolveManagedRoot(globalStoragePath);
		this.mcpConfigPath = path.join(this.rootDir, 'mcp_config.json');
		this.packagesDir = path.join(this.rootDir, 'mcp-packages');
		this.skillsDir = path.join(this.rootDir, 'skills');
		this.manifestPath = path.join(this.rootDir, 'integrations-manifest.json');
		fs.mkdirSync(this.rootDir, { recursive: true });
		fs.mkdirSync(this.packagesDir, { recursive: true });
		fs.mkdirSync(this.skillsDir, { recursive: true });
	}

	public loadManifest(): ManagedManifest {
		try {
			if (fs.existsSync(this.manifestPath)) {
				const parsed = JSON.parse(fs.readFileSync(this.manifestPath, 'utf8')) as ManagedManifest;
				if (parsed && typeof parsed.packages === 'object') {
					return {
						schemaVersion: parsed.schemaVersion || '1.0.0',
						initialized: Boolean(parsed.initialized),
						packages: parsed.packages || {},
						skills: parsed.skills || {},
					};
				}
			}
		} catch {
			// Fallback to fresh manifest
		}
		return { schemaVersion: '1.0.0', initialized: false, packages: {}, skills: {} };
	}

	public saveManifest(manifest: ManagedManifest): void {
		fs.mkdirSync(this.rootDir, { recursive: true });
		fs.writeFileSync(this.manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
	}

	/** Seeds managed mcp_config.json on first launch, migrating any existing legacy config without overwriting user edits. */
	public ensureInitialized(): McpConfigFile {
		const mcp = loadAthenaMcpModule();
		const manifest = this.loadManifest();
		if (fs.existsSync(this.mcpConfigPath) && manifest.initialized) {
			return mcp.loadMcpConfig(this.mcpConfigPath);
		}
		const seed: McpConfigFile = { mcpServers: {} };
		if (this.legacySeedConfigPath && fs.existsSync(this.legacySeedConfigPath)) {
			const legacy = mcp.loadMcpConfig(this.legacySeedConfigPath);
			for (const [k, v] of Object.entries(legacy.mcpServers)) {
				if (v.command || v.url) {
					seed.mcpServers[k] = v;
				}
			}
		}
		// Ensure default zero-auth integrations (shadcn local, context7 & huggingface remote) are ready out of the box
		for (const id of ['shadcn', 'context7', 'huggingface']) {
			const cat = ATHENA_INTEGRATIONS_CATALOG.find(c => c.id === id);
			if (cat?.mcpServerName && cat.defaultMcpConfig && !seed.mcpServers[cat.mcpServerName]) {
				seed.mcpServers[cat.mcpServerName] = { ...cat.defaultMcpConfig };
			}
		}
		mcp.saveMcpConfig(this.mcpConfigPath, seed);
		manifest.initialized = true;
		this.saveManifest(manifest);
		return seed;
	}

	public getInstalledVersion(installDir: string, pkgName: string): string | undefined {
		const pkgJson = path.join(installDir, 'node_modules', pkgName, 'package.json');
		if (!fs.existsSync(pkgJson)) return undefined;
		try {
			const data = JSON.parse(fs.readFileSync(pkgJson, 'utf8')) as { version?: string };
			return data.version;
		} catch {
			return undefined;
		}
	}

	public async checkNpmLatestVersion(pkgName: string): Promise<string | undefined> {
		try {
			const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkgName)}/latest`, {
				signal: AbortSignal.timeout(4000),
			});
			if (!res.ok) return undefined;
			const data = (await res.json()) as { version?: string };
			return data.version;
		} catch {
			return undefined;
		}
	}

	/** Installs or updates a local npm MCP server into an isolated Athena-managed directory. */
	public async installLocalMcpPackage(catalogItem: CatalogIntegration): Promise<{ config: McpServerConfig; record: ManagedPackageRecord }> {
		const serverName = catalogItem.mcpServerName || catalogItem.id;
		const spec = LOCAL_NPM_PACKAGE_MAP[catalogItem.id];
		if (!spec) {
			throw new Error(`No local npm package spec for "${catalogItem.id}".`);
		}
		const installDir = path.join(this.packagesDir, serverName);
		fs.mkdirSync(installDir, { recursive: true });
		const pkgInitPath = path.join(installDir, 'package.json');
		if (!fs.existsSync(pkgInitPath)) {
			fs.writeFileSync(pkgInitPath, JSON.stringify({ name: `athena-mcp-${serverName}`, private: true }, null, 2), 'utf8');
		}

		await execFileAsync(
			resolveNpmCommand(),
			['install', '--prefix', installDir, '--no-audit', '--no-fund', `${spec.packageName}@${spec.defaultVersion}`],
			{ windowsHide: true, shell: process.platform === 'win32', timeout: 120000 },
		);

		const installedVersion = this.getInstalledVersion(installDir, spec.packageName);
		const binEntry = resolveBinEntry(installDir, spec.packageName, spec.binRelCandidates);
		if (!installedVersion || !binEntry) {
			throw new Error(`Package "${spec.packageName}" did not install a valid executable entry.`);
		}

		const record: ManagedPackageRecord = {
			id: catalogItem.id,
			name: catalogItem.name,
			packageName: spec.packageName,
			installedVersion,
			latestVersion: installedVersion,
			installDir,
			binEntry,
			installedAt: new Date().toISOString(),
			updatedAt: new Date().toISOString(),
			sourceUrl: catalogItem.repoUrl,
		};
		const manifest = this.loadManifest();
		manifest.packages[serverName] = record;
		this.saveManifest(manifest);

		// Use ELECTRON_RUN_AS_NODE=1 with Athena's bundled runtime so no external Node/npx is required at launch
		const config: McpServerConfig = {
			command: process.execPath,
			args: [binEntry, 'mcp'],
			env: { ELECTRON_RUN_AS_NODE: '1' },
			disabled: false,
		};
		return { config, record };
	}

	public removeLocalMcpPackage(serverName: string): void {
		const installDir = path.join(this.packagesDir, serverName);
		if (fs.existsSync(installDir)) {
			fs.rmSync(installDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
		}
		const manifest = this.loadManifest();
		delete manifest.packages[serverName];
		this.saveManifest(manifest);
	}

	/** Downloads and validates a SKILL.md file from a trusted catalog URL into Athena's managed skills directory. */
	public async installRemoteSkill(skillItem: RemoteSkillCatalogItem): Promise<string> {
		if (!/^https:\/\/raw\.githubusercontent\.com\/(?:Leonxlnx|vercel-labs)\//i.test(skillItem.rawUrl)) {
			throw new Error(`Untrusted skill source: ${skillItem.rawUrl}`);
		}
		const res = await fetch(skillItem.rawUrl, { signal: AbortSignal.timeout(12000) });
		if (!res.ok) {
			throw new Error(`Failed to download skill (${res.status}): ${skillItem.name}`);
		}
		const content = await res.text();
		if (!content.trim() || content.length < 30 || !/^#|^---/m.test(content.trim())) {
			throw new Error(`Downloaded SKILL.md for "${skillItem.name}" failed structure validation.`);
		}
		const slug = skillItem.id.replace(/[^a-zA-Z0-9_-]/g, '_');
		const dir = path.join(this.skillsDir, slug);
		fs.mkdirSync(dir, { recursive: true });
		const target = path.join(dir, 'SKILL.md');
		fs.writeFileSync(target, content, 'utf8');

		const manifest = this.loadManifest();
		manifest.skills[skillItem.id] = {
			id: skillItem.id,
			name: skillItem.name,
			version: skillItem.version,
			sourceUrl: skillItem.rawUrl,
			installedAt: new Date().toISOString(),
		};
		this.saveManifest(manifest);
		return target;
	}

	public removeManagedSkill(skillId: string): void {
		const slug = skillId.replace(/[^a-zA-Z0-9_-]/g, '_');
		const dir = path.join(this.skillsDir, slug);
		if (fs.existsSync(dir)) {
			fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
		}
		const manifest = this.loadManifest();
		delete manifest.skills[skillId];
		this.saveManifest(manifest);
	}

	public recordSuccessfulConnection(serverName: string): void {
		const manifest = this.loadManifest();
		const existing = manifest.packages[serverName];
		if (existing) {
			existing.lastConnectedAt = new Date().toISOString();
			this.saveManifest(manifest);
		}
	}
}
