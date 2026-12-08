/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { createDecorator } from '../../../platform/instantiation/common/instantiation.js';

export const IAthenaMediaService = createDecorator<IAthenaMediaService>('athenaMediaService');

export type MediaPlaybackStatus = 'playing' | 'paused' | 'stopped' | 'unknown';
export type MediaControlAction = 'playPause' | 'prev' | 'next' | 'seekBack10' | 'seekForward10' | 'selectSession';

export interface IMediaSession {
	readonly id: string;
	readonly appName: string;
	readonly title: string;
	readonly artist: string;
	readonly status: MediaPlaybackStatus;
	readonly positionSec: number;
	readonly durationSec: number;
	readonly isCurrent: boolean;
	readonly thumbnailDataUrl?: string;
}

export interface IMediaWindowTab {
	readonly id: string;
	readonly windowSourceId: string;
	readonly title: string;
	readonly appName: string;
	readonly kind: 'window' | 'browser-tab';
	readonly active: boolean;
	readonly processId?: number;
	readonly thumbnailDataUrl?: string;
}

export interface IMediaState {
	readonly sessions: readonly IMediaSession[];
	readonly windowsAndTabs: readonly IMediaWindowTab[];
	readonly activeSessionId?: string;
	readonly pipSourceId?: string;
	readonly error?: string;
}

export interface IAthenaMediaService {
	readonly _serviceBrand: undefined;

	readonly onDidChangeMediaState: Event<IMediaState>;

	getMediaState(includeThumbnails?: boolean): Promise<IMediaState>;
	controlSession(action: MediaControlAction, sessionId?: string): Promise<IMediaState>;
	selectPipSource(sourceId?: string, processId?: number, tabTitle?: string): Promise<void>;
}

