/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './athenaMedia.css';
import './athenaMediaController.js';
import { $, addDisposableListener, append, clearNode, EventType } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../nls.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import {
	Extensions as ViewContainerExtensions,
	IViewContainersRegistry,
	IViewDescriptor,
	IViewsRegistry,
	ViewContainerLocation,
} from '../../../common/views.js';
import { IWorkbenchLayoutService } from '../../../services/layout/browser/layoutService.js';
import { IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';
import { IAthenaMediaController } from './athenaMediaController.js';
import { AthenaMediaViewPane } from './athenaMediaView.js';

const CONTAINER_ID = 'workbench.view.athenaMedia';

const athenaMediaIcon = registerIcon(
	'athena-media-view-icon',
	Codicon.playCircle,
	localize('athenaMediaViewIcon', "View icon of Music/Video Player."),
);

const viewContainersRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

const container = viewContainersRegistry.registerViewContainer(
	{
		id: CONTAINER_ID,
		title: localize2('athenaMedia', "Music/Video Player"),
		icon: athenaMediaIcon,
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
		storageId: CONTAINER_ID,
		order: 7,
		openCommandActionDescriptor: {
			id: CONTAINER_ID,
			mnemonicTitle: localize({ key: 'miViewAthenaMedia', comment: ['&& denotes a mnemonic'] }, "&&Music/Video Player"),
			order: 7,
		},
	},
	ViewContainerLocation.Sidebar,
);

const viewDescriptor: IViewDescriptor = {
	id: AthenaMediaViewPane.ID,
	name: localize2('athenaMediaView', "Music/Video Player"),
	containerIcon: athenaMediaIcon,
	ctorDescriptor: new SyncDescriptor(AthenaMediaViewPane),
	canToggleVisibility: true,
	canMoveView: true,
};

viewsRegistry.registerViews([viewDescriptor], container);

class AthenaMediaStatusAndPipContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.athenaMediaControllerUI';

	private readonly prevEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly back10Entry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly playPauseEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly fwd10Entry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly nextEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly titleEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly pipRestoreEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	private pipEl: HTMLElement | undefined;
	private pipHeaderTitle: HTMLElement | undefined;
	private pipTabsEl: HTMLElement | undefined;
	private readonly pipTabDisposables = this._register(new DisposableStore());
	private pipScreenBtn: HTMLButtonElement | undefined;
	private pipVideoEl: HTMLVideoElement | undefined;
	private pipFallbackEl: HTMLElement | undefined;
	private pipPlayBtn: HTMLButtonElement | undefined;

	constructor(
		@IAthenaMediaController private readonly controller: IAthenaMediaController,
		@IStatusbarService private readonly statusbarService: IStatusbarService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
	) {
		super();

		this._register(CommandsRegistry.registerCommand('athena.media.prev', () => void this.controller.control('prev')));
		this._register(CommandsRegistry.registerCommand('athena.media.back10', () => void this.controller.control('seekBack10')));
		this._register(CommandsRegistry.registerCommand('athena.media.playPause', () => void this.controller.control('playPause')));
		this._register(CommandsRegistry.registerCommand('athena.media.fwd10', () => void this.controller.control('seekForward10')));
		this._register(CommandsRegistry.registerCommand('athena.media.next', () => void this.controller.control('next')));
		this._register(CommandsRegistry.registerCommand('athena.media.restorePip', () => this.controller.restorePip()));

		this._register(this.controller.onDidUpdate(() => this.renderAll()));
		this.renderAll();
	}

	private renderAll(): void {
		this.renderStatusBar();
		this.renderPipOverlay();
	}

	private renderStatusBar(): void {
		const active = this.controller.getActiveSession();
		const isPlaying = active?.status === 'playing';
		const trackName = active ? active.title.slice(0, 26) + (active.title.length > 26 ? '…' : '') : 'Media';

		const setLeft = (slot: MutableDisposable<IStatusbarEntryAccessor>, id: string, name: string, text: string, tooltip: string, command: string, priority: number) => {
			slot.value = this.statusbarService.addEntry(
				{ name, text, ariaLabel: tooltip, tooltip, command },
				id, StatusbarAlignment.LEFT, priority,
			);
		};

		setLeft(this.prevEntry, 'athena.media.prev', 'Athena Media Previous', '$(chevron-left)', 'Previous video / track', 'athena.media.prev', -100);
		setLeft(this.back10Entry, 'athena.media.back10', 'Athena Media -10s', '-10s', 'Rewind 10 seconds', 'athena.media.back10', -101);
		setLeft(this.playPauseEntry, 'athena.media.playPause', 'Athena Media Play/Pause', isPlaying ? '$(debug-pause)' : '$(play)', isPlaying ? 'Pause' : 'Play', 'athena.media.playPause', -102);
		setLeft(this.fwd10Entry, 'athena.media.fwd10', 'Athena Media +10s', '+10s', 'Forward 10 seconds', 'athena.media.fwd10', -103);
		setLeft(this.nextEntry, 'athena.media.next', 'Athena Media Next', '$(chevron-right)', 'Next video / track', 'athena.media.next', -104);
		setLeft(this.titleEntry, 'athena.media.nowPlaying', 'Athena Media Now Playing', `$(music) ${trackName}`, active ? `${active.title} (${active.appName})` : 'Open Music/Video Player', CONTAINER_ID, -105);

		const pip = this.controller.pipState;
		if (pip.open && pip.minimized) {
			const shortPip = pip.title.slice(0, 22) + (pip.title.length > 22 ? '…' : '');
			setLeft(this.pipRestoreEntry, 'athena.media.restorePip', 'Restore Athena PIP', `$(device-camera-video) PIP: ${shortPip}`, 'Click to open PIP over coding screen', 'athena.media.restorePip', -110);
		} else {
			this.pipRestoreEntry.clear();
		}
	}

	private renderPipOverlay(): void {
		const pip = this.controller.pipState;
		if (!pip.open || pip.minimized) {
			if (this.pipEl) {
				this.pipEl.style.display = 'none';
			}
			return;
		}

		if (!this.pipEl) {
			const workbench = this.layoutService.mainContainer;
			const root = append(workbench, $('.athena-media-pip'));
			const header = append(root, $('.athena-media-pip-header'));
			this.pipHeaderTitle = append(header, $('.athena-media-pip-title', undefined, pip.title));
			const headerBtns = append(header, $('.athena-media-pip-actions'));

			const mkBtn = (label: string, title: string, onClick: () => void) => {
				const b = append(headerBtns, $('button.athena-media-pip-btn', { type: 'button', title }, label)) as HTMLButtonElement;
				this._register(addDisposableListener(b, EventType.CLICK, onClick));
				return b;
			};
			mkBtn('-', 'Decrease PIP size', () => this.controller.resizePip(-50));
			mkBtn('+', 'Increase PIP size', () => this.controller.resizePip(50));
			this.pipScreenBtn = mkBtn('Screen', 'Show or hide screen preview inside PIP', () => this.controller.toggleShowScreens());
			mkBtn('_', 'Minimize PIP to bottom bar', () => this.controller.minimizePip());
			mkBtn('✕', 'Close PIP', () => void this.controller.closePip());

			this.pipTabsEl = append(root, $('.athena-media-pip-tabs'));

			this.pipVideoEl = append(root, $('video.athena-media-pip-video')) as HTMLVideoElement;
			this.pipVideoEl.autoplay = true;
			this.pipVideoEl.muted = true;
			this.pipVideoEl.playsInline = true;

			this.pipFallbackEl = append(root, $('.athena-media-pip-fallback'));
			const bar = append(root, $('.athena-media-pip-bar'));
			const mkBarBtn = (label: string, title: string, onClick: () => void) => {
				const b = append(bar, $('button.athena-media-pip-btn', { type: 'button', title }, label)) as HTMLButtonElement;
				this._register(addDisposableListener(b, EventType.CLICK, onClick));
				return b;
			};
			mkBarBtn('⏮', 'Previous', () => void this.controller.control('prev'));
			mkBarBtn('-10s', 'Rewind 10s', () => void this.controller.control('seekBack10'));
			this.pipPlayBtn = mkBarBtn('⏯', 'Play / Pause', () => void this.controller.control('playPause'));
			mkBarBtn('+10s', 'Forward 10s', () => void this.controller.control('seekForward10'));
			mkBarBtn('⏭', 'Next', () => void this.controller.control('next'));

			// Drag PIP freely anywhere on screen
			this._register(addDisposableListener(header, EventType.MOUSE_DOWN, (downEv: MouseEvent) => {
				if (downEv.button !== 0 || (downEv.target as HTMLElement)?.closest('button')) {
					return;
				}
				downEv.preventDefault();
				const startX = downEv.clientX;
				const startY = downEv.clientY;
				const origX = this.controller.pipState.x;
				const origY = this.controller.pipState.y;
				const move = addDisposableListener(mainWindow, EventType.MOUSE_MOVE, (mv: MouseEvent) => {
					const nx = Math.max(8, origX + (startX - mv.clientX));
					const ny = Math.max(8, origY + (startY - mv.clientY));
					root.style.right = `${nx}px`;
					root.style.bottom = `${ny}px`;
					this.controller.setPipPosition(nx, ny);
				});
				const up = addDisposableListener(mainWindow, EventType.MOUSE_UP, () => {
					move.dispose();
					up.dispose();
				});
			}));

			this.pipEl = root;
		}

		this.pipEl.style.display = 'flex';
		this.pipEl.style.width = `${pip.width}px`;
		this.pipEl.style.right = `${pip.x}px`;
		this.pipEl.style.bottom = `${pip.y}px`;
		if (this.pipHeaderTitle) {
			this.pipHeaderTitle.textContent = pip.title;
		}

		const active = this.controller.getActiveSession();
		if (this.pipPlayBtn) {
			this.pipPlayBtn.textContent = active?.status === 'playing' ? '⏸' : '▶';
		}
		if (this.pipScreenBtn) {
			this.pipScreenBtn.textContent = this.controller.showScreens ? 'Screen: On' : 'Screen: Off';
			this.pipScreenBtn.classList.toggle('active', this.controller.showScreens);
		}

		if (this.pipTabsEl) {
			this.pipTabDisposables.clear();
			clearNode(this.pipTabsEl);
			const tabs = this.controller.mediaState.windowsAndTabs;
			this.pipTabsEl.style.display = tabs.length > 0 ? 'flex' : 'none';
			for (const wt of tabs) {
				const isCurrent = wt.title === pip.title && wt.windowSourceId === pip.sourceId;
				const chip = append(
					this.pipTabsEl,
					$(`button.athena-media-pip-tab${isCurrent ? '.active' : ''}`, { type: 'button', title: `${wt.title} (${wt.appName})` }, wt.title),
				) as HTMLButtonElement;
				this.pipTabDisposables.add(addDisposableListener(chip, EventType.CLICK, () => {
					void this.controller.openPipForTarget(wt);
				}));
			}
		}

		const stream = this.controller.activeStream;
		if (this.pipVideoEl && this.pipFallbackEl) {
			if (!this.controller.showScreens) {
				this.pipVideoEl.style.display = 'none';
				this.pipFallbackEl.style.display = 'none';
			} else if (stream) {
				if (this.pipVideoEl.srcObject !== stream) {
					this.pipVideoEl.srcObject = stream;
					void this.pipVideoEl.play().catch(() => undefined);
				}
				this.pipVideoEl.style.display = 'block';
				this.pipFallbackEl.style.display = 'none';
			} else {
				this.pipVideoEl.srcObject = null;
				this.pipVideoEl.style.display = 'none';
				this.pipFallbackEl.style.display = 'flex';
				clearNode(this.pipFallbackEl);
				if (pip.thumbnailDataUrl) {
					const thumb = append(this.pipFallbackEl, $('img.athena-media-pip-thumb', { src: pip.thumbnailDataUrl, alt: pip.title })) as HTMLImageElement;
					thumb.draggable = false;
				} else {
					this.pipFallbackEl.textContent = active ? `${active.title} (${active.appName})` : pip.title;
				}
			}
		}
	}
}

registerWorkbenchContribution2(AthenaMediaStatusAndPipContribution.ID, AthenaMediaStatusAndPipContribution, WorkbenchPhase.AfterRestored);

