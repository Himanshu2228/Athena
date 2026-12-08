/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { $, append, getWindow } from '../../../../base/browser/dom.js';
import { FileAccess } from '../../../../base/common/network.js';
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

export class AthenaCustomisationsViewPane extends ViewPane {

	static readonly ID = 'workbench.view.athenaCustomisationsView';

	private iframe: HTMLIFrameElement | undefined;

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
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);
		const url = `${FileAccess.asBrowserUri('vs/workbench/contrib/athenaCustomisations/browser/media/ivy-host.html').toString(true)}?mode=panel`;
		const frame = $('iframe.athena-customisations-frame') as HTMLIFrameElement;
		frame.src = url;
		frame.setAttribute('title', 'Customisations');
		this.iframe = append(container, frame);

		frame.addEventListener('load', () => {
			this.syncThemeVars();
			this.notifyEditing(this.isBodyVisible());
		});
		this._register(this.themeService.onDidColorThemeChange(() => this.syncThemeVars()));
		this._register(this.onDidChangeBodyVisibility(visible => this.notifyEditing(visible)));
		this._register({ dispose: () => this.notifyEditing(false) });
		this.notifyEditing(this.isBodyVisible());
	}

	private syncThemeVars(): void {
		const docEl = this.iframe?.contentDocument?.documentElement;
		if (!docEl) {
			return;
		}
		const win = getWindow(this.iframe);
		const themeHost = win.document.querySelector('.monaco-workbench') ?? win.document.documentElement;
		const sourceStyle = getComputedStyle(themeHost);
		for (const key of [
			'--vscode-editor-background', '--vscode-sideBar-background', '--vscode-sideBarSectionHeader-background',
			'--vscode-foreground', '--vscode-descriptionForeground', '--vscode-list-hoverBackground',
			'--vscode-list-activeSelectionBackground', '--vscode-input-background', '--vscode-input-foreground',
			'--vscode-input-border', '--vscode-input-placeholderForeground', '--vscode-button-background',
			'--vscode-button-foreground', '--vscode-button-secondaryBackground', '--vscode-button-secondaryForeground',
			'--vscode-panel-border', '--vscode-focusBorder', '--vscode-textLink-foreground',
			'--vscode-scrollbarSlider-background', '--vscode-scrollbarSlider-hoverBackground', '--vscode-scrollbarSlider-activeBackground',
		]) {
			const val = sourceStyle.getPropertyValue(key).trim();
			if (val) {
				docEl.style.setProperty(key, val);
			}
		}
		docEl.style.colorScheme = this.themeService.getColorTheme().type === 'light' || this.themeService.getColorTheme().type === 'hcLight' ? 'light' : 'dark';
	}

	private notifyEditing(editing: boolean): void {
		const msg = { type: 'ivy:panelEditing', editing };
		this.iframe?.contentWindow?.postMessage(msg, '*');
		getWindow(this.iframe ?? undefined).postMessage(msg, '*');
	}

	protected override layoutBody(height: number, width: number): void {
		super.layoutBody(height, width);
		if (this.iframe) {
			this.iframe.style.height = `${height}px`;
			this.iframe.style.width = `${width}px`;
		}
	}
}

