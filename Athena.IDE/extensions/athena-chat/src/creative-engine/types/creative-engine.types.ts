/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type OperatingMode = 'local' | 'cloud' | 'hybrid';
export type GenerationKind = 'image' | 'video';

export type ImageOperation =
	| 'txt2img'
	| 'img2img'
	| 'inpaint'
	| 'outpaint'
	| 'remove_bg'
	| 'upscale'
	| 'variation';

export type VideoOperation =
	| 'txt2vid'
	| 'img2vid'
	| 'vid2vid'
	| 'upscale'
	| 'frame_gen';

export type AccelerationBackend = 'cuda' | 'rocm' | 'mps' | 'directml' | 'vulkan' | 'cpu';
export type HardwareTier = 'low' | 'medium' | 'high';
export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'unknown';

export interface HardwareProfile {
	os: 'windows' | 'linux' | 'macos' | 'other';
	arch: string;
	cpuModel: string;
	cpuCores: number;
	totalRamMb: number;
	freeRamMb: number;
	gpuVendor: GpuVendor;
	gpuModel: string;
	vramMb: number;
	isUnifiedMemory: boolean;
	freeDiskMb: number;
	acceleration: AccelerationBackend;
	tier: HardwareTier;
	driverInfo?: string;
	detectedAt: string;
}

export interface ModelInfo {
	id: string;
	name: string;
	family: string;
	kind: GenerationKind;
	operations: Array<ImageOperation | VideoOperation>;
	license: string;
	commercialUse: boolean;
	licenseNotes?: string;
	downloadSizeMb: number;
	requiredDiskMb: number;
	minVramMb: number;
	minRamMb: number;
	recommendedTier: HardwareTier;
	downloadUrl: string;
	filename: string;
	sha256?: string;
	requiresAuth?: boolean;
	installed?: boolean;
	localPath?: string;
	version: string;
}

export interface ModelCompatibility {
	modelId: string;
	compatible: boolean;
	reason?: string;
	warnings: string[];
	estimatedVramMb: number;
	estimatedTimeSec?: number;
}

export interface ImageGenerationRequest {
	kind: 'image';
	operation: ImageOperation;
	prompt: string;
	negativePrompt?: string;
	modelId?: string;
	providerId?: string;
	mode?: OperatingMode;
	width: number;
	height: number;
	aspectRatio?: string;
	seed?: number;
	steps?: number;
	cfgScale?: number;
	batchSize?: number;
	sourceImagePath?: string;
	maskImagePath?: string;
	denoiseStrength?: number;
	style?: string;
	outputPath?: string;
	allowCloudFallback?: boolean;
	allowUntrustedNodes?: boolean;
}

export interface VideoGenerationRequest {
	kind: 'video';
	operation: VideoOperation;
	prompt: string;
	negativePrompt?: string;
	modelId?: string;
	providerId?: string;
	mode?: OperatingMode;
	width: number;
	height: number;
	aspectRatio?: string;
	durationSec: number;
	fps: number;
	seed?: number;
	steps?: number;
	cfgScale?: number;
	sourceImagePath?: string;
	sourceVideoPath?: string;
	outputPath?: string;
	allowCloudFallback?: boolean;
	allowUntrustedNodes?: boolean;
}

export type GenerationRequest = ImageGenerationRequest | VideoGenerationRequest;

export interface GenerationProgress {
	jobId: string;
	status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
	progress: number; // 0..100
	stage?: string;
	etaSec?: number;
	error?: string;
}

export interface GenerationResult {
	jobId: string;
	kind: GenerationKind;
	providerId: string;
	modelId: string;
	isCloud: boolean;
	outputPaths: string[];
	seed: number;
	durationMs: number;
	costUsd?: number;
	metadata: AssetMetadata;
}

export interface AssetMetadata {
	id: string;
	kind: GenerationKind;
	filePath: string;
	fileName: string;
	prompt: string;
	negativePrompt?: string;
	modelId: string;
	providerId: string;
	isCloud: boolean;
	createdAt: string;
	seed: number;
	width: number;
	height: number;
	durationSec?: number;
	fps?: number;
	sourceImagePath?: string;
	workflowSettings?: Record<string, unknown>;
}

export interface ProviderStatus {
	id: string;
	name: string;
	kind: 'local' | 'cloud';
	supportsImage: boolean;
	supportsVideo: boolean;
	available: boolean;
	reason?: string;
	endpoint?: string;
}

export interface GenerationProvider {
	readonly id: string;
	readonly name: string;
	readonly kind: 'local' | 'cloud';
	readonly supportsImage: boolean;
	readonly supportsVideo: boolean;
	checkAvailability(): Promise<ProviderStatus>;
	generateImage?(
		req: ImageGenerationRequest,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<{ files: Array<{ buffer: Buffer; ext: string }>; seed: number; costUsd?: number }>;
	generateVideo?(
		req: VideoGenerationRequest,
		onProgress: (pct: number, stage?: string) => void,
		signal: AbortSignal,
	): Promise<{ files: Array<{ buffer: Buffer; ext: string }>; seed: number; costUsd?: number }>;
}

export interface GenerationJob {
	id: string;
	request: GenerationRequest;
	priority: number;
	status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
	progress: number;
	stage?: string;
	createdAt: string;
	startedAt?: string;
	completedAt?: string;
	result?: GenerationResult;
	error?: string;
}

export interface SetupValidationResult {
	hardwareOk: boolean;
	comfyUiDetected: boolean;
	comfyUiRunning: boolean;
	installedModelsCount: number;
	ready: boolean;
	issues: string[];
	recommendations: string[];
}
