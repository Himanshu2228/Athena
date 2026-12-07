/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { randomBytes, randomInt } from 'crypto';
import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { ILogService } from '../../log/common/log.js';
import {
	AthenaRemotePermissionAction,
	IAthenaRemoteDevice,
	IAthenaRemoteOutputEvent,
	IAthenaRemotePermissionRequest,
	IAthenaRemotePermissionResponse,
	IAthenaRemotePromptEvent,
	IAthenaRemoteService,
	IAthenaRemoteStatus,
	IAthenaRemoteTypingEvent,
} from '../common/athenaRemote.js';

interface PairedSession {
	readonly deviceId: string;
	readonly deviceName: string;
	readonly token: string;
	readonly pairedAt: number;
}

interface SseClient {
	readonly deviceId: string;
	readonly res: http.ServerResponse;
}

const DEFAULT_PORT = 47821;
const MAX_BODY_BYTES = 1024 * 1024;

export class AthenaRemoteMainService extends Disposable implements IAthenaRemoteService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeStatus = this._register(new Emitter<IAthenaRemoteStatus>());
	readonly onDidChangeStatus = this._onDidChangeStatus.event;

	private readonly _onDidTypingChange = this._register(new Emitter<IAthenaRemoteTypingEvent>());
	readonly onDidTypingChange = this._onDidTypingChange.event;

	private readonly _onDidReceivePrompt = this._register(new Emitter<IAthenaRemotePromptEvent>());
	readonly onDidReceivePrompt = this._onDidReceivePrompt.event;

	private readonly _onDidReceivePermissionResponse = this._register(new Emitter<IAthenaRemotePermissionResponse>());
	readonly onDidReceivePermissionResponse = this._onDidReceivePermissionResponse.event;

	private readonly sessionsByToken = new Map<string, PairedSession>();
	private readonly sseClients = new Set<SseClient>();

	private server: http.Server | undefined;
	private port = DEFAULT_PORT;
	private running = false;
	private lastError: string | undefined;
	private readonly connectionId: string;
	private pairingCode: string;
	private keepAliveTimer: ReturnType<typeof setInterval> | undefined;

	constructor(
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.connectionId = this.loadOrCreateAthId();
		this.pairingCode = this.generatePairingCode();
		void this.startServer(DEFAULT_PORT);
	}

	private loadOrCreateAthId(): string {
		const dir = path.join(os.homedir(), '.athena-ide');
		const file = path.join(dir, 'remote-device-id.json');
		try {
			const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { athId?: string };
			if (typeof parsed.athId === 'string' && /^ATH-[A-Z0-9]{4}$/.test(parsed.athId)) {
				return parsed.athId;
			}
		} catch {
			// Create persistent ATH-XXXX ID on first run
		}
		const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
		let suffix = '';
		for (let i = 0; i < 4; i++) {
			suffix += chars[randomInt(chars.length)];
		}
		const athId = `ATH-${suffix}`;
		try {
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(file, JSON.stringify({ athId }, null, 2), 'utf8');
		} catch {
			// Ignore write failure in read-only environments
		}
		return athId;
	}

	private generatePairingCode(): string {
		return String(randomInt(100000, 1000000));
	}

	private async startServer(startPort: number): Promise<void> {
		for (let offset = 0; offset < 10; offset++) {
			const candidate = startPort + offset;
			const ok = await this.tryListen(candidate);
			if (ok) {
				this.port = candidate;
				this.running = true;
				this.lastError = undefined;
				this.keepAliveTimer = setInterval(() => {
					for (const client of this.sseClients) {
						try {
							client.res.write(': keepalive\n\n');
						} catch {
							this.sseClients.delete(client);
						}
					}
				}, 15_000);
				this._onDidChangeStatus.fire(this.buildStatus());
				this.logService.info(`[Athena.Remote] Bridge listening on 0.0.0.0:${candidate}`);
				return;
			}
		}
		this.running = false;
		this.lastError = `Unable to bind ports ${startPort}-${startPort + 9}`;
		this._onDidChangeStatus.fire(this.buildStatus());
	}

	private tryListen(port: number): Promise<boolean> {
		return new Promise(resolve => {
			const srv = http.createServer((req, res) => {
				void this.handleHttpRequest(req, res);
			});
			srv.once('error', err => {
				this.lastError = err.message;
				srv.close();
				resolve(false);
			});
			srv.listen(port, '0.0.0.0', () => {
				this.server = srv;
				resolve(true);
			});
		});
	}

	private buildStatus(): IAthenaRemoteStatus {
		const wifiUrls: string[] = [];
		const vpnUrls: string[] = [];
		const ifaces = os.networkInterfaces();
		for (const [name, list] of Object.entries(ifaces)) {
			if (!list) {
				continue;
			}
			for (const addr of list) {
				if (addr.family !== 'IPv4' || addr.internal) {
					continue;
				}
				const url = `http://${addr.address}:${this.port}`;
				const isVpn = addr.address.startsWith('100.') || /tailscale|wireguard|zerotier|vpn|\bwg\d|\btun\d/i.test(name);
				if (isVpn) {
					vpnUrls.push(url);
				} else {
					wifiUrls.push(url);
				}
			}
		}

		const devices: IAthenaRemoteDevice[] = Array.from(this.sessionsByToken.values()).map(s => ({
			deviceId: s.deviceId,
			deviceName: s.deviceName,
			pairedAt: s.pairedAt,
		}));

		return {
			running: this.running,
			port: this.port,
			connectionId: this.connectionId,
			pairingCode: this.pairingCode,
			wifiUrls,
			vpnUrls,
			devices,
			error: this.lastError,
		};
	}

	async getStatus(): Promise<IAthenaRemoteStatus> {
		return this.buildStatus();
	}

	async regeneratePairingCode(): Promise<IAthenaRemoteStatus> {
		this.pairingCode = this.generatePairingCode();
		const status = this.buildStatus();
		this._onDidChangeStatus.fire(status);
		return status;
	}

	async unpairDevice(deviceId: string): Promise<IAthenaRemoteStatus> {
		for (const [token, session] of this.sessionsByToken) {
			if (session.deviceId === deviceId) {
				this.sessionsByToken.delete(token);
			}
		}
		for (const client of this.sseClients) {
			if (client.deviceId === deviceId) {
				client.res.end();
				this.sseClients.delete(client);
			}
		}
		const status = this.buildStatus();
		this._onDidChangeStatus.fire(status);
		return status;
	}

	async pushPermissionRequired(req: IAthenaRemotePermissionRequest): Promise<void> {
		this.broadcastSse('permission_required', req);
	}

	async pushPermissionResolved(requestId: string): Promise<void> {
		this.broadcastSse('permission_resolved', { requestId });
	}

	async pushOutputReady(output: IAthenaRemoteOutputEvent): Promise<void> {
		this.broadcastSse('output_ready', output);
	}

	private broadcastSse(event: string, data: unknown): void {
		const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
		for (const client of this.sseClients) {
			try {
				client.res.write(payload);
			} catch {
				this.sseClients.delete(client);
			}
		}
	}

	private authenticate(req: http.IncomingMessage, urlObj: URL): PairedSession | undefined {
		const auth = req.headers.authorization;
		let token = '';
		if (auth && auth.startsWith('Bearer ')) {
			token = auth.slice(7).trim();
		} else {
			token = urlObj.searchParams.get('token')?.trim() ?? '';
		}
		return token ? this.sessionsByToken.get(token) : undefined;
	}

	private async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
		res.setHeader('Access-Control-Allow-Origin', '*');
		res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
		res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

		if (req.method === 'OPTIONS') {
			res.writeHead(204);
			res.end();
			return;
		}

		const urlObj = new URL(req.url ?? '/', `http://127.0.0.1:${this.port}`);
		const pathname = urlObj.pathname;

		try {
			if (req.method === 'GET' && pathname === '/api/health') {
				this.sendJson(res, 200, { app: 'Athena.IDE', status: 'ready', connectionId: this.connectionId });
				return;
			}

			if (req.method === 'POST' && pathname === '/api/pair') {
				const body = await this.readJsonBody(req);
				const connId = typeof body.connectionId === 'string' ? body.connectionId.trim() : '';
				const code = typeof body.pairingCode === 'string' ? body.pairingCode.trim() : '';
				const deviceName = typeof body.deviceName === 'string' && body.deviceName.trim() ? body.deviceName.trim() : 'Android Phone';
				if (connId && connId.toUpperCase() !== this.connectionId.toUpperCase()) {
					this.sendJson(res, 403, { error: 'Connection ID mismatch' });
					return;
				}
				if (!code || code !== this.pairingCode) {
					this.sendJson(res, 403, { error: 'Invalid pairing code' });
					return;
				}
				const token = randomBytes(24).toString('hex');
				const deviceId = randomBytes(8).toString('hex');
				const session: PairedSession = { deviceId, deviceName, token, pairedAt: Date.now() };
				this.sessionsByToken.set(token, session);
				this.pairingCode = this.generatePairingCode();
				this._onDidChangeStatus.fire(this.buildStatus());
				this.sendJson(res, 200, { deviceId, deviceName, token });
				return;
			}

			const session = this.authenticate(req, urlObj);
			if (!session) {
				this.sendJson(res, 401, { error: 'Unauthorized or expired token' });
				return;
			}

			if (req.method === 'GET' && pathname === '/api/events') {
				res.writeHead(200, {
					'Content-Type': 'text/event-stream; charset=utf-8',
					'Cache-Control': 'no-cache, no-transform',
					'Connection': 'keep-alive',
				});
				const client: SseClient = { deviceId: session.deviceId, res };
				this.sseClients.add(client);
				res.write(`event: connected\ndata: ${JSON.stringify({ deviceId: session.deviceId })}\n\n`);
				req.on('close', () => {
					this.sseClients.delete(client);
				});
				return;
			}

			if (req.method === 'POST' && pathname === '/api/afk/typing') {
				const body = await this.readJsonBody(req);
				this._onDidTypingChange.fire({
					deviceId: session.deviceId,
					deviceName: session.deviceName,
					isTyping: Boolean(body.isTyping),
					draftText: typeof body.draftText === 'string' ? body.draftText : '',
				});
				this.sendJson(res, 200, { ok: true });
				return;
			}

			if (req.method === 'POST' && pathname === '/api/afk/prompt') {
				const body = await this.readJsonBody(req);
				const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
				if (!prompt) {
					this.sendJson(res, 400, { error: 'Prompt is empty' });
					return;
				}
				this._onDidReceivePrompt.fire({
					deviceId: session.deviceId,
					deviceName: session.deviceName,
					prompt,
					timestamp: Date.now(),
				});
				this.sendJson(res, 200, { ok: true });
				return;
			}

			if (req.method === 'POST' && pathname === '/api/afk/permission') {
				const body = await this.readJsonBody(req);
				const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
				const actionRaw = typeof body.action === 'string' ? body.action.trim() : '';
				const explanation = typeof body.explanation === 'string' ? body.explanation.trim() : undefined;
				if (!requestId || (actionRaw !== 'allow' && actionRaw !== 'deny' && actionRaw !== 'explain')) {
					this.sendJson(res, 400, { error: 'Invalid permission decision payload' });
					return;
				}
				const action = actionRaw as AthenaRemotePermissionAction;
				this._onDidReceivePermissionResponse.fire({
					requestId,
					action,
					explanation,
					deviceName: session.deviceName,
				});
				this.broadcastSse('permission_resolved', { requestId });
				this.sendJson(res, 200, { ok: true });
				return;
			}

			this.sendJson(res, 404, { error: 'Not found' });
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Server error';
			this.sendJson(res, 500, { error: msg });
		}
	}

	private sendJson(res: http.ServerResponse, code: number, data: unknown): void {
		const payload = JSON.stringify(data);
		res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
		res.end(payload);
	}

	private readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
		return new Promise((resolve, reject) => {
			let size = 0;
			const chunks: Buffer[] = [];
			req.on('data', (chunk: Buffer) => {
				size += chunk.length;
				if (size > MAX_BODY_BYTES) {
					reject(new Error('Request body too large'));
					req.destroy();
					return;
				}
				chunks.push(chunk);
			});
			req.on('end', () => {
				if (chunks.length === 0) {
					resolve({});
					return;
				}
				try {
					const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
					resolve(parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {});
				} catch {
					reject(new Error('Invalid JSON payload'));
				}
			});
			req.on('error', reject);
		});
	}

	override dispose(): void {
		if (this.keepAliveTimer) {
			clearInterval(this.keepAliveTimer);
		}
		for (const client of this.sseClients) {
			client.res.end();
		}
		this.sseClients.clear();
		this.server?.close();
		super.dispose();
	}
}

