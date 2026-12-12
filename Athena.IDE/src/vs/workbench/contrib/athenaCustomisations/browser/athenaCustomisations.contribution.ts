/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import './athenaCustomisations.css';
import { $, addDisposableListener, EventType } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../base/common/network.js';
import { localize, localize2 } from '../../../../nls.js';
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
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { AthenaCustomisationsViewPane } from './athenaCustomisationsView.js';

const CONTAINER_ID = 'workbench.view.athenaCustomisations';

const customisationsIcon = registerIcon(
	'athena-customisations-view-icon',
	Codicon.sparkle,
	localize('athenaCustomisationsViewIcon', "View icon of the Customisations view."),
);

const viewContainersRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

const container = viewContainersRegistry.registerViewContainer(
	{
		id: CONTAINER_ID,
		title: localize2('athenaCustomisations', "Athena.Customisation"),
		icon: customisationsIcon,
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
		storageId: CONTAINER_ID,
		order: 5,
		openCommandActionDescriptor: {
			id: CONTAINER_ID,
			mnemonicTitle: localize({ key: 'miViewCustomisations', comment: ['&& denotes a mnemonic'] }, "&&Customisations"),
			order: 5,
		},
	},
	ViewContainerLocation.Sidebar,
);

const viewDescriptor: IViewDescriptor = {
	id: AthenaCustomisationsViewPane.ID,
	name: localize2('athenaCustomisationsView', "Athena.Customisation"),
	containerIcon: customisationsIcon,
	ctorDescriptor: new SyncDescriptor(AthenaCustomisationsViewPane),
	canToggleVisibility: true,
	canMoveView: true,
};

viewsRegistry.registerViews([viewDescriptor], container);

/**
 * Mounts the AnshInv.Ivy backdrop stage behind the empty editor area when active
 * and forwards pointer coordinates for interactive presets (Eyes / Hover Reveal).
 */
class AthenaBackdropStageContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.athenaBackdropStage';

	constructor(
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
	) {
		super();

		void this.layoutService.whenRestored.then(() => this.mountBackdropStage());
	}

	private mountBackdropStage(): void {
		const editorContainer = this.layoutService.getContainer(mainWindow, Parts.EDITOR_PART);
		const workbenchContainer = this.layoutService.mainContainer;
		if (!editorContainer) {
			return;
		}

		const stageFrame = $('iframe.athena-ivy-stage-frame') as HTMLIFrameElement;
		stageFrame.src = `${FileAccess.asBrowserUri('vs/workbench/contrib/athenaCustomisations/browser/media/ivy-host.html').toString(true)}?mode=stage`;
		stageFrame.setAttribute('title', 'Athena.IDE Backdrop Stage');
		editorContainer.prepend(stageFrame);

		// Restore persisted backdrop state immediately on startup.
		try {
			const raw = mainWindow.localStorage.getItem('athena.ivy.state.v1');
			if (raw) {
				const parsed = JSON.parse(raw) as { backdrop?: { kind?: string }; isMusicBarEnabled?: boolean };
				const active = Boolean((parsed.backdrop?.kind && parsed.backdrop.kind !== 'minimal-black') || parsed.isMusicBarEnabled);
				workbenchContainer.classList.toggle('athena-backdrop-active', active);
			}
		} catch {
			// Ignore localStorage parse errors
		}

		this._register(addDisposableListener(mainWindow, 'message', (e: MessageEvent) => {
			if (e.data?.type === 'ivy:stageActive') {
				workbenchContainer.classList.toggle('athena-backdrop-active', Boolean(e.data.active));
			} else if (e.data?.type === 'ivy:panelEditing') {
				const editing = Boolean(e.data.editing);
				workbenchContainer.classList.toggle('athena-customisations-editing', editing);
				stageFrame.contentWindow?.postMessage({ type: 'ivy:panelEditing', editing }, '*');
			}
		}));

		// Allow hand-dragging the previewed design ONLY while choosing in the Customisations tab.
		this._register(addDisposableListener(editorContainer, EventType.MOUSE_DOWN, (downEv: MouseEvent) => {
			if (
				downEv.button !== 0 ||
				!workbenchContainer.classList.contains('athena-customisations-editing') ||
				!workbenchContainer.classList.contains('athena-backdrop-active')
			) {
				return;
			}
			const target = downEv.target as HTMLElement | null;
			const wrapper = target?.closest('.editor-group-watermark-wrapper');
			if (!wrapper || target?.closest('.athena-front-panel, button, input, a')) {
				return;
			}
			wrapper.classList.add('ivy-hand-dragging');
			let lastX = downEv.clientX;
			let lastY = downEv.clientY;
			const move = addDisposableListener(mainWindow, EventType.MOUSE_MOVE, (moveEv: MouseEvent) => {
				const dxPx = moveEv.clientX - lastX;
				const dyPx = moveEv.clientY - lastY;
				lastX = moveEv.clientX;
				lastY = moveEv.clientY;
				if (dxPx !== 0 || dyPx !== 0) {
					stageFrame.contentWindow?.postMessage({ type: 'ivy:transform', dxPx, dyPx }, '*');
				}
			});
			const up = addDisposableListener(mainWindow, EventType.MOUSE_UP, () => {
				wrapper.classList.remove('ivy-hand-dragging');
				move.dispose();
				up.dispose();
			});
		}));

		this._register(addDisposableListener(mainWindow, EventType.MOUSE_MOVE, (e: MouseEvent) => {
			if (!workbenchContainer.classList.contains('athena-backdrop-active') || !stageFrame.contentWindow) {
				return;
			}
			const rect = stageFrame.getBoundingClientRect();
			stageFrame.contentWindow.postMessage({
				type: 'ivy:pointermove',
				clientX: e.clientX - rect.left,
				clientY: e.clientY - rect.top,
			}, '*');
		}));

		this._register(addDisposableListener(mainWindow, EventType.MOUSE_LEAVE, () => {
			stageFrame.contentWindow?.postMessage({ type: 'ivy:pointerleave' }, '*');
		}));
	}
}

registerWorkbenchContribution2(AthenaBackdropStageContribution.ID, AthenaBackdropStageContribution, WorkbenchPhase.BlockRestore);

