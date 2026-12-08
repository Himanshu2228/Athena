/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { IAthenaMediaService, IMediaSession, IMediaState, IMediaWindowTab, MediaControlAction } from '../../../../platform/athenaMedia/common/athenaMedia.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const IAthenaMediaController = createDecorator<IAthenaMediaController>('athenaMediaController');

export interface IPipState {
	readonly open: boolean;
	readonly minimized: boolean;
	readonly width: number;
	readonly x: number;
	readonly y: number;
	readonly title: string;
	readonly sourceId?: string;
	readonly thumbnailDataUrl?: string;
}

export interface IAthenaMediaController {
	readonly _serviceBrand: undefined;

	readonly onDidUpdate: Event<void>;
	readonly mediaState: IMediaState;
	readonly pipState: IPipState;
	readonly activeStream: MediaStream | undefined;
	readonly showScreens: boolean;

	getActiveSession(): IMediaSession | undefined;
	toggleShowScreens(): void;
	refresh(includeThumbnails?: boolean): Promise<void>;
	control(action: MediaControlAction, sessionId?: string): Promise<void>;
	openPipForTarget(target: Pick<IMediaWindowTab, 'windowSourceId' | 'title' | 'processId' | 'kind' | 'thumbnailDataUrl'>): Promise<void>;
	openPipFromCurrent(): Promise<void>;
	resizePip(deltaPx: number): void;
	setPipPosition(x: number, y: number): void;
	minimizePip(): void;
	restorePip(): void;
	closePip(): Promise<void>;
}

export class AthenaMediaController extends Disposable implements IAthenaMediaController {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidUpdate = this._register(new Emitter<void>());
	readonly onDidUpdate = this._onDidUpdate.event;

	private _mediaState: IMediaState = { sessions: [], windowsAndTabs: [] };
	private _pipState: IPipState = { open: false, minimized: false, width: 320, x: 24, y: 24, title: 'PIP' };
	private _activeStream: MediaStream | undefined;
	private _showScreens = true;
	private refreshing = false;

	get mediaState(): IMediaState { return this._mediaState; }
	get pipState(): IPipState { return this._pipState; }
	get activeStream(): MediaStream | undefined { return this._activeStream; }
	get showScreens(): boolean { return this._showScreens; }

	constructor(
		@IAthenaMediaService private readonly mediaService: IAthenaMediaService,
	) {
		super();

		this._register(this.mediaService.onDidChangeMediaState(next => {
			this._mediaState = {
				...next,
				windowsAndTabs: next.windowsAndTabs.length > 0 ? next.windowsAndTabs : this._mediaState.windowsAndTabs,
			};
			this._onDidUpdate.fire();
		}));

		const timer = mainWindow.setInterval(() => {
			void this.refresh(this._showScreens);
		}, 3500);
		this._register({ dispose: () => mainWindow.clearInterval(timer) });
		void this.refresh(this._showScreens);
	}

	toggleShowScreens(): void {
		this._showScreens = !this._showScreens;
		this._onDidUpdate.fire();
		if (this._showScreens) {
			void this.refresh(true);
		}
	}

	getActiveSession(): IMediaSession | undefined {
		const id = this._mediaState.activeSessionId;
		return this._mediaState.sessions.find(s => s.id === id)
			?? this._mediaState.sessions.find(s => s.isCurrent)
			?? this._mediaState.sessions.find(s => s.status === 'playing')
			?? this._mediaState.sessions[0];
	}

	async refresh(includeThumbnails = false): Promise<void> {
		if (this.refreshing) {
			return;
		}
		this.refreshing = true;
		try {
			this._mediaState = await this.mediaService.getMediaState(includeThumbnails);
			this._onDidUpdate.fire();
		} catch {
			// Ignore transient polling failures
		} finally {
			this.refreshing = false;
		}
	}

	async control(action: MediaControlAction, sessionId?: string): Promise<void> {
		try {
			const next = await this.mediaService.controlSession(action, sessionId);
			this._mediaState = {
				...next,
				windowsAndTabs: next.windowsAndTabs.length > 0 ? next.windowsAndTabs : this._mediaState.windowsAndTabs,
			};
			this._onDidUpdate.fire();
		} catch {
			// Ignore transient SMTC command errors
		}
	}

	async openPipForTarget(target: Pick<IMediaWindowTab, 'windowSourceId' | 'title' | 'processId' | 'kind' | 'thumbnailDataUrl'>): Promise<void> {
		await this.stopStream();
		await this.mediaService.selectPipSource(
			target.windowSourceId,
			target.kind === 'browser-tab' ? target.processId : undefined,
			target.kind === 'browser-tab' ? target.title : undefined,
		);

		try {
			this._activeStream = await mainWindow.navigator.mediaDevices.getDisplayMedia({
				video: true,
				audio: false,
			});
			for (const track of this._activeStream.getVideoTracks()) {
				track.addEventListener('ended', () => {
					if (this._pipState.open) {
						void this.closePip();
					}
				}, { once: true });
			}
		} catch {
			this._activeStream = undefined;
		}

		this._pipState = {
			...this._pipState,
			open: true,
			minimized: false,
			title: target.title || 'PIP',
			sourceId: target.windowSourceId,
			thumbnailDataUrl: target.thumbnailDataUrl,
		};
		this._onDidUpdate.fire();
	}

	async openPipFromCurrent(): Promise<void> {
		const sess = this.getActiveSession();
		await this.refresh(true);
		const match = (sess && this._mediaState.windowsAndTabs.find(w =>
			w.title.toLowerCase().includes(sess.title.toLowerCase()) ||
			w.title.toLowerCase().includes(sess.appName.toLowerCase())
		)) ?? this._mediaState.windowsAndTabs.find(w => w.active) ?? this._mediaState.windowsAndTabs[0];

		if (match) {
			await this.openPipForTarget(match);
			return;
		}
		this._pipState = {
			...this._pipState,
			open: true,
			minimized: false,
			title: sess?.title ?? 'Media Player',
			thumbnailDataUrl: sess?.thumbnailDataUrl,
		};
		this._onDidUpdate.fire();
	}

	resizePip(deltaPx: number): void {
		const width = Math.max(220, Math.min(680, Math.round(this._pipState.width + deltaPx)));
		if (width !== this._pipState.width) {
			this._pipState = { ...this._pipState, width };
			this._onDidUpdate.fire();
		}
	}

	setPipPosition(x: number, y: number): void {
		this._pipState = { ...this._pipState, x, y };
	}

	minimizePip(): void {
		if (!this._pipState.open) {
			return;
		}
		this._pipState = { ...this._pipState, minimized: true };
		this._onDidUpdate.fire();
	}

	restorePip(): void {
		if (!this._pipState.open) {
			return;
		}
		this._pipState = { ...this._pipState, minimized: false };
		this._onDidUpdate.fire();
	}

	async closePip(): Promise<void> {
		await this.stopStream();
		await this.mediaService.selectPipSource(undefined);
		this._pipState = { ...this._pipState, open: false, minimized: false, sourceId: undefined };
		this._onDidUpdate.fire();
	}

	private async stopStream(): Promise<void> {
		if (this._activeStream) {
			for (const track of this._activeStream.getTracks()) {
				track.stop();
			}
			this._activeStream = undefined;
		}
	}

	override dispose(): void {
		void this.stopStream();
		super.dispose();
	}
}

registerSingleton(IAthenaMediaController, AthenaMediaController, InstantiationType.Eager);

