/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './athenaRemote.css';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable, DisposableResourceMap, DisposableStore } from '../../../../base/common/lifecycle.js';
import { autorunDelta, autorunIterableDelta } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../nls.js';
import { IAthenaRemoteService } from '../../../../platform/athenaRemote/common/athenaRemote.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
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
import { IChatWidgetService } from '../../chat/browser/chat.js';
import { migrateLegacyTerminalToolSpecificData } from '../../chat/common/chat.js';
import { IChatService, IChatToolInvocation, ToolConfirmKind } from '../../chat/common/chatService/chatService.js';
import { ChatAgentLocation } from '../../chat/common/constants.js';
import { IChatModel, IChatRequestNeedsInputInfo } from '../../chat/common/model/chatModel.js';
import { observeChatModelIsIdle } from '../../chat/common/model/chatModelIdle.js';
import { AthenaRemoteViewPane } from './athenaRemoteView.js';

const CONTAINER_ID = 'workbench.view.athenaRemote';

const athenaRemoteIcon = registerIcon(
	'athena-remote-view-icon',
	Codicon.deviceMobile,
	localize('athenaRemoteViewIcon', "View icon of Athena.Remote."),
);

const viewContainersRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

const container = viewContainersRegistry.registerViewContainer(
	{
		id: CONTAINER_ID,
		title: localize2('athenaRemote', "Athena.Remote"),
		icon: athenaRemoteIcon,
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
		storageId: CONTAINER_ID,
		order: 6,
		openCommandActionDescriptor: {
			id: CONTAINER_ID,
			mnemonicTitle: localize({ key: 'miViewAthenaRemote', comment: ['&& denotes a mnemonic'] }, "Athena.&&Remote"),
			order: 6,
		},
	},
	ViewContainerLocation.Sidebar,
);

const viewDescriptor: IViewDescriptor = {
	id: AthenaRemoteViewPane.ID,
	name: localize2('athenaRemoteView', "Athena.Remote"),
	containerIcon: athenaRemoteIcon,
	ctorDescriptor: new SyncDescriptor(AthenaRemoteViewPane),
	canToggleVisibility: true,
	canMoveView: true,
};

viewsRegistry.registerViews([viewDescriptor], container);

interface PendingPermission {
	readonly sessionResource: URI;
	readonly requestId: string;
}

/**
 * Bridges Athena.Remote phone prompts, agent permission confirmations,
 * and completion notifications with Athena.IDE's chat agent lifecycle.
 */
class AthenaRemoteBridgeContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.athenaRemoteBridge';

	private readonly remoteSessions = new Set<string>();
	private readonly pendingPermissions = new Map<string, PendingPermission>();
	private lastRemoteSession: URI | undefined;
	private nextRequestSeq = 1;

	constructor(
		@IAthenaRemoteService private readonly athenaRemoteService: IAthenaRemoteService,
		@IChatService private readonly chatService: IChatService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@ICommandService private readonly commandService: ICommandService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super();

		const modelTrackers = this._register(new DisposableResourceMap());
		this._register(autorunIterableDelta(
			reader => this.chatService.chatModels.read(reader),
			({ addedValues, removedValues }) => {
				for (const model of addedValues) {
					modelTrackers.set(model.sessionResource, this.trackModel(model));
				}
				for (const model of removedValues) {
					modelTrackers.deleteAndDispose(model.sessionResource);
				}
			}
		));

		this._register(this.athenaRemoteService.onDidReceivePrompt(ev => {
			void this.handleRemotePrompt(ev.prompt, ev.deviceName);
		}));

		this._register(this.athenaRemoteService.onDidReceivePermissionResponse(ev => {
			void this.handlePermissionDecision(ev.requestId, ev.action, ev.explanation);
		}));
	}

	private async handleRemotePrompt(prompt: string, deviceName: string): Promise<void> {
		try {
			if (CommandsRegistry.getCommand('athena.sendPrompt')) {
				const res = await this.commandService.executeCommand<{ ok?: boolean; summary?: string }>('athena.sendPrompt', prompt);
				if (res?.ok) {
					const excerpt = res.summary ? ` ${res.summary.slice(0, 140)}` : '';
					await this.athenaRemoteService.pushOutputReady({
						title: 'Athena.IDE',
						summary: `Work is complete according to the prompt.${excerpt}`,
					});
					return;
				}
				if (res?.summary) {
					await this.athenaRemoteService.pushOutputReady({
						title: 'Athena.IDE',
						summary: res.summary,
					});
					return;
				}
			}

			const widget = (this.lastRemoteSession ? await this.chatWidgetService.openSession(this.lastRemoteSession) : undefined)
				?? await this.chatWidgetService.revealWidget(true);

			const sessionResource = widget?.viewModel?.sessionResource;
			if (!widget || !sessionResource) {
				this.notificationService.info(`Athena.Remote prompt from ${deviceName}: ${prompt}`);
				await this.athenaRemoteService.pushOutputReady({
					title: 'Athena.IDE',
					summary: `Prompt received ("${prompt.slice(0, 80)}"), but no Chat session is available yet.`,
				});
				return;
			}

			this.lastRemoteSession = sessionResource;
			this.remoteSessions.add(sessionResource.toString());

			const result = await this.chatService.sendRequest(sessionResource, prompt, {
				...widget.getSelectedModelRequestOptions(),
				...widget.getModeRequestOptions(),
				location: ChatAgentLocation.Chat,
			});

			if (result.kind === 'rejected') {
				await this.athenaRemoteService.pushOutputReady({
					title: 'Athena.IDE',
					summary: `Unable to start agent for prompt: ${result.reason}`,
				});
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			await this.athenaRemoteService.pushOutputReady({
				title: 'Athena.IDE',
				summary: `Athena.Remote error: ${msg}`,
			});
		}
	}

	private trackModel(model: IChatModel): DisposableStore {
		const store = new DisposableStore();
		const isIdle = observeChatModelIsIdle(model);
		const watchingSince = Date.now();
		let activePermissionId: string | undefined;

		const idleScheduler = store.add(new RunOnceScheduler(() => {
			const completedAt = model.lastRequest?.response?.completionTimestamp;
			if (completedAt === undefined || completedAt < watchingSince || !isIdle.get() || model.requestNeedsInput.get()) {
				return;
			}
			if (!this.remoteSessions.has(model.sessionResource.toString())) {
				return;
			}
			void this.athenaRemoteService.pushOutputReady({
				title: 'Athena.IDE',
				summary: 'Work is complete according to the prompt.',
			});
		}, 400));

		store.add(autorunDelta(model.requestNeedsInput, ({ lastValue, newValue }) => {
			if (!lastValue && newValue) {
				const requestId = `perm-${this.nextRequestSeq++}`;
				activePermissionId = requestId;
				this.pendingPermissions.set(requestId, { sessionResource: model.sessionResource, requestId });
				const detail = this.extractPermissionDetail(model, newValue);
				void this.athenaRemoteService.pushPermissionRequired({
					requestId,
					title: newValue.title || 'Permission Required',
					detail,
				});
			} else if (lastValue && !newValue && activePermissionId) {
				this.pendingPermissions.delete(activePermissionId);
				void this.athenaRemoteService.pushPermissionResolved(activePermissionId);
				activePermissionId = undefined;
			}
		}));

		store.add(autorunDelta(isIdle, ({ lastValue, newValue }) => {
			const completedAt = model.lastRequest?.response?.completionTimestamp;
			if (lastValue === false && newValue === true && completedAt !== undefined && completedAt >= watchingSince) {
				idleScheduler.schedule();
			} else if (!newValue) {
				idleScheduler.cancel();
			}
		}));

		return store;
	}

	private extractPermissionDetail(model: IChatModel, info: IChatRequestNeedsInputInfo): string {
		const parts = model.lastRequest?.response?.response.value ?? [];
		for (const part of parts) {
			if (part.kind !== 'toolInvocation') {
				continue;
			}
			const state = part.state.get();
			if (state.type === IChatToolInvocation.StateKind.WaitingForConfirmation || state.type === IChatToolInvocation.StateKind.WaitingForPostApproval) {
				if (part.toolSpecificData?.kind === 'terminal') {
					const term = migrateLegacyTerminalToolSpecificData(part.toolSpecificData);
					const cmd = term.commandLine.userEdited ?? term.commandLine.toolEdited ?? term.commandLine.original;
					if (cmd) {
						return `Run command: ${cmd}`;
					}
				}
				return info.detail || state.confirmationMessages?.title?.toString() || 'Allow tool execution?';
			}
		}
		return info.detail || 'Agent requires confirmation to proceed.';
	}

	private async handlePermissionDecision(requestId: string, action: 'allow' | 'deny' | 'explain', explanation?: string): Promise<void> {
		const pending = this.pendingPermissions.get(requestId);
		const sessionResource = pending?.sessionResource ?? this.lastRemoteSession;
		if (!sessionResource) {
			return;
		}
		this.pendingPermissions.delete(requestId);

		const model = this.chatService.getSession(sessionResource);
		const parts = model?.lastRequest?.response?.response.value ?? [];
		for (const part of parts) {
			const state = part.kind === 'toolInvocation' ? part.state.get() : undefined;
			if (state?.type === IChatToolInvocation.StateKind.WaitingForConfirmation || state?.type === IChatToolInvocation.StateKind.WaitingForPostApproval) {
				if (action === 'allow') {
					state.confirm({ type: ToolConfirmKind.UserAction });
				} else {
					state.confirm({ type: ToolConfirmKind.Denied, source: 'user' });
				}
				break;
			}
		}

		if (action === 'explain' && explanation) {
			const widget = await this.chatWidgetService.openSession(sessionResource);
			if (widget) {
				await this.chatService.sendRequest(sessionResource, explanation, {
					...widget.getSelectedModelRequestOptions(),
					...widget.getModeRequestOptions(),
					location: ChatAgentLocation.Chat,
				});
			}
		}
	}
}

registerWorkbenchContribution2(AthenaRemoteBridgeContribution.ID, AthenaRemoteBridgeContribution, WorkbenchPhase.AfterRestored);

