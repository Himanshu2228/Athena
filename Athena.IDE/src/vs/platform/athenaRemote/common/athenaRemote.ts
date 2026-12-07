/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';

export const IAthenaRemoteService = createDecorator<IAthenaRemoteService>('athenaRemoteService');

export interface IAthenaRemoteDevice {
	readonly deviceId: string;
	readonly deviceName: string;
	readonly pairedAt: number;
}

export interface IAthenaRemoteStatus {
	readonly running: boolean;
	readonly port: number;
	readonly connectionId: string;
	readonly pairingCode: string;
	readonly wifiUrls: readonly string[];
	readonly vpnUrls: readonly string[];
	readonly devices: readonly IAthenaRemoteDevice[];
	readonly error?: string;
}

export interface IAthenaRemoteTypingEvent {
	readonly deviceId: string;
	readonly deviceName: string;
	readonly isTyping: boolean;
	readonly draftText: string;
}

export interface IAthenaRemotePromptEvent {
	readonly deviceId: string;
	readonly deviceName: string;
	readonly prompt: string;
	readonly timestamp: number;
}

export type AthenaRemotePermissionAction = 'allow' | 'deny' | 'explain';

export interface IAthenaRemotePermissionRequest {
	readonly requestId: string;
	readonly title: string;
	readonly detail: string;
	readonly toolName?: string;
}

export interface IAthenaRemotePermissionResponse {
	readonly requestId: string;
	readonly action: AthenaRemotePermissionAction;
	readonly explanation?: string;
	readonly deviceName?: string;
}

export interface IAthenaRemoteOutputEvent {
	readonly title: string;
	readonly summary: string;
}

export interface IAthenaRemoteService {
	readonly _serviceBrand: undefined;

	readonly onDidChangeStatus: Event<IAthenaRemoteStatus>;
	readonly onDidTypingChange: Event<IAthenaRemoteTypingEvent>;
	readonly onDidReceivePrompt: Event<IAthenaRemotePromptEvent>;
	readonly onDidReceivePermissionResponse: Event<IAthenaRemotePermissionResponse>;

	getStatus(): Promise<IAthenaRemoteStatus>;
	regeneratePairingCode(): Promise<IAthenaRemoteStatus>;
	unpairDevice(deviceId: string): Promise<IAthenaRemoteStatus>;
	pushPermissionRequired(req: IAthenaRemotePermissionRequest): Promise<void>;
	pushPermissionResolved(requestId: string): Promise<void>;
	pushOutputReady(output: IAthenaRemoteOutputEvent): Promise<void>;
}

