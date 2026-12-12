/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { isPathInsideDir, rewriteHtmlLocalRefs } from './agentTools.js';

export function findDefaultPreviewFile(baseDir: string): string | undefined {
	const activeFile = vscode.window.activeTextEditor?.document.uri.fsPath;
	if (activeFile && /\.html?$/i.test(activeFile) && isPathInsideDir(activeFile, baseDir) && fs.existsSync(activeFile)) {
		return activeFile;
	}
	for (const candidate of ['index.html', 'public/index.html', 'src/index.html']) {
		const full = path.join(baseDir, candidate);
		if (fs.existsSync(full)) {
			return full;
		}
	}
	try {
		const firstHtml = fs.readdirSync(baseDir).find(f => /\.html?$/i.test(f));
		return firstHtml ? path.join(baseDir, firstHtml) : undefined;
	} catch {
		return undefined;
	}
}

export class AthenaPreviewManager implements vscode.Disposable {
	private panel?: vscode.WebviewPanel;
	private currentFilePath?: string;
	private currentBaseDir?: string;
	private currentTitle = 'Athena Preview';
	private rev = 0;

	public showFile(filePath: string, title?: string, baseDir?: string): string {
		if (!fs.existsSync(filePath)) {
			return `Error: preview file not found: ${filePath}`;
		}
		this.currentFilePath = filePath;
		this.currentBaseDir = baseDir ?? path.dirname(filePath);
		this.currentTitle = title || `Preview: ${path.basename(filePath)}`;
		const rawHtml = fs.readFileSync(filePath, 'utf8');
		this.renderWebview(rawHtml, this.currentBaseDir, this.currentTitle);
		return `Opened in-IDE preview for ${filePath}`;
	}

	public showHtml(html: string, title = 'Athena Preview', baseDir?: string): string {
		this.currentFilePath = undefined;
		this.currentBaseDir = baseDir;
		this.currentTitle = title;
		this.renderWebview(html, baseDir, title);
		return `Opened in-IDE preview (${title})`;
	}

	public refreshIfActive(): void {
		if (!this.panel || !this.currentFilePath || !fs.existsSync(this.currentFilePath)) {
			return;
		}
		const rawHtml = fs.readFileSync(this.currentFilePath, 'utf8');
		this.renderWebview(rawHtml, this.currentBaseDir ?? path.dirname(this.currentFilePath), this.currentTitle);
	}

	private renderWebview(rawHtml: string, baseDir: string | undefined, title: string): void {
		const roots: vscode.Uri[] = [];
		if (baseDir && fs.existsSync(baseDir)) {
			roots.push(vscode.Uri.file(baseDir));
		}
		if (this.currentFilePath) {
			roots.push(vscode.Uri.file(path.dirname(this.currentFilePath)));
		}
		for (const wf of vscode.workspace.workspaceFolders ?? []) {
			roots.push(wf.uri);
		}

		if (!this.panel) {
			const column = vscode.window.activeTextEditor ? vscode.ViewColumn.Beside : vscode.ViewColumn.One;
			this.panel = vscode.window.createWebviewPanel(
				'athena.appPreview',
				title,
				{ viewColumn: column, preserveFocus: true },
				{ enableScripts: true, retainContextWhenHidden: true, localResourceRoots: roots },
			);
			this.panel.onDidDispose(() => {
				this.panel = undefined;
			});
		} else {
			this.panel.title = title;
			this.panel.webview.options = { enableScripts: true, localResourceRoots: roots };
			this.panel.reveal(undefined, true);
		}

		const webview = this.panel.webview;
		const assetRoot = this.currentFilePath ? path.dirname(this.currentFilePath) : baseDir;
		const baseHref = assetRoot ? `${webview.asWebviewUri(vscode.Uri.file(assetRoot)).toString()}/` : undefined;
		const htmlWithRefs = rewriteHtmlLocalRefs(
			rawHtml,
			rel => {
				if (!assetRoot) {
					return rel;
				}
				const target = path.resolve(assetRoot, rel);
				return `${webview.asWebviewUri(vscode.Uri.file(target)).toString()}?rev=${this.rev}`;
			},
			baseHref,
		);
		this.rev += 1;
		this.panel.webview.html = `${htmlWithRefs}\n<!-- athena-preview-rev:${this.rev} -->`;
	}

	public dispose(): void {
		this.panel?.dispose();
		this.panel = undefined;
	}
}
