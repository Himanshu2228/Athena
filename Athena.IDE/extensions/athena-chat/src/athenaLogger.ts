/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

let cachedDesktopDir: string | undefined;

export function getWindowsDesktopDir(homeDir = os.homedir()): string {
	if (cachedDesktopDir && homeDir === os.homedir()) {
		return cachedDesktopDir;
	}
	if (process.platform === 'win32' && homeDir === os.homedir()) {
		try {
			const resolved = execFileSync(
				'powershell.exe',
				['-NoProfile', '-NonInteractive', '-Command', '[Environment]::GetFolderPath("Desktop")'],
				{ windowsHide: true, encoding: 'utf8', timeout: 2500 },
			).trim();
			if (resolved && fs.existsSync(resolved)) {
				cachedDesktopDir = resolved;
				return resolved;
			}
		} catch {
			// Fallback to default Home/Desktop if shell lookup fails
		}
	}
	return path.join(homeDir, 'Desktop');
}

export function getAthenaLogPath(desktopDir = getWindowsDesktopDir()): string {
	return path.join(desktopDir, 'Logs', 'athena.log');
}

export function formatLogTimestamp(date = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	const d = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
	const t = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
	return `${d}, ${t}`;
}

export function appendAthenaLog(speaker: 'User' | 'Athena', message: string, logPath = getAthenaLogPath()): void {
	const clean = message.replace(/\r?\n/g, ' \\n ').trim();
	const line = `${formatLogTimestamp()}, ${speaker}: ${clean}\n`;
	try {
		fs.mkdirSync(path.dirname(logPath), { recursive: true });
		fs.appendFileSync(logPath, line, 'utf8');
	} catch {
		// Never crash chat if Desktop Logs directory is temporarily unwritable
	}
}

