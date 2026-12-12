/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

export interface DevDiagnosticsInfo {
	mode: 'Development' | 'Production';
	execPath: string;
	repoRoot: string;
	userDataPath: string;
	extensionsDir: string;
	extensionPath: string;
	mcpRuntimePath: string;
	lastExtensionBuildTime: string;
	lastMcpBuildTime: string;
}

function formatMtime(filePath: string): string {
	try {
		if (fs.existsSync(filePath)) {
			return fs.statSync(filePath).mtime.toISOString();
		}
	} catch {
		// Ignore stat errors
	}
	return 'unknown';
}

export function collectDevDiagnostics(extensionPath: string, globalStoragePath: string): DevDiagnosticsInfo {
	const isDev = process.env.VSCODE_DEV === '1' || process.env.ATHENA_DEV_MODE === '1' || process.env.NODE_ENV === 'development';
	const repoRoot = process.env.ATHENA_REPO_ROOT || path.resolve(extensionPath, '../../..');
	const mcpRuntimePath = path.resolve(extensionPath, '../../../../Athena.MCP/out/mcpClient.js');
	const extEntry = path.join(extensionPath, 'out', 'extension.js');

	return {
		mode: isDev ? 'Development' : 'Production',
		execPath: process.execPath,
		repoRoot,
		userDataPath: path.dirname(path.dirname(globalStoragePath)),
		extensionsDir: path.dirname(extensionPath),
		extensionPath,
		mcpRuntimePath: fs.existsSync(mcpRuntimePath) ? mcpRuntimePath : `${mcpRuntimePath} (not found)`,
		lastExtensionBuildTime: formatMtime(extEntry),
		lastMcpBuildTime: formatMtime(mcpRuntimePath),
	};
}
