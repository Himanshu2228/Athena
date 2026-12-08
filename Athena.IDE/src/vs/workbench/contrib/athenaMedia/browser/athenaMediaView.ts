/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, clearNode, EventType } from '../../../../base/browser/dom.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { ViewPane } from '../../../browser/parts/views/viewPane.js';
import { IViewletViewOptions } from '../../../browser/parts/views/viewsViewlet.js';
import { IViewDescriptorService } from '../../../common/views.js';
import { IAthenaMediaController } from './athenaMediaController.js';

function formatDuration(sec: number): string {
	if (!Number.isFinite(sec) || sec <= 0) {
		return '0:00';
	}
	const s = Math.floor(sec);
	const m = Math.floor(s / 60);
	const rem = s % 60;
	return `${m}:${String(rem).padStart(2, '0')}`;
}

export class AthenaMediaViewPane extends ViewPane {

		static readonly ID = 'workbench.view.athenaMediaView';

	private rootEl: HTMLElement | undefined;
	private readonly viewDisposables = this._register(new DisposableStore());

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
		@IAthenaMediaController private readonly controller: IAthenaMediaController,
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

		this._register(this.controller.onDidUpdate(() => this.renderContent()));
		this._register(this.onDidChangeBodyVisibility(visible => {
			if (visible) {
				void this.controller.refresh(this.controller.showScreens);
			}
		}));
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);
		this.rootEl = append(container, $('.athena-media-root'));
		void this.controller.refresh(this.controller.showScreens);
		this.renderContent();
	}

	private makeButton(parent: HTMLElement, label: string, title: string, onClick: () => void, primary = false): void {
		const btn = append(parent, $(primary ? 'button.athena-media-btn.primary' : 'button.athena-media-btn', { type: 'button', title }, label));
		this.viewDisposables.add(addDisposableListener(btn, EventType.CLICK, onClick));
	}

	private renderContent(): void {
		if (!this.rootEl) {
			return;
		}
		this.viewDisposables.clear();
		clearNode(this.rootEl);

		const st = this.controller.mediaState;
		const active = this.controller.getActiveSession();

		// Now Playing Controller Card
		const nowCard = append(this.rootEl, $('.athena-media-card'));
		const topRow = append(nowCard, $('.athena-media-row'));
		append(topRow, $('.athena-media-label', undefined, 'Device Media Controller'));
		this.makeButton(topRow, 'Refresh', 'Scan device tabs and media sessions', () => void this.controller.refresh(this.controller.showScreens));

		if (active) {
			append(nowCard, $('.athena-media-title', undefined, active.title));
			const metaText = [active.artist, active.appName, `${formatDuration(active.positionSec)} / ${formatDuration(active.durationSec)}`].filter(Boolean).join(' · ');
			append(nowCard, $('.athena-media-sub', undefined, metaText));

			const controlsRow = append(nowCard, $('.athena-media-controls'));
			this.makeButton(controlsRow, '⏮', 'Previous video / track', () => void this.controller.control('prev', active.id));
			this.makeButton(controlsRow, '-10s', 'Back 10 seconds', () => void this.controller.control('seekBack10', active.id));
			this.makeButton(controlsRow, active.status === 'playing' ? '⏸ Pause' : '▶ Play', 'Play / Pause', () => void this.controller.control('playPause', active.id), true);
			this.makeButton(controlsRow, '+10s', 'Forward 10 seconds', () => void this.controller.control('seekForward10', active.id));
			this.makeButton(controlsRow, '⏭', 'Next video / track', () => void this.controller.control('next', active.id));

			const pipActions = append(nowCard, $('.athena-media-row'));
			this.makeButton(pipActions, 'Open Active PIP', 'Open floating Picture-in-Picture over editor', () => void this.controller.openPipFromCurrent(), true);
			if (this.controller.pipState.open) {
				this.makeButton(pipActions, '− Size', 'Decrease PIP size', () => this.controller.resizePip(-50));
				this.makeButton(pipActions, '+ Size', 'Increase PIP size', () => this.controller.resizePip(50));
			}
		} else {
			append(nowCard, $('.athena-media-sub', undefined, 'Play audio or video in any browser tab or app on your device to control it here.'));
		}

		// Detected Media Sessions (Playing + Paused)
		const sessCard = append(this.rootEl, $('.athena-media-card'));
		append(sessCard, $('.athena-media-label', undefined, `Audio / Video Sessions (${st.sessions.length})`));
		if (st.sessions.length === 0) {
			append(sessCard, $('.athena-media-sub', undefined, 'No active or paused media sessions detected yet.'));
		} else {
			for (const s of st.sessions) {
				const item = append(sessCard, $('.athena-media-item'));
				const head = append(item, $('.athena-media-row'));
				append(head, $('.athena-media-item-title', undefined, s.title));
				append(head, $(`span.athena-media-badge.${s.status === 'playing' ? 'live' : 'idle'}`, undefined, s.status === 'playing' ? 'Playing' : 'Paused'));
				append(item, $('.athena-media-sub', undefined, [s.appName, s.artist].filter(Boolean).join(' · ')));
				const btns = append(item, $('.athena-media-actions'));
				this.makeButton(btns, s.status === 'playing' ? 'Pause' : 'Play', 'Play or pause this session', () => {
					void this.controller.control('selectSession', s.id).then(() => this.controller.control('playPause', s.id));
				});
				this.makeButton(btns, 'Select', 'Set as active controller target', () => void this.controller.control('selectSession', s.id));
			}
		}

		// Open Browser Tabs & App Windows (Working & Inactive -> PIP)
		const tabsCard = append(this.rootEl, $('.athena-media-card'));
		const tabsHead = append(tabsCard, $('.athena-media-row'));
		append(tabsHead, $('.athena-media-label', undefined, `Detected Tabs & Windows (${st.windowsAndTabs.length})`));
		this.makeButton(
			tabsHead,
			this.controller.showScreens ? 'Screens: On' : 'Screens: Off',
			'Toggle live screen previews on tab cards',
			() => this.controller.toggleShowScreens(),
			this.controller.showScreens,
		);
		if (st.windowsAndTabs.length === 0) {
			append(tabsCard, $('.athena-media-sub', undefined, 'No open browser tabs or windows detected.'));
		} else {
			for (const wt of st.windowsAndTabs) {
				const item = append(tabsCard, $('.athena-media-item'));
				const head = append(item, $('.athena-media-row'));
				append(head, $('.athena-media-item-title', undefined, wt.title));
				append(head, $(`span.athena-media-badge.${wt.active ? 'live' : 'idle'}`, undefined, wt.active ? 'Active' : 'Inactive'));
				append(item, $('.athena-media-sub', undefined, `${wt.appName} · ${wt.kind === 'browser-tab' ? 'Tab' : 'Window'}`));
				if (this.controller.showScreens && wt.thumbnailDataUrl) {
					const img = append(item, $('img.athena-media-thumb', { src: wt.thumbnailDataUrl, alt: wt.title })) as HTMLImageElement;
					img.draggable = false;
				}
				const btns = append(item, $('.athena-media-actions'));
				this.makeButton(btns, 'Open PIP', 'Stream this tab/window as floating PIP over coding view', () => void this.controller.openPipForTarget(wt), true);
			}
		}
	}
}
