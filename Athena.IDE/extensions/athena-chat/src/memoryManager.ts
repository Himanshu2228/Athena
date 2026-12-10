/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import { promisify } from 'util';
import * as zlib from 'zlib';
import { resolveOllamaEndpoints } from './modelDetector.js';

const execFileAsync = promisify(execFile);

export type AthenaMemoryMode = 'off' | 'auto' | 'balanced' | 'max-ram';

export interface SwapStatus {
	totalMB: number;
	usedMB: number;
	pagefilePath?: string;
	backingHint: string;
	excessiveSwapWarning?: string;
}

export interface CompressionSubsystemStatus {
	kind: 'zram' | 'windows-compression' | 'none';
	active: boolean;
	algorithm: string;
	detail: string;
}

export interface GgufInspection {
	valid: boolean;
	version?: number;
	tensorCount?: number;
	fileSizeMB: number;
}

export interface CacheStats {
	hotEntries: number;
	coldEntries: number;
	dedupHits: number;
	evictions: number;
	rawBytes: number;
	compressedBytes: number;
	savedBytes: number;
	ratioPct: number;
	cpuMs: number;
}

export interface QuantizationAdvice {
	modelName: string;
	detectedQuant: string;
	estimatedSizeMB: number;
	fitsVram: boolean;
	fitsSystemRam: boolean;
	recommendedQuant: string;
	recommendedNumCtx: number;
	recommendedKvCache: 'q8_0' | 'q4_0';
	warning?: string;
}

export interface SystemMemoryReport {
	timestamp: number;
	system: { totalMB: number; usedMB: number; freeMB: number };
	athena: { processes: number; workingSetMB: number; privateMB: number };
	ollama: {
		processes: number;
		workingSetMB: number;
		privateMB: number;
		loadedModels: Array<{ name: string; sizeMB: number; vramMB: number; ramMB: number }>;
	};
	combinedWorkingSetMB: number;
	gpu: { name: string; totalMB: number; usedMB: number; freeMB: number } | undefined;
	swap: SwapStatus;
	compression: CompressionSubsystemStatus;
	recommendations: string[];
}

/**
 * Bounded Hot/Cold application cache backed by Node's native Zstandard compression + SHA-256 deduplication.
 * Keeps active data uncompressed in the hot tier and zstd-compresses cold entries to save heap RAM.
 */
export class HotColdCompressedCache<T = unknown> {
	private readonly hot = new Map<string, { value: T; rawBytes: number; touchedAt: number }>();
	private readonly cold = new Map<string, { hash: string; rawBytes: number; touchedAt: number }>();
	private readonly blobStore = new Map<string, { buf: Buffer; refs: number }>();
	private dedupHits = 0;
	private evictions = 0;
	private cpuMs = 0;

	constructor(
		private readonly maxHotEntries = 8,
		private readonly maxColdEntries = 48,
	) { }

	set(key: string, value: T): void {
		const raw = Buffer.from(JSON.stringify(value), 'utf8');
		if (this.cold.has(key)) {
			this.deleteCold(key);
		}
		this.hot.delete(key);
		this.hot.set(key, { value, rawBytes: raw.byteLength, touchedAt: Date.now() });
		this.enforceHotLimit();
	}

	get(key: string): T | undefined {
		const hotHit = this.hot.get(key);
		if (hotHit) {
			hotHit.touchedAt = Date.now();
			return hotHit.value;
		}
		const coldRef = this.cold.get(key);
		if (!coldRef) {
			return undefined;
		}
		const blob = this.blobStore.get(coldRef.hash);
		if (!blob) {
			this.cold.delete(key);
			return undefined;
		}
		const t0 = performance.now();
		const raw = zlib.zstdDecompressSync(blob.buf);
		this.cpuMs += performance.now() - t0;
		const parsed = JSON.parse(raw.toString('utf8')) as T;
		// Promote accessed cold entry back to hot tier.
		this.deleteCold(key);
		this.hot.set(key, { value: parsed, rawBytes: coldRef.rawBytes, touchedAt: Date.now() });
		this.enforceHotLimit();
		return parsed;
	}

	demoteAllToCold(): void {
		for (const key of [...this.hot.keys()]) {
			this.demoteKey(key);
		}
	}

	clear(): void {
		this.hot.clear();
		this.cold.clear();
		this.blobStore.clear();
	}

	getStats(): CacheStats {
		let rawBytes = 0;
		let compressedBytes = 0;
		for (const h of this.hot.values()) {
			rawBytes += h.rawBytes;
			compressedBytes += h.rawBytes;
		}
		for (const c of this.cold.values()) {
			rawBytes += c.rawBytes;
		}
		for (const b of this.blobStore.values()) {
			compressedBytes += b.buf.byteLength;
		}
		const savedBytes = Math.max(0, rawBytes - compressedBytes);
		const ratioPct = rawBytes > 0 ? Math.round((savedBytes / rawBytes) * 100) : 0;
		return {
			hotEntries: this.hot.size,
			coldEntries: this.cold.size,
			dedupHits: this.dedupHits,
			evictions: this.evictions,
			rawBytes,
			compressedBytes,
			savedBytes,
			ratioPct,
			cpuMs: Number(this.cpuMs.toFixed(2)),
		};
	}

	private enforceHotLimit(): void {
		while (this.hot.size > this.maxHotEntries) {
			const oldestKey = this.hot.keys().next().value;
			if (!oldestKey) {
				break;
			}
			this.demoteKey(oldestKey);
		}
	}

	private demoteKey(key: string): void {
		const entry = this.hot.get(key);
		if (!entry) {
			return;
		}
		this.hot.delete(key);
		const raw = Buffer.from(JSON.stringify(entry.value), 'utf8');
		const hash = crypto.createHash('sha256').update(raw).digest('hex');
		const existing = this.blobStore.get(hash);
		if (existing) {
			existing.refs++;
			this.dedupHits++;
		} else {
			const t0 = performance.now();
			const compressed = zlib.zstdCompressSync(raw, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 } });
			this.cpuMs += performance.now() - t0;
			this.blobStore.set(hash, { buf: compressed, refs: 1 });
		}
		this.cold.set(key, { hash, rawBytes: raw.byteLength, touchedAt: Date.now() });
		while (this.cold.size > this.maxColdEntries) {
			const oldestCold = this.cold.keys().next().value;
			if (!oldestCold) {
				break;
			}
			this.deleteCold(oldestCold);
			this.evictions++;
		}
	}

	private deleteCold(key: string): void {
		const ref = this.cold.get(key);
		if (!ref) {
			return;
		}
		this.cold.delete(key);
		const blob = this.blobStore.get(ref.hash);
		if (blob) {
			blob.refs--;
			if (blob.refs <= 0) {
				this.blobStore.delete(ref.hash);
			}
		}
	}
}

/** Reads only the first 24 bytes of a GGUF file in chunked fashion (no full-file copy in RAM). */
export function inspectGgufMmapHeader(filePath: string): GgufInspection {
	try {
		const stat = fs.statSync(filePath);
		const fd = fs.openSync(filePath, 'r');
		try {
			const header = Buffer.allocUnsafe(24);
			const read = fs.readSync(fd, header, 0, 24, 0);
			if (read >= 24 && header.toString('ascii', 0, 4) === 'GGUF') {
				const version = header.readUInt32LE(4);
				const tensorCount = Number(header.readBigUInt64LE(8));
				return {
					valid: true,
					version,
					tensorCount,
					fileSizeMB: Math.round(stat.size / (1024 * 1024)),
				};
			}
		} finally {
			fs.closeSync(fd);
		}
		return { valid: false, fileSizeMB: Math.round(stat.size / (1024 * 1024)) };
	} catch {
		return { valid: false, fileSizeMB: 0 };
	}
}

export function getOllamaMemoryEnv(mode: AthenaMemoryMode): Record<string, string> {
	if (mode === 'off') {
		return {
			OLLAMA_FLASH_ATTENTION: '0',
			OLLAMA_KV_CACHE_TYPE: 'f16',
		};
	}
	const kvType = mode === 'max-ram' ? 'q4_0' : 'q8_0';
	return {
		OLLAMA_FLASH_ATTENTION: '1',
		OLLAMA_KV_CACHE_TYPE: kvType,
		OLLAMA_MAX_LOADED_MODELS: '1',
		OLLAMA_NUM_PARALLEL: '1',
	};
}

export function getOllamaRunOptions(
	mode: AthenaMemoryMode,
	estimatedModelMB: number,
	freeVramMB: number,
	freeRamMB: number,
): { options: Record<string, unknown>; keepAlive: string } {
	if (mode === 'off') {
		return {
			options: {
				num_ctx: 4096,
				num_batch: 512,
				temperature: 0.2,
				use_mmap: false,
				low_vram: false,
				repeat_penalty: 1.12,
				num_predict: 2048,
			},
			keepAlive: '5m',
		};
	}
	let effectiveMode = mode;
	if (mode === 'auto') {
		// 3B-class models (~1.9 GB) fit in 4 GB VRAM and need 4096 ctx for tool schemas.
		const fitsSmallVram = estimatedModelMB > 0 && estimatedModelMB <= 3600 && (freeVramMB === 0 || freeVramMB >= 2200);
		effectiveMode = (!fitsSmallVram && (estimatedModelMB >= 4800 || freeRamMB < 4500)) ? 'max-ram' : 'balanced';
	}
	const useLowVram = effectiveMode === 'max-ram' || (freeVramMB > 0 && estimatedModelMB > freeVramMB * 0.85);
	const numCtx = effectiveMode === 'max-ram' ? 2048 : 4096;
	const numBatch = effectiveMode === 'max-ram' ? 128 : 256;
	return {
		options: {
			num_ctx: numCtx,
			num_batch: numBatch,
			temperature: 0.2,
			use_mmap: true,
			low_vram: useLowVram,
			repeat_penalty: 1.12,
			num_predict: 2048,
		},
		keepAlive: freeRamMB < 4000 ? '2m' : '10m',
	};
}

export function recommendQuantization(
	modelName: string,
	estimatedModelMB: number,
	freeRamMB: number,
	freeVramMB: number,
): QuantizationAdvice {
	const quantMatch = modelName.match(/(?:q[2-8]_[0km_]+|fp16|f16|bf16|iq[1-4]_[a-z]+)/i);
	const detectedQuant = quantMatch ? quantMatch[0].toUpperCase() : 'Q4_K_M (default)';
	const fitsVram = freeVramMB > 0 && estimatedModelMB <= freeVramMB * 0.85;
	const totalPoolMB = freeRamMB + Math.max(0, freeVramMB);
	const fitsSystemRam = estimatedModelMB <= totalPoolMB * 0.82;

	let recommendedQuant = 'Q4_K_M';
	let recommendedNumCtx = 4096;
	let recommendedKvCache: 'q8_0' | 'q4_0' = 'q8_0';
	let warning: string | undefined;

	if (!fitsVram && estimatedModelMB > 0) {
		recommendedNumCtx = 2048;
		recommendedKvCache = 'q4_0';
		if (!fitsSystemRam) {
			recommendedQuant = 'Q3_K_M or smaller 3B Q4_K_M';
			warning = `${modelName} (~${Math.round(estimatedModelMB / 1024 * 10) / 10} GB) exceeds free RAM+VRAM and will spill into slow disk swap.`;
		} else {
			recommendedQuant = 'Q4_K_M / IQ4_XS (GPU+RAM split)';
		}
	}

	return {
		modelName,
		detectedQuant,
		estimatedSizeMB: estimatedModelMB,
		fitsVram,
		fitsSystemRam,
		recommendedQuant,
		recommendedNumCtx,
		recommendedKvCache,
		warning,
	};
}

async function queryWindowsTelemetry(): Promise<{
	athenaProcs: number;
	athenaWsMB: number;
	athenaPrivMB: number;
	ollamaProcs: number;
	ollamaWsMB: number;
	ollamaPrivMB: number;
	swap: SwapStatus;
	compression: CompressionSubsystemStatus;
}> {
	const script = [
		'$a = Get-Process "Athena.IDE*" -EA 0',
		'$o = Get-Process | ? { $_.ProcessName -match "ollama|llama" }',
		'$os = Get-CimInstance Win32_OperatingSystem -EA 0',
		'$pf = Get-CimInstance Win32_PageFileUsage -EA 0 | Select-Object -First 1',
		'$mm = $null; try { $mm = Get-MMAgent -EA 0 } catch {}',
		'$mc = Get-Process "Memory Compression" -EA 0',
		'$pfTotVal = if ($pf) { [int]$pf.AllocatedBaseSize } elseif ($os) { [math]::Max(0, [int][math]::Round(($os.SizeStoredInPagingFiles) / 1024)) } else { 0 }',
		'$pfUseVal = if ($pf) { [int]$pf.CurrentUsage } elseif ($os) { [math]::Max(0, [int][math]::Round(($os.SizeStoredInPagingFiles - $os.FreeSpaceInPagingFiles) / 1024)) } else { 0 }',
		'$out = @{',
		'  aCnt = @($a).Count;',
		'  aWs = [math]::Round((($a | Measure WorkingSet64 -Sum).Sum) / 1MB, 1);',
		'  aPr = [math]::Round((($a | Measure PrivateMemorySize64 -Sum).Sum) / 1MB, 1);',
		'  oCnt = @($o).Count;',
		'  oWs = [math]::Round((($o | Measure WorkingSet64 -Sum).Sum) / 1MB, 1);',
		'  oPr = [math]::Round((($o | Measure PrivateMemorySize64 -Sum).Sum) / 1MB, 1);',
		'  pfTot = $pfTotVal;',
		'  pfUse = $pfUseVal;',
		'  pfPath = if ($pf) { [string]$pf.Name } else { "System Pagefile" };',
		'  winComp = if ($mm) { [bool]$mm.MemoryCompression } elseif ($mc) { $true } else { $true };',
		'  compMB = if ($mc) { [math]::Round($mc.WorkingSet64 / 1MB, 1) } else { 0 };',
		'}',
		'$out | ConvertTo-Json -Compress',
	].join('; ');

	try {
		const { stdout } = await execFileAsync(
			'powershell.exe',
			['-NoProfile', '-NonInteractive', '-Command', script],
			{ windowsHide: true, timeout: 8000 },
		);
		const d = JSON.parse(stdout.trim() || '{}') as {
			aCnt?: number; aWs?: number; aPr?: number;
			oCnt?: number; oWs?: number; oPr?: number;
			pfTot?: number; pfUse?: number; pfPath?: string;
			winComp?: boolean; compMB?: number;
		};
		const totalMB = d.pfTot ?? 0;
		const usedMB = d.pfUse ?? 0;
		const swapPct = totalMB > 0 ? Math.round((usedMB / totalMB) * 100) : 0;
		return {
			athenaProcs: d.aCnt ?? 0,
			athenaWsMB: d.aWs ?? 0,
			athenaPrivMB: d.aPr ?? 0,
			ollamaProcs: d.oCnt ?? 0,
			ollamaWsMB: d.oWs ?? 0,
			ollamaPrivMB: d.oPr ?? 0,
			swap: {
				totalMB,
				usedMB,
				pagefilePath: d.pfPath || undefined,
				backingHint: d.pfPath ? `Windows Pagefile (${d.pfPath})` : 'Windows Pagefile',
				...(swapPct > 65 ? { excessiveSwapWarning: `High pagefile usage (${swapPct}%). Keep active model weights in RAM/VRAM rather than pagefile.` } : {}),
			},
			compression: {
				kind: 'windows-compression',
				active: Boolean(d.winComp),
				algorithm: 'Windows Memory Compression (Xpress/LZ)',
				detail: d.compMB ? `Compressed store ~${d.compMB} MB (OS-managed)` : 'Windows native memory compression active',
			},
		};
	} catch {
		return {
			athenaProcs: 0, athenaWsMB: 0, athenaPrivMB: 0,
			ollamaProcs: 0, ollamaWsMB: 0, ollamaPrivMB: 0,
			swap: { totalMB: 0, usedMB: 0, backingHint: 'Windows Pagefile (unavailable)' },
			compression: { kind: 'windows-compression', active: true, algorithm: 'Windows Memory Compression', detail: 'Active' },
		};
	}
}

function queryLinuxSwapAndZram(): { swap: SwapStatus; compression: CompressionSubsystemStatus } {
	let totalMB = 0;
	let freeMB = 0;
	let hasZramSwap = false;
	try {
		const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
		const tot = meminfo.match(/SwapTotal:\s+(\d+)\s+kB/i);
		const fr = meminfo.match(/SwapFree:\s+(\d+)\s+kB/i);
		totalMB = tot ? Math.round(Number(tot[1]) / 1024) : 0;
		freeMB = fr ? Math.round(Number(fr[1]) / 1024) : 0;
	} catch {
		// Ignore
	}
	try {
		const swaps = fs.readFileSync('/proc/swaps', 'utf8');
		hasZramSwap = /zram/i.test(swaps);
	} catch {
		// Ignore
	}
	let zramAlgo = 'lz4 / zstd';
	try {
		if (fs.existsSync('/sys/block/zram0/comp_algorithm')) {
			zramAlgo = fs.readFileSync('/sys/block/zram0/comp_algorithm', 'utf8').trim();
		}
	} catch {
		// Ignore
	}
	const usedMB = Math.max(0, totalMB - freeMB);
	return {
		swap: {
			totalMB,
			usedMB,
			backingHint: hasZramSwap ? 'Linux zRAM + swap' : 'Linux disk swap (SSD recommended)',
			...(totalMB > 0 && usedMB / totalMB > 0.65 ? { excessiveSwapWarning: 'High swap utilization detected; avoid swapping active model weights.' } : {}),
		},
		compression: hasZramSwap
			? { kind: 'zram', active: true, algorithm: zramAlgo, detail: `zRAM active (${zramAlgo})` }
			: { kind: 'none', active: false, algorithm: 'none', detail: 'zRAM not configured; Athena zstd cache handles cold memory.' },
	};
}

async function queryGpuVram(): Promise<{ name: string; totalMB: number; usedMB: number; freeMB: number } | undefined> {
	try {
		const { stdout } = await execFileAsync(
			'nvidia-smi',
			['--query-gpu=name,memory.total,memory.used,memory.free', '--format=csv,noheader,nounits'],
			{ windowsHide: true, timeout: 2500 },
		);
		const first = stdout.trim().split(/\r?\n/)[0];
		if (!first) {
			return undefined;
		}
		const [name, tot, used, free] = first.split(',').map(s => s.trim());
		return {
			name,
			totalMB: Number(tot) || 0,
			usedMB: Number(used) || 0,
			freeMB: Number(free) || 0,
		};
	} catch {
		return undefined;
	}
}

async function queryOllamaLoadedModels(): Promise<Array<{ name: string; sizeMB: number; vramMB: number; ramMB: number }>> {
	for (const ep of resolveOllamaEndpoints()) {
		try {
			const res = await fetch(`${ep}/api/ps`, { signal: AbortSignal.timeout(1200) });
			if (!res.ok) {
				continue;
			}
			const data = await res.json() as { models?: Array<{ name?: string; size?: number; size_vram?: number }> };
			return (data.models ?? []).map(m => {
				const sizeMB = Math.round((m.size ?? 0) / (1024 * 1024));
				const vramMB = Math.round((m.size_vram ?? 0) / (1024 * 1024));
				return {
					name: m.name || 'unknown',
					sizeMB,
					vramMB,
					ramMB: Math.max(0, sizeMB - vramMB),
				};
			});
		} catch {
			// Try next endpoint
		}
	}
	return [];
}

export async function getSystemMemoryReport(): Promise<SystemMemoryReport> {
	const totalMB = Math.round(os.totalmem() / (1024 * 1024));
	const freeMB = Math.round(os.freemem() / (1024 * 1024));
	const usedMB = Math.max(0, totalMB - freeMB);

	const [winStats, gpu, loadedModels] = await Promise.all([
		process.platform === 'win32' ? queryWindowsTelemetry() : Promise.resolve(undefined),
		queryGpuVram(),
		queryOllamaLoadedModels(),
	]);

	let athena = { processes: 1, workingSetMB: Math.round(process.memoryUsage().rss / (1024 * 1024)), privateMB: Math.round(process.memoryUsage().rss / (1024 * 1024)) };
	let ollama = { processes: loadedModels.length ? 1 : 0, workingSetMB: 0, privateMB: 0, loadedModels };
	let swap: SwapStatus;
	let compression: CompressionSubsystemStatus;

	if (winStats) {
		athena = {
			processes: winStats.athenaProcs || 1,
			workingSetMB: winStats.athenaWsMB || athena.workingSetMB,
			privateMB: winStats.athenaPrivMB || athena.privateMB,
		};
		const modelRamFallback = loadedModels.reduce((s, m) => s + m.ramMB, 0);
		ollama = {
			processes: winStats.ollamaProcs,
			workingSetMB: winStats.ollamaWsMB > 0 ? winStats.ollamaWsMB : modelRamFallback,
			privateMB: winStats.ollamaPrivMB > 0 ? winStats.ollamaPrivMB : modelRamFallback,
			loadedModels,
		};
		swap = winStats.swap;
		compression = winStats.compression;
	} else {
		const linux = queryLinuxSwapAndZram();
		swap = linux.swap;
		compression = linux.compression;
	}

	const recommendations: string[] = [];
	if (swap.excessiveSwapWarning) {
		recommendations.push(swap.excessiveSwapWarning);
	}
	if (athena.workingSetMB > 1400) {
		recommendations.push(`Athena.IDE is using ${(athena.workingSetMB / 1024).toFixed(2)} GB RAM. Use "Max-RAM (9B/14B)" mode or Athena.Air CLI (~50 MB) for heavy models.`);
	}
	if (gpu && loadedModels.some(m => m.ramMB > 800)) {
		recommendations.push('Model weights are spilling from VRAM into System RAM. Enable "Max-RAM" mode (q4_0 KV cache + Flash Attention + 2048 ctx).');
	}
	if (freeMB < 3500) {
		recommendations.push(`Low free RAM (${(freeMB / 1024).toFixed(1)} GB). Unload idle models or compress cold chat history.`);
	}

	return {
		timestamp: Date.now(),
		system: { totalMB, usedMB, freeMB },
		athena,
		ollama,
		combinedWorkingSetMB: Number((athena.workingSetMB + ollama.workingSetMB).toFixed(1)),
		gpu,
		swap,
		compression,
		recommendations,
	};
}
