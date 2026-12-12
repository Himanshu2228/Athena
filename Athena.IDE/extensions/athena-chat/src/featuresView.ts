/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';

export interface AthenaFeatureEntry {
	id: string;
	label: string;
	icon: string;
	command: string;
	pinContextKey: string;
	activeContextKey: string;
	description: string;
}

export const ATHENA_FEATURES: ReadonlyArray<AthenaFeatureEntry> = [
	{
		id: 'extensions',
		label: 'Extensions',
		icon: 'extensions',
		command: 'workbench.view.extensions',
		pinContextKey: 'athena.pin.extensions',
		activeContextKey: 'athena.active.extensions',
		description: 'VS Code Extensions Marketplace',
	},
	{
		id: 'customisation',
		label: 'Athena.Customisation',
		icon: 'sparkle',
		command: 'workbench.view.athenaCustomisations',
		pinContextKey: 'athena.pin.customisation',
		activeContextKey: 'athena.active.customisation',
		description: 'Themes, backgrounds & UI customisations',
	},
	{
		id: 'remote',
		label: 'Athena.Remote',
		icon: 'device-mobile',
		command: 'workbench.view.athenaRemote',
		pinContextKey: 'athena.pin.remote',
		activeContextKey: 'athena.active.remote',
		description: 'Mobile remote pairing & control',
	},
	{
		id: 'models',
		label: 'Athena.Models',
		icon: 'hubot',
		command: 'athena.modelsView.focus',
		pinContextKey: 'athena.pin.models',
		activeContextKey: 'athena.active.models',
		description: 'Search, download & delete Ollama models',
	},
	{
		id: 'connector',
		label: 'Athena.Connector',
		icon: 'plug',
		command: 'workbench.view.extension.athena-connector',
		pinContextKey: 'athena.pin.connector',
		activeContextKey: 'athena.active.connector',
		description: 'Connected web apps & notifications',
	},
	{
		id: 'player',
		label: 'Athena.Player',
		icon: 'play-circle',
		command: 'workbench.view.athenaMedia',
		pinContextKey: 'athena.pin.player',
		activeContextKey: 'athena.active.player',
		description: 'Music & video player',
	},
	{
		id: 'scheduler',
		label: 'Athena.Scheduler',
		icon: 'checklist',
		command: 'workbench.view.extension.athena-task-manager',
		pinContextKey: 'athena.pin.scheduler',
		activeContextKey: 'athena.active.scheduler',
		description: 'Tasks & timed reminders',
	},
];

const PINNED_FEATURES_KEY = 'athena.features.pinned';

export class FeatureTreeItem extends vscode.TreeItem {
	constructor(
		public readonly feature: AthenaFeatureEntry,
		public readonly pinned: boolean,
	) {
		super(feature.label, vscode.TreeItemCollapsibleState.None);
		this.iconPath = new vscode.ThemeIcon(feature.icon);
		this.description = pinned ? 'Pinned to Panel' : '';
		this.tooltip = `${feature.description}${pinned ? ' (Pinned to main panel)' : ''}`;
		this.contextValue = pinned ? 'athenaFeaturePinned' : 'athenaFeatureUnpinned';
		this.command = {
			command: 'athena.features.open',
			title: `Open ${feature.label}`,
			arguments: [feature.id],
		};
	}
}

export class AthenaFeaturesProvider implements vscode.TreeDataProvider<FeatureTreeItem> {
	private readonly _onDidChangeTreeData = new vscode.EventEmitter<FeatureTreeItem | undefined | void>();
	public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
	private readonly pinnedIds: Set<string>;

	constructor(private readonly context: vscode.ExtensionContext) {
		this.pinnedIds = new Set(context.globalState.get<string[]>(PINNED_FEATURES_KEY, []));
		void this.syncContexts();
	}

	private async syncContexts(): Promise<void> {
		for (const f of ATHENA_FEATURES) {
			await vscode.commands.executeCommand('setContext', f.pinContextKey, this.pinnedIds.has(f.id));
		}
	}

	public getTreeItem(element: FeatureTreeItem): vscode.TreeItem {
		return element;
	}

	public getChildren(): FeatureTreeItem[] {
		return ATHENA_FEATURES.map(f => new FeatureTreeItem(f, this.pinnedIds.has(f.id)));
	}

	public async openFeature(featureId: string): Promise<void> {
		const f = ATHENA_FEATURES.find(x => x.id === featureId);
		if (!f) return;
		await vscode.commands.executeCommand('setContext', f.activeContextKey, true);
		await vscode.commands.executeCommand(f.command);
	}

	public async setPinned(featureId: string, pinned: boolean): Promise<void> {
		const f = ATHENA_FEATURES.find(x => x.id === featureId);
		if (!f) return;
		if (pinned) this.pinnedIds.add(f.id);
		else this.pinnedIds.delete(f.id);
		await this.context.globalState.update(PINNED_FEATURES_KEY, [...this.pinnedIds]);
		await vscode.commands.executeCommand('setContext', f.pinContextKey, pinned);
		if (!pinned) {
			await vscode.commands.executeCommand('setContext', f.activeContextKey, false);
		}
		this._onDidChangeTreeData.fire();
	}
}

