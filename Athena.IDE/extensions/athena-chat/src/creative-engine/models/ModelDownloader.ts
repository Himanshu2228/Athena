/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface DownloadProgressEvent {
	downloadedBytes: number;
	totalBytes: number;
	percent: number;
}

export class ModelDownloader {
	public async download(
		url: string,
		destPath: string,
		onProgress: (evt: DownloadProgressEvent) => void,
		signal?: AbortSignal,
		expectedSha256?: string,
	): Promise<string> {
		fs.mkdirSync(path.dirname(destPath), { recursive: true });
		const partPath = `${destPath}.part`;
		let existingBytes = 0;
		if (fs.existsSync(partPath)) {
			existingBytes = fs.statSync(partPath).size;
		}

		const headers: Record<string, string> = {};
		if (existingBytes > 0) {
			headers['Range'] = `bytes=${existingBytes}-`;
		}

		const res = await fetch(url, { headers, signal });
		if (!res.ok && res.status !== 206) {
			throw new Error(`Download failed with HTTP ${res.status}: ${res.statusText}`);
		}

		const isResumed = res.status === 206 && existingBytes > 0;
		if (!isResumed) {
			existingBytes = 0;
		}

		const contentLength = Number(res.headers.get('content-length') || '0');
		const totalBytes = isResumed ? existingBytes + contentLength : contentLength;
		let downloadedBytes = existingBytes;

		const writeStream = fs.createWriteStream(partPath, { flags: isResumed ? 'a' : 'w' });
		const reader = res.body?.getReader();
		if (!reader) {
			writeStream.close();
			throw new Error('Response body is not readable.');
		}

		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				if (value) {
					writeStream.write(Buffer.from(value));
					downloadedBytes += value.byteLength;
					const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
					onProgress({ downloadedBytes, totalBytes, percent });
				}
			}
		} finally {
			await new Promise<void>(resolve => writeStream.end(() => resolve()));
		}

		if (expectedSha256) {
			const actual = await this.computeSha256(partPath);
			if (actual.toLowerCase() !== expectedSha256.toLowerCase()) {
				fs.unlinkSync(partPath);
				throw new Error(`SHA-256 mismatch: expected ${expectedSha256}, got ${actual}`);
			}
		}

		fs.renameSync(partPath, destPath);
		return destPath;
	}

	public async computeSha256(filePath: string): Promise<string> {
		return await new Promise((resolve, reject) => {
			const hash = crypto.createHash('sha256');
			const stream = fs.createReadStream(filePath);
			stream.on('data', chunk => hash.update(chunk));
			stream.on('end', () => resolve(hash.digest('hex')));
			stream.on('error', reject);
		});
	}
}
