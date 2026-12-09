/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { GenerationProvider, ProviderStatus } from '../types/creative-engine.types.js';

export class ProviderRegistry {
	private readonly providers = new Map<string, GenerationProvider>();

	public register(provider: GenerationProvider): void {
		this.providers.set(provider.id, provider);
	}

	public get(id: string): GenerationProvider | undefined {
		return this.providers.get(id);
	}

	public list(): GenerationProvider[] {
		return Array.from(this.providers.values());
	}

	public async listStatuses(): Promise<ProviderStatus[]> {
		return await Promise.all(this.list().map(p => p.checkAvailability()));
	}
}
