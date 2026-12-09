/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface SecretStorageLike {
	get(key: string): PromiseLike<string | undefined>;
	store(key: string, value: string): PromiseLike<void>;
	delete(key: string): PromiseLike<void>;
}

const KEY_PREFIX = 'athena.creativeEngine.apiKey.';

export class CredentialManager {
	private readonly memoryFallback = new Map<string, string>();

	constructor(private readonly secretStorage?: SecretStorageLike) {}

	public async setApiKey(providerId: string, apiKey: string): Promise<void> {
		const clean = apiKey.trim();
		if (!clean) {
			throw new Error('API key cannot be empty.');
		}
		const storageKey = `${KEY_PREFIX}${providerId}`;
		if (this.secretStorage) {
			await this.secretStorage.store(storageKey, clean);
		} else {
			this.memoryFallback.set(storageKey, clean);
		}
	}

	public async getApiKey(providerId: string): Promise<string | undefined> {
		const storageKey = `${KEY_PREFIX}${providerId}`;
		if (this.secretStorage) {
			return await this.secretStorage.get(storageKey);
		}
		return this.memoryFallback.get(storageKey);
	}

	public async deleteApiKey(providerId: string): Promise<void> {
		const storageKey = `${KEY_PREFIX}${providerId}`;
		if (this.secretStorage) {
			await this.secretStorage.delete(storageKey);
		} else {
			this.memoryFallback.delete(storageKey);
		}
	}

	public async hasApiKey(providerId: string): Promise<boolean> {
		const val = await this.getApiKey(providerId);
		return Boolean(val && val.trim().length > 0);
	}

	public maskKey(apiKey: string): string {
		if (apiKey.length <= 8) {
			return '****';
		}
		return `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
	}
}
