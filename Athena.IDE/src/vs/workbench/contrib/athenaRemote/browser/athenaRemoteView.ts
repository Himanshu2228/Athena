/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, clearNode, EventType } from '../../../../base/browser/dom.js';
import { encodeQrCode } from '../../../../base/common/qrCode.js';
import { IAthenaRemoteService, IAthenaRemoteStatus } from '../../../../platform/athenaRemote/common/athenaRemote.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { ViewPane } from '../../../browser/parts/views/viewPane.js';
import { IViewletViewOptions } from '../../../browser/parts/views/viewsViewlet.js';
import { IViewDescriptorService } from '../../../common/views.js';

export class AthenaRemoteViewPane extends ViewPane {

	static readonly ID = 'workbench.view.athenaRemoteView';

	private rootEl: HTMLElement | undefined;
	private status: IAthenaRemoteStatus | undefined;
	private typingNotice = '';
	private useVpnForQr = false;
	private readonly activityLog: string[] = [];

	constructor(
		options: IViewletViewOptions,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IAthenaRemoteService private readonly athenaRemoteService: IAthenaRemoteService,
		@IClipboardService private readonly clipboardService: IClipboardService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super(
			options,
			keybindingService,
			contextMenuService,
			configurationService,
			contextKeyService,
			viewDescriptorService,
			instantiationService,
			openerService,
			themeService,
			hoverService,
		);

		this._register(this.athenaRemoteService.onDidChangeStatus(status => {
			this.status = status;
			this.renderContent();
		}));
		this._register(this.athenaRemoteService.onDidTypingChange(ev => {
			this.typingNotice = ev.isTyping
				? `${ev.deviceName} is typing: ${ev.draftText.slice(0, 80)}`
				: '';
			this.renderContent();
		}));
		this._register(this.athenaRemoteService.onDidReceivePrompt(ev => {
			this.pushLog(`${ev.deviceName} prompt: ${ev.prompt}`);
		}));
		this._register(this.athenaRemoteService.onDidReceivePermissionResponse(ev => {
			const detail = ev.explanation ? ` (${ev.explanation})` : '';
			this.pushLog(`Phone decision [${ev.action.toUpperCase()}]${detail}`);
		}));
	}

	private pushLog(line: string): void {
		const ts = new Date().toLocaleTimeString();
		this.activityLog.unshift(`[${ts}] ${line}`);
		if (this.activityLog.length > 30) {
			this.activityLog.length = 30;
		}
		this.renderContent();
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);
		this.rootEl = append(container, $('.athena-remote-root'));
		void this.athenaRemoteService.getStatus().then(status => {
			this.status = status;
			this.renderContent();
		});
		this.renderContent();
	}

	private makeButton(parent: HTMLElement, label: string, onClick: () => void): void {
		const btn = append(parent, $('button.athena-remote-btn', { type: 'button' }, label));
		this._register(addDisposableListener(btn, EventType.CLICK, onClick));
	}

	private copyWithFeedback(text: string, label: string): void {
		void this.clipboardService.writeText(text).then(() => {
			this.notificationService.info(`Copied ${label}`);
		});
	}

	private renderContent(): void {
		if (!this.rootEl) {
			return;
		}
		clearNode(this.rootEl);

		const st = this.status;
		const statusCard = append(this.rootEl, $('.athena-remote-card'));
		const headerRow = append(statusCard, $('.athena-remote-row'));
		append(headerRow, $('.athena-remote-label', undefined, 'Athena.Remote Bridge'));
		append(
			headerRow,
			$(`span.athena-remote-badge.${st?.running ? 'online' : 'offline'}`, undefined, st?.running ? `Port ${st.port}` : 'Offline'),
		);

		if (st?.error) {
			append(statusCard, $('.athena-remote-mono', undefined, st.error));
		}

		// Pairing section
		const pairCard = append(this.rootEl, $('.athena-remote-card'));
		const pairTop = append(pairCard, $('.athena-remote-row'));
		append(pairTop, $('.athena-remote-label', undefined, 'Pairing Code'));
		this.makeButton(pairTop, 'New Code', () => {
			void this.athenaRemoteService.regeneratePairingCode().then(next => {
				this.status = next;
				this.renderContent();
			});
		});
		append(pairCard, $('.athena-remote-code', undefined, st?.pairingCode ?? '------'));

		const idRow = append(pairCard, $('.athena-remote-row'));
		append(idRow, $('.athena-remote-mono', undefined, `ATH-ID: ${st?.connectionId ?? '...'}`));
		if (st) {
			this.makeButton(idRow, 'Copy ID', () => this.copyWithFeedback(st.connectionId, 'ATH-ID'));
			const primaryUrl = (this.useVpnForQr ? st.vpnUrls[0] : st.wifiUrls[0]) ?? st.vpnUrls[0] ?? st.wifiUrls[0] ?? `http://127.0.0.1:${st.port}`;
			const deepLink = `athena-remote://pair?url=${encodeURIComponent(primaryUrl)}&id=${encodeURIComponent(st.connectionId)}&code=${encodeURIComponent(st.pairingCode)}`;

			const qrBox = append(pairCard, $('.athena-remote-qr'));
			qrBox.appendChild(this.buildQrSvg(deepLink));
			const qrFoot = append(pairCard, $('.athena-remote-row'));
			append(qrFoot, $('.athena-remote-mono', undefined, `Scan QR (${this.useVpnForQr && st.vpnUrls[0] ? 'VPN' : 'Wi-Fi'})`));
			const qrActions = append(qrFoot, $('.athena-remote-actions'));
			if (st.wifiUrls.length > 0 && st.vpnUrls.length > 0) {
				this.makeButton(qrActions, this.useVpnForQr ? 'Use Wi-Fi' : 'Use VPN', () => {
					this.useVpnForQr = !this.useVpnForQr;
					this.renderContent();
				});
			}
			this.makeButton(qrActions, 'Copy Link', () => this.copyWithFeedback(deepLink, 'pairing link'));
		}

		// Endpoints section (Wi-Fi & VPN)
		const netCard = append(this.rootEl, $('.athena-remote-card'));
		append(netCard, $('.athena-remote-label', undefined, 'Wi-Fi / LAN URLs'));
		if (st && st.wifiUrls.length > 0) {
			for (const url of st.wifiUrls) {
				const r = append(netCard, $('.athena-remote-row'));
				append(r, $('.athena-remote-mono', undefined, url));
				this.makeButton(r, 'Copy', () => this.copyWithFeedback(url, 'Wi-Fi URL'));
			}
		} else {
			append(netCard, $('.athena-remote-mono', undefined, 'No LAN IPv4 detected'));
		}

		append(netCard, $('.athena-remote-label', undefined, 'VPN URLs (Tailscale / WireGuard)'));
		if (st && st.vpnUrls.length > 0) {
			for (const url of st.vpnUrls) {
				const r = append(netCard, $('.athena-remote-row'));
				append(r, $('.athena-remote-mono', undefined, url));
				this.makeButton(r, 'Copy', () => this.copyWithFeedback(url, 'VPN URL'));
			}
		} else {
			append(netCard, $('.athena-remote-mono', undefined, 'Connect VPN (e.g. Tailscale 100.x) to auto-detect remote URL'));
		}

		// Paired Devices
		const devCard = append(this.rootEl, $('.athena-remote-card'));
		append(devCard, $('.athena-remote-label', undefined, `Paired Devices (${st?.devices.length ?? 0})`));
		if (st && st.devices.length > 0) {
			for (const dev of st.devices) {
				const r = append(devCard, $('.athena-remote-row'));
				append(r, $('.athena-remote-mono', undefined, dev.deviceName));
				this.makeButton(r, 'Unpair', () => {
					void this.athenaRemoteService.unpairDevice(dev.deviceId).then(next => {
						this.status = next;
						this.renderContent();
					});
				});
			}
		} else {
			append(devCard, $('.athena-remote-mono', undefined, 'Open Athena.Remote on your phone and pair using the URL & code above.'));
		}

		if (this.typingNotice) {
			append(this.rootEl, $('.athena-remote-typing', undefined, this.typingNotice));
		}

		// Activity Log
		const logCard = append(this.rootEl, $('.athena-remote-card'));
		append(logCard, $('.athena-remote-label', undefined, 'Remote Prompt & Permission Log'));
		const logList = append(logCard, $('.athena-remote-log'));
		if (this.activityLog.length === 0) {
			append(logList, $('.athena-remote-log-item', undefined, 'Waiting for remote prompts from Athena.Remote...'));
		} else {
			for (const entry of this.activityLog) {
				append(logList, $('.athena-remote-log-item', undefined, entry));
			}
		}
	}

	private buildQrSvg(text: string): SVGSVGElement {
		const doc = this.rootEl?.ownerDocument ?? document;
		const ns = 'http://www.w3.org/2000/svg';
		const qr = encodeQrCode(text);
		const pad = 2;
		const total = qr.size + pad * 2;
		const svg = doc.createElementNS(ns, 'svg');
		svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
		svg.setAttribute('role', 'img');
		svg.setAttribute('aria-label', 'Athena.Remote Pairing QR Code');

		const bg = doc.createElementNS(ns, 'rect');
		bg.setAttribute('width', String(total));
		bg.setAttribute('height', String(total));
		bg.setAttribute('fill', '#ffffff');
		svg.appendChild(bg);

		const parts: string[] = [];
		for (let y = 0; y < qr.size; y++) {
			for (let x = 0; x < qr.size; x++) {
				if (qr.isDark(x, y)) {
					parts.push(`M${x + pad},${y + pad}h1v1h-1z`);
				}
			}
		}
		const path = doc.createElementNS(ns, 'path');
		path.setAttribute('d', parts.join(''));
		path.setAttribute('fill', '#000000');
		svg.appendChild(path);
		return svg;
	}
}

