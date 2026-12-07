/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export function getWindowsDesktopDir(homeDir = os.homedir()): string {
	const oneDriveRoots = [
		process.env.OneDrive,
		process.env.OneDriveConsumer,
		path.join(homeDir, 'OneDrive'),
	].filter((p): p is string => Boolean(p));

	for (const root of oneDriveRoots) {
		const candidate = path.join(root, 'Desktop');
		if (fs.existsSync(candidate)) {
			return candidate;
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

