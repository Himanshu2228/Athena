/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

export interface BrowserAuditViewportResult {
	viewport: string;
	width: number;
	height: number;
	horizontalOverflow: boolean;
	scrollWidth: number;
	clientWidth: number;
	brokenImages: number;
	unlabeledControls: number;
	missingViewportMeta: boolean;
	emptyBody: boolean;
}

export interface BrowserAuditReport {
	ok: boolean;
	url: string;
	title: string;
	screenshotPath?: string;
	consoleErrors: string[];
	pageErrors: string[];
	failedRequests: string[];
	viewports: BrowserAuditViewportResult[];
	issues: string[];
	summaryText: string;
}

const MIME_TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.htm': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'application/javascript; charset=utf-8',
	'.mjs': 'application/javascript; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.ico': 'image/x-icon',
};

interface PlaywrightPageLike {
	on(event: string, listener: (...args: unknown[]) => void): void;
	goto(url: string, opts?: { waitUntil?: string; timeout?: number }): Promise<unknown>;
	waitForTimeout(ms: number): Promise<void>;
	title(): Promise<string>;
	setViewportSize(size: { width: number; height: number }): Promise<void>;
	evaluate<T>(fnStr: string): Promise<T>;
	screenshot(opts: { path: string; fullPage?: boolean }): Promise<Buffer>;
}

interface PlaywrightModuleLike {
	chromium: {
		launch(opts: { headless: boolean }): Promise<{
			newContext(opts: { viewport: { width: number; height: number } }): Promise<{
				newPage(): Promise<PlaywrightPageLike>;
			}>;
			close(): Promise<void>;
		}>;
	};
}

export function loadPlaywright(): PlaywrightModuleLike | undefined {
	const candidates = [
		'playwright',
		path.resolve(__dirname, '../../../node_modules/playwright'),
		path.resolve(__dirname, '../../../../node_modules/playwright'),
	];
	for (const id of candidates) {
		try {
			// eslint-disable-next-line @typescript-eslint/no-require-imports
			return require(id) as PlaywrightModuleLike;
		} catch {
			// Try next candidate
		}
	}
	return undefined;
}

function startStaticServer(rootDir: string, entryRelPath: string): Promise<{ url: string; close: () => Promise<void> }> {
	return new Promise((resolve, reject) => {
		const server = http.createServer((req, res) => {
			const urlPath = (req.url || '/').split('?')[0];
			const rel = urlPath === '/' ? entryRelPath : urlPath.replace(/^\/+/, '');
			const full = path.resolve(rootDir, rel);
			if (!full.startsWith(path.resolve(rootDir)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
				res.writeHead(404);
				res.end('Not Found');
				return;
			}
			const ext = path.extname(full).toLowerCase();
			res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
			fs.createReadStream(full).pipe(res);
		});
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const addr = server.address() as { port: number };
			resolve({
				url: `http://127.0.0.1:${addr.port}/`,
				close: () => new Promise(r => server.close(() => r())),
			});
		});
	});
}

export async function runBrowserAudit(options: {
	url?: string;
	filePath?: string;
	baseDir?: string;
	screenshotDir?: string;
	waitMs?: number;
}): Promise<BrowserAuditReport> {
	const pw = loadPlaywright();
	if (!pw) {
		return {
			ok: false,
			url: options.url || options.filePath || '',
			title: '',
			consoleErrors: [],
			pageErrors: [],
			failedRequests: [],
			viewports: [],
			issues: ['Playwright Node.js package is not available in Athena.IDE.'],
			summaryText: 'Error: Playwright is not installed.',
		};
	}

	let staticSrv: { url: string; close: () => Promise<void> } | undefined;
	let targetUrl = options.url?.trim() || '';
	if (!targetUrl) {
		const base = options.baseDir || process.cwd();
		const candidate = options.filePath
			? (path.isAbsolute(options.filePath) ? options.filePath : path.resolve(base, options.filePath))
			: path.join(base, 'index.html');
		if (!fs.existsSync(candidate)) {
			return {
				ok: false,
				url: '',
				title: '',
				consoleErrors: [],
				pageErrors: [],
				failedRequests: [],
				viewports: [],
				issues: [`Target HTML file not found: ${candidate}`],
				summaryText: `Error: target HTML file not found at ${candidate}.`,
			};
		}
		const serveRoot = fs.statSync(candidate).isDirectory() ? candidate : path.dirname(candidate);
		const entryRel = fs.statSync(candidate).isDirectory() ? 'index.html' : path.basename(candidate);
		staticSrv = await startStaticServer(serveRoot, entryRel);
		targetUrl = staticSrv.url;
	}

	const browser = await pw.chromium.launch({ headless: true });
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const failedRequests: string[] = [];
	const viewports: BrowserAuditViewportResult[] = [];
	let title = '';
	let screenshotPath: string | undefined;

	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
		const page = await context.newPage();
		page.on('console', (rawMsg: unknown) => {
			const msg = rawMsg as { type(): string; text(): string };
			if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200));
		});
		page.on('pageerror', (rawErr: unknown) => {
			const err = rawErr as Error;
			pageErrors.push((err.message || String(err)).slice(0, 200));
		});
		page.on('requestfailed', (rawReq: unknown) => {
			const req = rawReq as { method(): string; url(): string; failure(): { errorText?: string } | null };
			failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || 'failed'})`.slice(0, 200));
		});
		page.on('response', (rawRes: unknown) => {
			const res = rawRes as { status(): number; url(): string };
			if (res.status() >= 400) {
				failedRequests.push(`${res.status()} ${res.url()}`.slice(0, 200));
			}
		});

		await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 20000 }).catch(async () => {
			await page.goto(targetUrl, { waitUntil: 'load', timeout: 15000 });
		});
		if (options.waitMs && options.waitMs > 0) {
			await page.waitForTimeout(Math.min(options.waitMs, 5000));
		}
		title = await page.title();

		const inspectViewport = async (label: string, width: number, height: number): Promise<BrowserAuditViewportResult> => {
			await page.setViewportSize({ width, height });
			await page.waitForTimeout(150);
			const metrics = await page.evaluate<{
				scrollWidth: number;
				clientWidth: number;
				brokenImages: number;
				unlabeledControls: number;
				missingViewportMeta: boolean;
				emptyBody: boolean;
			}>(`(() => {
				const doc = document.documentElement;
				const bodyText = (document.body && document.body.innerText ? document.body.innerText : '').trim();
				const brokenImages = [...document.querySelectorAll('img')].filter(img => !img.complete || img.naturalWidth === 0).length;
				const interactive = [...document.querySelectorAll('button, input, select, textarea, a[href]')];
				let unlabeledControls = 0;
				for (const el of interactive) {
					const tag = el.tagName.toLowerCase();
					const text = (el.textContent || '').trim();
					const aria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || '';
					if (tag === 'input' || tag === 'select' || tag === 'textarea') {
						const id = el.getAttribute('id');
						const hasLabel = id ? Boolean(document.querySelector('label[for="' + id + '"]')) : Boolean(el.closest('label'));
						if (!hasLabel && !aria) unlabeledControls++;
					} else if (!text && !aria) {
						unlabeledControls++;
					}
				}
				return {
					scrollWidth: doc.scrollWidth,
					clientWidth: doc.clientWidth,
					brokenImages,
					unlabeledControls,
					missingViewportMeta: !document.querySelector('meta[name="viewport"]'),
					emptyBody: bodyText.length === 0 && document.querySelectorAll('svg, canvas, img').length === 0,
				};
			})()`);
			return {
				viewport: label,
				width,
				height,
				horizontalOverflow: metrics.scrollWidth > metrics.clientWidth + 1,
				...metrics,
			};
		};

		const desktop = await inspectViewport('desktop', 1280, 800);
		viewports.push(desktop);
		const outDir = options.screenshotDir || path.join(os.tmpdir(), 'athena-screenshots');
		fs.mkdirSync(outDir, { recursive: true });
		screenshotPath = path.join(outDir, `audit-${Date.now()}.png`);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.screenshot({ path: screenshotPath, fullPage: true });

		const mobile = await inspectViewport('mobile', 390, 844);
		viewports.push(mobile);

		const issues: string[] = [];
		for (const e of consoleErrors) issues.push(`Console error: ${e}`);
		for (const e of pageErrors) issues.push(`Uncaught page error: ${e}`);
		for (const e of failedRequests) issues.push(`Failed network request: ${e}`);
		for (const vp of viewports) {
			if (vp.horizontalOverflow) issues.push(`${vp.viewport} (${vp.width}px) has horizontal overflow: scrollWidth=${vp.scrollWidth} > clientWidth=${vp.clientWidth}`);
			if (vp.brokenImages > 0) issues.push(`${vp.viewport}: ${vp.brokenImages} broken image(s)`);
			if (vp.unlabeledControls > 0) issues.push(`${vp.viewport}: ${vp.unlabeledControls} unlabeled control(s)`);
			if (vp.emptyBody) issues.push(`${vp.viewport}: rendered body is empty`);
		}
		if (desktop.missingViewportMeta) issues.push('Missing <meta name="viewport"> tag.');

		const ok = issues.length === 0;
		const summaryLines = [
			`Browser Audit (${ok ? 'PASS' : `${issues.length} ISSUE(S)`}) — ${targetUrl}${title ? ` ("${title}")` : ''}`,
			`Screenshot: ${screenshotPath}`,
			...viewports.map(v => `- ${v.viewport} (${v.width}x${v.height}): overflow=${v.horizontalOverflow} (${v.scrollWidth}/${v.clientWidth}), brokenImgs=${v.brokenImages}, unlabeled=${v.unlabeledControls}`),
			...(issues.length > 0 ? ['Issues:', ...issues.slice(0, 10).map(i => `- ${i}`)] : ['- No console, network, or layout issues detected.']),
		];
		return {
			ok,
			url: targetUrl,
			title,
			screenshotPath,
			consoleErrors,
			pageErrors,
			failedRequests,
			viewports,
			issues,
			summaryText: summaryLines.join('\n'),
		};
	} finally {
		await browser.close().catch(() => {});
		if (staticSrv) {
			await staticSrv.close().catch(() => {});
		}
	}
}
