/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HardwareProfile, ModelCompatibility, ModelInfo } from '../types/creative-engine.types.js';

export function evaluateModelCompatibility(
	model: ModelInfo,
	hw: HardwareProfile,
): ModelCompatibility {
	const warnings: string[] = [];
	const effectiveVram = hw.isUnifiedMemory ? hw.vramMb : hw.vramMb;

	if (hw.freeDiskMb > 0 && hw.freeDiskMb < model.requiredDiskMb && !model.installed) {
		return {
			modelId: model.id,
			compatible: false,
			reason: `Insufficient disk space: needs ${(model.requiredDiskMb / 1024).toFixed(1)} GB, only ${(hw.freeDiskMb / 1024).toFixed(1)} GB free.`,
			warnings,
			estimatedVramMb: model.minVramMb,
		};
	}

	if (hw.totalRamMb < model.minRamMb * 0.75) {
		return {
			modelId: model.id,
			compatible: false,
			reason: `Insufficient system RAM: needs ${(model.minRamMb / 1024).toFixed(0)} GB, detected ${(hw.totalRamMb / 1024).toFixed(0)} GB.`,
			warnings,
			estimatedVramMb: model.minVramMb,
		};
	}

	if (hw.acceleration === 'cpu') {
		if (model.kind === 'video') {
			return {
				modelId: model.id,
				compatible: false,
				reason: 'Local video generation is impractical on CPU-only hardware without GPU acceleration.',
				warnings,
				estimatedVramMb: model.minVramMb,
			};
		}
		warnings.push('Running on CPU fallback will be significantly slower than GPU.');
	} else if (effectiveVram > 0 && effectiveVram < model.minVramMb) {
		if (effectiveVram < model.minVramMb * 0.6) {
			return {
				modelId: model.id,
				compatible: false,
				reason: `Insufficient VRAM: ${model.name} requires ~${(model.minVramMb / 1024).toFixed(1)} GB VRAM, detected ${(effectiveVram / 1024).toFixed(1)} GB.`,
				warnings,
				estimatedVramMb: model.minVramMb,
			};
		}
		warnings.push(`VRAM (${(effectiveVram / 1024).toFixed(1)} GB) is below recommended ${(model.minVramMb / 1024).toFixed(1)} GB; may require low-VRAM offloading.`);
	}

	if (!model.commercialUse) {
		warnings.push(`License restriction: ${model.license} (non-commercial).`);
	}

	return {
		modelId: model.id,
		compatible: true,
		warnings,
		estimatedVramMb: model.minVramMb,
	};
}

export function recommendModelsForHardware(
	models: readonly ModelInfo[],
	hw: HardwareProfile,
): ModelInfo[] {
	return models.filter(m => evaluateModelCompatibility(m, hw).compatible);
}
