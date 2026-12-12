/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

export interface McpServerConfig {
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	cwd?: string;
	url?: string;
	headers?: Record<string, string>;
	disabled?: boolean;
}

export interface McpConfigFile {
	mcpServers: Record<string, McpServerConfig>;
}

export interface McpToolDef {
	serverName: string;
	name: string;
	namespacedName: string;
	description: string;
	inputSchema: Record<string, unknown>;
}

export interface McpServerStatus {
	name: string;
	command: string;
	args: string[];
	cwd?: string;
	url?: string;
	disabled: boolean;
	status: 'connected' | 'error' | 'disabled';
	error?: string;
	tools: McpToolDef[];
}

export interface McpManagerLike {
	setSecretResolver?(resolver?: (secretName: string) => Promise<string | undefined> | string | undefined): void;
	syncFromConfig(config: McpConfigFile, workspaceDir?: string): Promise<McpServerStatus[]>;
	onWorkspaceChanged?(workspaceDir?: string): Promise<McpServerStatus[] | undefined>;
	waitUntilReady?(): Promise<void>;
	getStatuses(): McpServerStatus[];
	getToolCount(): number;
	getOpenAIToolsSchema(): Array<{ type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }>;
	hasTool(namespacedName: string): boolean;
	callTool(namespacedName: string, args: Record<string, unknown>): Promise<string>;
	dispose(): void;
}

export interface AthenaMcpModule {
	McpManager: new () => McpManagerLike;
	getDefaultMcpConfigPath(): string;
	getAntigravityMcpConfigPath(): string;
	loadMcpConfig(configPath?: string): McpConfigFile;
	saveMcpConfig(configPath: string, config: McpConfigFile): void;
	parseMcpConfigJson(raw: string): McpConfigFile;
}

export function loadAthenaMcpModule(): AthenaMcpModule {
	const candidates = [
		path.resolve(__dirname, '../../../../Athena.MCP/out/mcpClient.js'),
		path.resolve(__dirname, '../../../../../../Athena.MCP/out/mcpClient.js'),
		path.resolve(__dirname, '../../../Athena.MCP/out/mcpClient.js'),
	];
	for (const candidate of candidates) {
		if (fs.existsSync(candidate)) {
			// eslint-disable-next-line @typescript-eslint/no-require-imports
			return require(candidate) as AthenaMcpModule;
		}
	}
	throw new Error(`Athena.MCP runtime not found. Checked: ${candidates.join(', ')}`);
}

