/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type PermissionPromptFn = (message: string, detail?: string) => Promise<boolean>;

export class PermissionManager {
	private promptFn?: PermissionPromptFn;

	public setPromptHandler(fn: PermissionPromptFn): void {
		this.promptFn = fn;
	}

	public async requestCloudAuthorization(providerName: string, reason: string): Promise<boolean> {
		if (!this.promptFn) {
			return false;
		}
		return await this.promptFn(
			`Send generation request to external cloud provider "${providerName}"?`,
			`${reason} Your prompt and any attached reference media will leave localhost and may incur provider charges.`,
		);
	}

	public async requestLargeDownloadAuthorization(modelName: string, sizeMb: number, license: string): Promise<boolean> {
		if (!this.promptFn) {
			return true;
		}
		return await this.promptFn(
			`Download model "${modelName}" (~${(sizeMb / 1024).toFixed(1)} GB)?`,
			`License: ${license}. Ensure you have sufficient disk space.`,
		);
	}

	public async requestUntrustedNodeAuthorization(nodeName: string): Promise<boolean> {
		if (!this.promptFn) {
			return false;
		}
		return await this.promptFn(
			`Allow third-party ComfyUI node "${nodeName}"?`,
			'Custom nodes execute Python code locally. Only proceed if you trust the source.',
		);
	}
}
