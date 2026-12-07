/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, clearNode, EventType, getWindow, h } from '../../../../base/browser/dom.js';
import { BaseActionViewItem } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { renderIcon } from '../../../../base/browser/ui/iconLabel/iconLabels.js';
import { KeybindingLabel } from '../../../../base/browser/ui/keybindingLabel/keybindingLabel.js';
import { IAction } from '../../../../base/common/actions.js';
import { coalesce } from '../../../../base/common/arrays.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { StandardKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { ResolvedKeybinding } from '../../../../base/common/keybindings.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { isMacintosh, isWeb, OS } from '../../../../base/common/platform.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize } from '../../../../nls.js';
import { MenuId } from '../../../../platform/actions/common/actions.js';
import { HiddenItemStrategy, MenuWorkbenchToolBar } from '../../../../platform/actions/browser/toolbar.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr, ContextKeyExpression, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget, WillSaveStateReason } from '../../../../platform/storage/common/storage.js';
import { defaultKeybindingLabelStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../platform/workspace/common/workspace.js';

interface WatermarkEntry {
	readonly id: string;
	readonly text: string;
	readonly icon: ThemeIcon;
	readonly when?: {
		native?: ContextKeyExpression;
		web?: ContextKeyExpression;
	};
}

const showChatContextKey = ContextKeyExpr.and(ContextKeyExpr.equals('chatSetupHidden', false), ContextKeyExpr.equals('chatSetupDisabledInWorkspace', false));

const openChat: WatermarkEntry = {
	text: localize('watermark.openChat', "Open Chat"), id: 'workbench.action.chat.open',
	icon: registerIcon('watermark-chat', Codicon.chatSparkle, localize('watermark.chatIcon', "Icon for opening chat in the editor watermark.")),
	when: { native: showChatContextKey, web: showChatContextKey }
};
const showCommands: WatermarkEntry = {
	text: localize('watermark.showCommands', "Show All Commands"), id: 'workbench.action.showCommands',
	icon: registerIcon('watermark-commands', Codicon.listSelection, localize('watermark.commandsIcon', "Icon for showing all commands in the editor watermark."))
};
const gotoFile: WatermarkEntry = {
	text: localize('watermark.quickAccess', "Go to File"), id: 'workbench.action.quickOpen',
	icon: registerIcon('watermark-quick-open', Codicon.goToFile, localize('watermark.quickOpenIcon', "Icon for going to a file in the editor watermark."))
};
const openFile: WatermarkEntry = {
	text: localize('watermark.openFile', "Open File"), id: 'workbench.action.files.openFile',
	icon: registerIcon('watermark-open-file', Codicon.goToFile, localize('watermark.openFileIcon', "Icon for opening a file in the editor watermark."))
};
const openFolder: WatermarkEntry = {
	text: localize('watermark.openFolder', "Open Folder"), id: 'workbench.action.files.openFolder',
	icon: registerIcon('watermark-open-folder', Codicon.folderOpened, localize('watermark.openFolderIcon', "Icon for opening a folder in the editor watermark."))
};
const openFileOrFolder: WatermarkEntry = {
	text: localize('watermark.openFileFolder', "Open File or Folder"), id: 'workbench.action.files.openFileFolder',
	icon: registerIcon('watermark-open-file-folder', Codicon.folderOpened, localize('watermark.openFileFolderIcon', "Icon for opening a file or folder in the editor watermark."))
};
const openRecent: WatermarkEntry = {
	text: localize('watermark.openRecent', "Open Recent"), id: 'workbench.action.openRecent',
	icon: registerIcon('watermark-open-recent', Codicon.history, localize('watermark.openRecentIcon', "Icon for opening a recent workspace in the editor watermark."))
};
const newUntitledFile: WatermarkEntry = {
	text: localize('watermark.newUntitledFile', "New Untitled Text File"), id: 'workbench.action.files.newUntitledFile',
	icon: registerIcon('watermark-new-file', Codicon.newFile, localize('watermark.newFileIcon', "Icon for creating a file in the editor watermark."))
};
const findInFiles: WatermarkEntry = {
	text: localize('watermark.findInFiles', "Find in Files"), id: 'workbench.action.findInFiles',
	icon: registerIcon('watermark-find-in-files', Codicon.search, localize('watermark.findInFilesIcon', "Icon for finding in files in the editor watermark."))
};
const toggleTerminal: WatermarkEntry = {
	text: localize({ key: 'watermark.toggleTerminal', comment: ['toggle is a verb here'] }, "Toggle Terminal"), id: 'workbench.action.terminal.toggleTerminal',
	icon: registerIcon('watermark-terminal', Codicon.terminal, localize('watermark.terminalIcon', "Icon for toggling the terminal in the editor watermark.")),
	when: { web: ContextKeyExpr.equals('terminalProcessSupported', true) }
};
const startDebugging: WatermarkEntry = {
	text: localize('watermark.startDebugging', "Start Debugging"), id: 'workbench.action.debug.start',
	icon: registerIcon('watermark-debug', Codicon.run, localize('watermark.debugIcon', "Icon for starting debugging in the editor watermark.")),
	when: { web: ContextKeyExpr.equals('terminalProcessSupported', true) }
};
const openSettings: WatermarkEntry = {
	text: localize('watermark.openSettings', "Open Settings"), id: 'workbench.action.openSettings',
	icon: registerIcon('watermark-settings', Codicon.settings, localize('watermark.settingsIcon', "Icon for opening settings in the editor watermark."))
};

const baseEntries: WatermarkEntry[] = [
	openChat,
	showCommands,
];

const emptyWindowEntries: WatermarkEntry[] = coalesce([
	...baseEntries,
	openRecent,
	...(isMacintosh && !isWeb ? [openFileOrFolder] : [openFile, openFolder]),
	isMacintosh && !isWeb ? newUntitledFile : undefined, // fill in one more on macOS to get to 5 entries
]);

const workspaceEntries: WatermarkEntry[] = [
	...baseEntries,
];

const otherEntries: WatermarkEntry[] = [
	gotoFile,
	findInFiles,
	startDebugging,
	toggleTerminal,
	openSettings,
];

const allEntries: WatermarkEntry[] = [...new Set([...emptyWindowEntries, ...workspaceEntries, ...otherEntries])];

function getWhen(entry: WatermarkEntry): ContextKeyExpression | undefined {
	return isWeb ? entry.when?.web : entry.when?.native;
}

const whenKeys = new Set(allEntries.flatMap(entry => getWhen(entry)?.keys() ?? []));

export class EditorGroupWatermark extends Disposable {

	private static readonly CACHED_WHEN = 'editorGroupWatermark.whenConditions';
	private static readonly SETTINGS_KEY = 'workbench.tips.enabled';

	private readonly cachedWhen: { [when: string]: boolean };
	private readonly renderedWhenResults = new Map<string, boolean>();

	private readonly shortcuts: HTMLElement;
	private readonly toolbarContainer: HTMLElement;
	private readonly transientDisposables = this._register(new DisposableStore());

	private enabled = false;
	private workbenchState: WorkbenchState;

	constructor(
		container: HTMLElement,
		@IKeybindingService _keybindingService: IKeybindingService,
		@IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IStorageService private readonly storageService: IStorageService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ICommandService private readonly commandService: ICommandService,
		@INotificationService _notificationService: INotificationService
	) {
		super();

		this.cachedWhen = this.storageService.getObject(EditorGroupWatermark.CACHED_WHEN, StorageScope.PROFILE, Object.create(null));
		this.workbenchState = this.contextService.getWorkbenchState();

		const elements = h('.editor-group-watermark-wrapper', [
			h('.editor-group-watermark-toolbar-container@toolbarContainer'),
			h('.editor-group-watermark', [
				h('.watermark-container', [
					h('.shortcuts@shortcuts'),
				])
			])
		]);

		append(container, elements.root);
		this.shortcuts = elements.shortcuts;
		this.toolbarContainer = elements.toolbarContainer;

		this._register(this.instantiationService.createInstance(MenuWorkbenchToolBar, this.toolbarContainer, MenuId.EditorGroupWatermarkToolbar, {
			hiddenItemStrategy: HiddenItemStrategy.NoHide,
			highlightToggledItems: true,
			menuOptions: { shouldForwardArgs: true }
		}));

		this.registerListeners();

		this.render();
	}

	private registerListeners(): void {
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (
				e.affectsConfiguration(EditorGroupWatermark.SETTINGS_KEY) &&
				this.enabled !== this.configurationService.getValue<boolean>(EditorGroupWatermark.SETTINGS_KEY)
			) {
				this.render();
			}
		}));

		this._register(this.contextService.onDidChangeWorkbenchState(workbenchState => {
			if (this.workbenchState !== workbenchState) {
				this.workbenchState = workbenchState;
				this.render();
			}
		}));

		this._register(this.contextKeyService.onDidChangeContext(e => {
			if (!e.affectsSome(whenKeys)) {
				return;
			}

			let visibilityChanged = false;
			for (const entry of allEntries) {
				const when = getWhen(entry);
				if (when && e.affectsSome(new Set(when.keys()))) {
					// Once a condition changes, the live value replaces the result cached from the previous session
					const matches = this.contextKeyService.contextMatchesRules(when);
					this.cachedWhen[entry.id] = matches;
					if (this.renderedWhenResults.has(entry.id) && this.renderedWhenResults.get(entry.id) !== matches) {
						visibilityChanged = true;
					}
				}
			}

			if (visibilityChanged) {
				this.render();
			}
		}));

		this._register(this.storageService.onWillSaveState(e => {
			if (e.reason === WillSaveStateReason.SHUTDOWN) {
				for (const entry of allEntries) {
					const when = getWhen(entry);
					if (when) {
						this.cachedWhen[entry.id] = this.contextKeyService.contextMatchesRules(when);
					}
				}

				this.storageService.store(EditorGroupWatermark.CACHED_WHEN, JSON.stringify(this.cachedWhen), StorageScope.PROFILE, StorageTarget.MACHINE);
			}
		}));
	}

	private static readonly LAYOUT_KEY = 'athena.front.layout.v1';

	private loadLayout(): { panelX: number; panelY: number; minimized: boolean; logoX: number; logoY: number } {
		const defaults = { panelX: 0, panelY: 0, minimized: false, logoX: 0, logoY: -12 };
		try {
			const raw = getWindow(this.shortcuts).localStorage.getItem(EditorGroupWatermark.LAYOUT_KEY);
			if (!raw) {
				return defaults;
			}
			const parsed = JSON.parse(raw) as Partial<typeof defaults>;
			return {
				panelX: typeof parsed.panelX === 'number' ? parsed.panelX : defaults.panelX,
				panelY: typeof parsed.panelY === 'number' ? parsed.panelY : defaults.panelY,
				minimized: Boolean(parsed.minimized),
				logoX: typeof parsed.logoX === 'number' ? parsed.logoX : defaults.logoX,
				logoY: typeof parsed.logoY === 'number' ? parsed.logoY : defaults.logoY,
			};
		} catch {
			return defaults;
		}
	}

	private saveLayout(layout: { panelX: number; panelY: number; minimized: boolean; logoX: number; logoY: number }): void {
		try {
			getWindow(this.shortcuts).localStorage.setItem(EditorGroupWatermark.LAYOUT_KEY, JSON.stringify(layout));
		} catch {
			// Ignore storage errors
		}
	}

	private attachDrag(
		target: HTMLElement,
		handle: HTMLElement,
		getPos: () => { x: number; y: number },
		setPos: (x: number, y: number) => void,
	): void {
		const apply = (x: number, y: number) => {
			target.style.transform = `translate(${x}px, ${y}px)`;
		};
		const init = getPos();
		apply(init.x, init.y);

		this.transientDisposables.add(addDisposableListener(handle, EventType.MOUSE_DOWN, (downEv: MouseEvent) => {
			if (downEv.button !== 0 || (downEv.target as HTMLElement)?.closest('button, input, a')) {
				return;
			}
			downEv.preventDefault();
			downEv.stopPropagation();
			const startX = downEv.clientX;
			const startY = downEv.clientY;
			const origin = getPos();
			const win = getWindow(target);

			const moveListener = addDisposableListener(win, EventType.MOUSE_MOVE, (moveEv: MouseEvent) => {
				const nx = Math.round(origin.x + (moveEv.clientX - startX));
				const ny = Math.round(origin.y + (moveEv.clientY - startY));
				apply(nx, ny);
				setPos(nx, ny);
			});
			const upListener = addDisposableListener(win, EventType.MOUSE_UP, () => {
				moveListener.dispose();
				upListener.dispose();
			});
			this.transientDisposables.add(moveListener);
			this.transientDisposables.add(upListener);
		}));
	}

	private render(): void {
		this.enabled = this.configurationService.getValue<boolean>(EditorGroupWatermark.SETTINGS_KEY);

		clearNode(this.shortcuts);
		this.transientDisposables.clear();
		this.renderedWhenResults.clear();

		const layout = this.loadLayout();
		const win = getWindow(this.shortcuts);

		const logoPlaceholder = append(this.shortcuts, $('.athena-logo-placeholder', {
			title: localize('athena.logo.dragHint', "Logo placeholder (drag to move)"),
		}, localize('athena.logo.placeholder', "LOGO")));
		this.attachDrag(
			logoPlaceholder,
			logoPlaceholder,
			() => ({ x: layout.logoX, y: layout.logoY }),
			(x, y) => { layout.logoX = x; layout.logoY = y; this.saveLayout(layout); }
		);

		const panel = append(this.shortcuts, $('.athena-front-panel'));
		panel.classList.toggle('minimized', layout.minimized);

		const header = append(panel, $('.athena-front-header', {
			title: localize('athena.front.dragHint', "Drag to move panel"),
		}));
		append(header, $('span.athena-front-grip', undefined, '⋮⋮'));
		const minBtn = append(header, $('button.athena-front-min-btn', {
			type: 'button',
			title: layout.minimized ? localize('athena.front.restore', "Restore panel") : localize('athena.front.minimize', "Minimize panel"),
		}, layout.minimized ? '+' : '-'));

		this.transientDisposables.add(addDisposableListener(minBtn, EventType.CLICK, () => {
			layout.minimized = !layout.minimized;
			panel.classList.toggle('minimized', layout.minimized);
			minBtn.textContent = layout.minimized ? '+' : '-';
			minBtn.title = layout.minimized ? localize('athena.front.restore', "Restore panel") : localize('athena.front.minimize', "Minimize panel");
			this.saveLayout(layout);
		}));

		this.attachDrag(
			panel,
			header,
			() => ({ x: layout.panelX, y: layout.panelY }),
			(x, y) => { layout.panelX = x; layout.panelY = y; this.saveLayout(layout); }
		);

		const body = append(panel, $('.athena-front-body'));
		const row = append(body, $('.athena-front-row'));

		const openFolderBtn = append(row, $('button.athena-front-btn', { type: 'button' }, localize('athena.front.openFolder', "Open Folder")));
		this.transientDisposables.add(addDisposableListener(openFolderBtn, EventType.CLICK, () => {
			void this.commandService.executeCommand('workbench.action.files.openFolder');
		}));

		const cloneRepoBtn = append(row, $('button.athena-front-btn', { type: 'button' }, localize('athena.front.cloneRepo', "Clone Repository")));
		this.transientDisposables.add(addDisposableListener(cloneRepoBtn, EventType.CLICK, () => {
			void this.commandService.executeCommand('git.clone');
		}));

		const remoteBtn = append(body, $('button.athena-front-btn.full', { type: 'button' }, localize('athena.front.connectRemote', "Connect to Athena.Remote")));
		this.transientDisposables.add(addDisposableListener(remoteBtn, EventType.CLICK, () => {
			void this.commandService.executeCommand('workbench.view.athenaRemote');
		}));

		const chatRow = append(body, $('.athena-front-chat'));
		const chatInput = append(chatRow, $('input.athena-front-input', {
			type: 'text',
			placeholder: localize('athena.front.chatPlaceholder', "Ask Athena (local models)..."),
			'aria-label': localize('athena.front.chatAria', "Ask Athena"),
		})) as HTMLInputElement;
		const askBtn = append(chatRow, $('button.athena-front-btn.ask', { type: 'button' }, localize('athena.front.ask', "Ask")));

		const submitPrompt = () => {
			const prompt = chatInput.value.trim();
			if (!prompt) {
				void this.commandService.executeCommand('athena.openChat');
				return;
			}
			chatInput.value = '';
			void this.commandService.executeCommand('athena.sendPrompt', prompt);
		};

		this.transientDisposables.add(addDisposableListener(askBtn, EventType.CLICK, submitPrompt));
		this.transientDisposables.add(addDisposableListener(chatInput, EventType.KEY_DOWN, (e: KeyboardEvent) => {
			const ev = new StandardKeyboardEvent(e);
			if (ev.keyCode === KeyCode.Enter) {
				e.preventDefault();
				submitPrompt();
			}
		}));

		// Quick design resize/autofit controls on the empty landing area when a design is active.
		const backdropBar = append(this.shortcuts, $('.athena-backdrop-controls'));
		const decBtn = append(backdropBar, $('button.athena-front-btn.compact', {
			type: 'button',
			title: localize('athena.backdrop.shrink', "Decrease design size"),
		}, '-'));
		const fitBtn = append(backdropBar, $('button.athena-front-btn.compact', {
			type: 'button',
			title: localize('athena.backdrop.fit', "Autofit design to screen"),
		}, localize('athena.backdrop.fitLabel', "Fit")));
		const incBtn = append(backdropBar, $('button.athena-front-btn.compact', {
			type: 'button',
			title: localize('athena.backdrop.grow', "Increase design size"),
		}, '+'));

		this.transientDisposables.add(addDisposableListener(decBtn, EventType.CLICK, () => {
			win.postMessage({ type: 'ivy:backdropControl', scaleDelta: -10 }, '*');
		}));
		this.transientDisposables.add(addDisposableListener(incBtn, EventType.CLICK, () => {
			win.postMessage({ type: 'ivy:backdropControl', scaleDelta: 10 }, '*');
		}));
		this.transientDisposables.add(addDisposableListener(fitBtn, EventType.CLICK, () => {
			win.postMessage({ type: 'ivy:backdropControl', reset: true }, '*');
		}));
	}
}

/**
 * A row of the editor group watermark: icon, label and keybinding. Also used by the empty editor hint.
 */
export class WatermarkActionViewItem extends BaseActionViewItem {

	constructor(
		action: IAction,
		private readonly icon: ThemeIcon,
		private readonly keybinding: ResolvedKeybinding | undefined,
		@IHoverService private readonly hoverService: IHoverService,
	) {
		super(undefined, action);
	}

	override render(container: HTMLElement): void {
		const row = append(container, $('a.action-label.watermark-entry'));
		super.render(row);
		row.setAttribute('role', 'button');
		const keybindingAriaLabel = this.keybinding?.getAriaLabel();
		row.setAttribute('aria-label', keybindingAriaLabel ? localize('watermark.shortcutAriaLabel', "{0} ({1})", this._action.label, keybindingAriaLabel) : this._action.label);

		const icon = append(row, renderIcon(this.icon));
		icon.classList.add('watermark-icon');
		icon.setAttribute('aria-hidden', 'true');
		append(row, $('span.watermark-label')).textContent = this._action.label;
		if (this.keybinding) {
			this._register(new KeybindingLabel(append(row, $('span.watermark-keybinding')), OS, defaultKeybindingLabelStyles)).set(this.keybinding);
		}
		this._register(this.hoverService.setupDelayedHover(row, { content: this._action.label }));
	}
}
