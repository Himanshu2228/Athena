/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { exec } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import { promisify } from 'util';
import {
	AccelerationBackend,
	GpuVendor,
	HardwareProfile,
	HardwareTier,
} from '../types/creative-engine.types.js';

const execAsync = promisify(exec);

export class HardwareDetector {
	private cachedProfile?: HardwareProfile;

	public async detect(forceRefresh = false): Promise<HardwareProfile> {
		if (this.cachedProfile && !forceRefresh) {
			return this.cachedProfile;
		}

		const platform = process.platform;
		const osName: HardwareProfile['os'] =
			platform === 'win32' ? 'windows' : platform === 'linux' ? 'linux' : platform === 'darwin' ? 'macos' : 'other';
		const cpus = os.cpus();
		const cpuModel = cpus[0]?.model?.trim() || 'Unknown CPU';
		const cpuCores = cpus.length || 1;
		const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
		const freeRamMb = Math.round(os.freemem() / (1024 * 1024));
		const freeDiskMb = this.detectFreeDiskMb();

		let gpuVendor: GpuVendor = 'unknown';
		let gpuModel = 'Integrated / Unknown';
		let vramMb = 0;
		let isUnifiedMemory = false;
		let acceleration: AccelerationBackend = 'cpu';
		let driverInfo: string | undefined;

		if (osName === 'macos' && process.arch === 'arm64') {
			gpuVendor = 'apple';
			gpuModel = cpuModel.includes('Apple') ? cpuModel : 'Apple Silicon GPU';
			isUnifiedMemory = true;
			vramMb = Math.round(totalRamMb * 0.75);
			acceleration = 'mps';
		} else {
			const nvidia = await this.probeNvidiaSmi();
			if (nvidia) {
				gpuVendor = 'nvidia';
				gpuModel = nvidia.name;
				vramMb = nvidia.vramMb;
				driverInfo = nvidia.driver;
				acceleration = 'cuda';
			} else if (osName === 'windows') {
				const winGpu = await this.probeWindowsGpu();
				if (winGpu) {
					gpuVendor = winGpu.vendor;
					gpuModel = winGpu.name;
					vramMb = winGpu.vramMb;
					acceleration = winGpu.vendor === 'amd' || winGpu.vendor === 'intel' ? 'directml' : 'cpu';
				}
			} else if (osName === 'linux') {
				const linuxGpu = await this.probeLinuxGpu();
				if (linuxGpu) {
					gpuVendor = linuxGpu.vendor;
					gpuModel = linuxGpu.name;
					acceleration = linuxGpu.vendor === 'amd' ? 'rocm' : 'cpu';
				}
			}
		}

		const tier = this.computeTier(vramMb, totalRamMb, isUnifiedMemory, acceleration);

		this.cachedProfile = {
			os: osName,
			arch: process.arch,
			cpuModel,
			cpuCores,
			totalRamMb,
			freeRamMb,
			gpuVendor,
			gpuModel,
			vramMb,
			isUnifiedMemory,
			freeDiskMb,
			acceleration,
			tier,
			driverInfo,
			detectedAt: new Date().toISOString(),
		};

		return this.cachedProfile;
	}

	private computeTier(
		vramMb: number,
		totalRamMb: number,
		isUnifiedMemory: boolean,
		acceleration: AccelerationBackend,
	): HardwareTier {
		if (acceleration === 'cpu' && totalRamMb < 16384) {
			return 'low';
		}
		const effectiveMem = isUnifiedMemory ? totalRamMb : vramMb;
		if (effectiveMem >= 16384) {
			return 'high';
		}
		if (effectiveMem >= 7500) {
			return 'medium';
		}
		return 'low';
	}

	private detectFreeDiskMb(): number {
		try {
			const stat = fs.statfsSync(os.homedir());
			return Math.round((stat.bavail * stat.bsize) / (1024 * 1024));
		} catch {
			return 0;
		}
	}

	private async probeNvidiaSmi(): Promise<{ name: string; vramMb: number; driver?: string } | undefined> {
		try {
			const { stdout } = await execAsync(
				'nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits',
				{ timeout: 3000 },
			);
			const line = stdout.trim().split(/\r?\n/)[0];
			if (!line) {
				return undefined;
			}
			const [name, memStr, driver] = line.split(',').map(s => s.trim());
			const vramMb = Number.parseInt(memStr || '0', 10) || 0;
			return { name: name || 'NVIDIA GPU', vramMb, driver };
		} catch {
			return undefined;
		}
	}

	private async probeWindowsGpu(): Promise<{ vendor: GpuVendor; name: string; vramMb: number } | undefined> {
		try {
			const { stdout } = await execAsync(
				'powershell -NoProfile -Command "Get-CimInstance Win32_VideoController | Select-Object -First 1 Name,AdapterRAM | ConvertTo-Json"',
				{ timeout: 4000 },
			);
			const parsed = JSON.parse(stdout) as { Name?: string; AdapterRAM?: number };
			const name = parsed.Name || 'Windows GPU';
			const lower = name.toLowerCase();
			const vendor: GpuVendor = lower.includes('nvidia')
				? 'nvidia'
				: lower.includes('amd') || lower.includes('radeon')
					? 'amd'
					: lower.includes('intel')
						? 'intel'
						: 'unknown';
			const vramMb = parsed.AdapterRAM ? Math.round(parsed.AdapterRAM / (1024 * 1024)) : 0;
			return { vendor, name, vramMb };
		} catch {
			return undefined;
		}
	}

	private async probeLinuxGpu(): Promise<{ vendor: GpuVendor; name: string } | undefined> {
		try {
			const { stdout } = await execAsync('lspci | grep -iE "vga|3d|display" | head -n 1', { timeout: 3000 });
			const line = stdout.trim();
			if (!line) {
				return undefined;
			}
			const lower = line.toLowerCase();
			const vendor: GpuVendor = lower.includes('nvidia')
				? 'nvidia'
				: lower.includes('amd') || lower.includes('radeon')
					? 'amd'
					: lower.includes('intel')
						? 'intel'
						: 'unknown';
			return { vendor, name: line };
		} catch {
			return undefined;
		}
	}
}
