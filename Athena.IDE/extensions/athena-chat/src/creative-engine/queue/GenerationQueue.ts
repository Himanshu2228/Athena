/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import {
	GenerationJob,
	GenerationProgress,
	GenerationRequest,
	GenerationResult,
} from '../types/creative-engine.types.js';

export type JobExecutor = (
	job: GenerationJob,
	onProgress: (pct: number, stage?: string) => void,
	signal: AbortSignal,
) => Promise<GenerationResult>;

export class GenerationQueue {
	private readonly jobs = new Map<string, GenerationJob>();
	private readonly controllers = new Map<string, AbortController>();
	private readonly listeners = new Set<(evt: GenerationProgress) => void>();
	private paused = false;
	private runningCount = 0;
	private maxConcurrent = 1;

	constructor(private readonly executor: JobExecutor) {}

	public setMaxConcurrent(n: number): void {
		this.maxConcurrent = Math.max(1, Math.min(4, n));
		void this.pump();
	}

	public onProgress(listener: (evt: GenerationProgress) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	public enqueue(request: GenerationRequest, priority = 0): GenerationJob {
		const job: GenerationJob = {
			id: crypto.randomUUID().slice(0, 12),
			request,
			priority,
			status: 'queued',
			progress: 0,
			createdAt: new Date().toISOString(),
		};
		this.jobs.set(job.id, job);
		this.emit(job);
		void this.pump();
		return job;
	}

	public getJob(jobId: string): GenerationJob | undefined {
		return this.jobs.get(jobId);
	}

	public listJobs(): GenerationJob[] {
		return Array.from(this.jobs.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	}

	public pauseQueue(): void {
		this.paused = true;
	}

	public resumeQueue(): void {
		this.paused = false;
		void this.pump();
	}

	public cancelJob(jobId: string): boolean {
		const job = this.jobs.get(jobId);
		if (!job) {
			return false;
		}
		if (job.status === 'queued' || job.status === 'paused') {
			job.status = 'cancelled';
			job.completedAt = new Date().toISOString();
			this.emit(job);
			return true;
		}
		if (job.status === 'running') {
			this.controllers.get(jobId)?.abort();
			job.status = 'cancelled';
			job.completedAt = new Date().toISOString();
			this.emit(job);
			return true;
		}
		return false;
	}

	public retryJob(jobId: string): GenerationJob | undefined {
		const old = this.jobs.get(jobId);
		if (!old || (old.status !== 'failed' && old.status !== 'cancelled')) {
			return undefined;
		}
		return this.enqueue(old.request, old.priority);
	}

	private async pump(): Promise<void> {
		if (this.paused || this.runningCount >= this.maxConcurrent) {
			return;
		}
		const next = Array.from(this.jobs.values())
			.filter(j => j.status === 'queued')
			.sort((a, b) => b.priority - a.priority || a.createdAt.localeCompare(b.createdAt))[0];

		if (!next) {
			return;
		}

		this.runningCount++;
		next.status = 'running';
		next.startedAt = new Date().toISOString();
		this.emit(next);

		const controller = new AbortController();
		this.controllers.set(next.id, controller);

		try {
			const result = await this.executor(
				next,
				(pct, stage) => {
					if (next.status === 'running') {
						next.progress = Math.max(0, Math.min(100, pct));
						next.stage = stage;
						this.emit(next);
					}
				},
				controller.signal,
			);
			if ((next.status as string) !== 'cancelled') {
				next.status = 'completed';
				next.progress = 100;
				next.result = result;
				next.completedAt = new Date().toISOString();
				this.emit(next);
			}
		} catch (err) {
			if (controller.signal.aborted || (next.status as string) === 'cancelled') {
				next.status = 'cancelled';
			} else {
				next.status = 'failed';
				next.error = (err as Error).message || String(err);
			}
			next.completedAt = new Date().toISOString();
			this.emit(next);
		} finally {
			this.controllers.delete(next.id);
			this.runningCount--;
			void this.pump();
		}
	}

	private emit(job: GenerationJob): void {
		const evt: GenerationProgress = {
			jobId: job.id,
			status: job.status,
			progress: job.progress,
			stage: job.stage,
			error: job.error,
		};
		for (const listener of this.listeners) {
			try {
				listener(evt);
			} catch {
				// Ignore listener errors
			}
		}
	}
}
