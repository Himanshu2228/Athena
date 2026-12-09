/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { AssetMetadata, GenerationKind } from '../types/creative-engine.types.js';

export class AssetManager {
	constructor(private projectRoot: string) {}

	public setProjectRoot(projectRoot: string): void {
		this.projectRoot = projectRoot;
	}

	public getAssetsRoot(): string {
		return path.join(this.projectRoot, '.athena', 'assets', 'generated');
	}

	public saveAsset(
		buffer: Buffer,
		ext: string,
		meta: Omit<AssetMetadata, 'id' | 'filePath' | 'fileName' | 'createdAt'>,
		explicitOutputPath?: string,
	): AssetMetadata {
		const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
		const dateFolder = new Date().toISOString().slice(0, 10);
		const kindFolder = meta.kind === 'video' ? 'videos' : 'images';
		const id = crypto.randomUUID().slice(0, 8);
		const slug = meta.prompt
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '')
			.slice(0, 32) || meta.kind;

		let targetPath: string;
		if (explicitOutputPath) {
			const resolved = path.isAbsolute(explicitOutputPath)
				? explicitOutputPath
				: path.resolve(this.projectRoot, explicitOutputPath);
			targetPath = this.ensureUniquePath(resolved);
		} else {
			const dir = path.join(this.getAssetsRoot(), kindFolder, dateFolder);
			targetPath = this.ensureUniquePath(path.join(dir, `${slug}-${id}${cleanExt}`));
		}

		fs.mkdirSync(path.dirname(targetPath), { recursive: true });
		fs.writeFileSync(targetPath, buffer);

		const fullMeta: AssetMetadata = {
			...meta,
			id,
			filePath: targetPath,
			fileName: path.basename(targetPath),
			createdAt: new Date().toISOString(),
		};

		fs.writeFileSync(`${targetPath}.meta.json`, JSON.stringify(fullMeta, null, 2), 'utf8');
		return fullMeta;
	}

	public listAssets(kind?: GenerationKind): AssetMetadata[] {
		const root = this.getAssetsRoot();
		if (!fs.existsSync(root)) {
			return [];
		}
		const results: AssetMetadata[] = [];
		const walk = (dir: string) => {
			for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
				const full = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					walk(full);
				} else if (entry.name.endsWith('.meta.json')) {
					try {
						const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as AssetMetadata;
						if (!kind || parsed.kind === kind) {
							results.push(parsed);
						}
					} catch {
						// Ignore malformed metadata
					}
				}
			}
		};
		walk(root);
		return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	}

	public renameAsset(filePath: string, newName: string): AssetMetadata | undefined {
		if (!fs.existsSync(filePath)) {
			return undefined;
		}
		const dir = path.dirname(filePath);
		const ext = path.extname(filePath);
		const safeName = path.basename(newName, ext).replace(/[^a-zA-Z0-9._-]/g, '_');
		const target = this.ensureUniquePath(path.join(dir, `${safeName}${ext}`));
		fs.renameSync(filePath, target);

		const oldMeta = `${filePath}.meta.json`;
		const newMeta = `${target}.meta.json`;
		if (fs.existsSync(oldMeta)) {
			const meta = JSON.parse(fs.readFileSync(oldMeta, 'utf8')) as AssetMetadata;
			meta.filePath = target;
			meta.fileName = path.basename(target);
			fs.writeFileSync(newMeta, JSON.stringify(meta, null, 2), 'utf8');
			fs.unlinkSync(oldMeta);
			return meta;
		}
		return undefined;
	}

	public deleteAsset(filePath: string): boolean {
		let deleted = false;
		if (fs.existsSync(filePath)) {
			fs.unlinkSync(filePath);
			deleted = true;
		}
		const metaPath = `${filePath}.meta.json`;
		if (fs.existsSync(metaPath)) {
			fs.unlinkSync(metaPath);
		}
		return deleted;
	}

	public copyAssetToProject(sourcePath: string, projectRelativeDest: string): string {
		const dest = path.resolve(this.projectRoot, projectRelativeDest);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		const finalDest = this.ensureUniquePath(dest);
		fs.copyFileSync(sourcePath, finalDest);
		return finalDest;
	}

	private ensureUniquePath(candidate: string): string {
		if (!fs.existsSync(candidate)) {
			return candidate;
		}
		const dir = path.dirname(candidate);
		const ext = path.extname(candidate);
		const base = path.basename(candidate, ext);
		let counter = 1;
		while (fs.existsSync(path.join(dir, `${base}-${counter}${ext}`))) {
			counter++;
		}
		return path.join(dir, `${base}-${counter}${ext}`);
	}
}
