/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HardwareDetector } from '../hardware/HardwareDetector.js';
import { ModelManager } from '../models/ModelManager.js';
import { ComfyUIProvider } from '../providers/local/ComfyUIProvider.js';
import { SetupValidationResult } from '../types/creative-engine.types.js';

export class SetupValidator {
	constructor(
		private readonly hardware: HardwareDetector,
		private readonly comfy: ComfyUIProvider,
		private readonly models: ModelManager,
	) {}

	public async validate(): Promise<SetupValidationResult> {
		const hw = await this.hardware.detect(true);
		const install = this.comfy.detectInstallation();
		const running = await this.comfy.isRunning();
		const extraDirs = install ? [install.modelsDir] : [];
		const installedModels = this.models.listCatalog(extraDirs).filter(m => m.installed);
		const recommended = this.models.getRecommendations(hw, extraDirs);

		const issues: string[] = [];
		const recommendations: string[] = [];

		if (!install) {
			issues.push('ComfyUI installation not found. Install ComfyUI to enable offline local generation.');
		} else if (!running) {
			issues.push(`ComfyUI found at ${install.installDir} but is not currently running.`);
		}

		if (installedModels.length === 0) {
			issues.push('No local image or video models detected.');
		}

		if (recommended.length > 0) {
			recommendations.push(
				`Recommended for your ${hw.tier}-tier hardware (${hw.gpuModel}): ${recommended.slice(0, 3).map(m => m.name).join(', ')}`,
			);
		}

		if (hw.tier === 'low') {
			recommendations.push('Use Stable Diffusion 1.5 at 512x512 for best local performance; video generation is not recommended on this hardware.');
		}

		return {
			hardwareOk: hw.totalRamMb >= 4096,
			comfyUiDetected: Boolean(install),
			comfyUiRunning: running,
			installedModelsCount: installedModels.length,
			ready: Boolean(install) && running && installedModels.length > 0,
			issues,
			recommendations,
		};
	}
}
