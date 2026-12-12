/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface ConversationMessage {
	role: 'user' | 'assistant' | 'system';
	content: string;
	timestamp: number;
	modelId?: string;
}

export interface ConversationExecutionState {
	status: 'idle' | 'running' | 'interrupted' | 'error';
	lastTool?: string;
	lastError?: string;
}

export interface ConversationRecord {
	id: string;
	title: string;
	createdAt: number;
	updatedAt: number;
	workspacePath: string;
	modelId?: string;
	messages: ConversationMessage[];
	taskSummaries: string[];
	executionState: ConversationExecutionState;
}

export function normalizeWorkspaceKey(workspacePath: string): string {
	const normalized = path.resolve(workspacePath || 'global').toLowerCase();
	return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

export function autoGenerateConversationTitle(prompt: string): string {
	const cleaned = prompt.replace(/\s+/g, ' ').trim();
	if (!cleaned) {
		return 'New Chat';
	}
	return cleaned.length > 48 ? `${cleaned.slice(0, 45).trimEnd()}...` : cleaned;
}

export class ConversationStore {
	private readonly rootDir: string;

	constructor(storageDir: string) {
		this.rootDir = path.join(storageDir, 'conversations');
		fs.mkdirSync(this.rootDir, { recursive: true });
	}

	private getWorkspaceFile(workspacePath: string): string {
		return path.join(this.rootDir, `${normalizeWorkspaceKey(workspacePath)}.json`);
	}

	private readAll(workspacePath: string): ConversationRecord[] {
		const file = this.getWorkspaceFile(workspacePath);
		if (!fs.existsSync(file)) {
			return [];
		}
		try {
			const raw = fs.readFileSync(file, 'utf8');
			const parsed = JSON.parse(raw) as ConversationRecord[];
			return Array.isArray(parsed) ? parsed : [];
		} catch {
			return [];
		}
	}

	private writeAll(workspacePath: string, records: ConversationRecord[]): void {
		const file = this.getWorkspaceFile(workspacePath);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify(records, null, 2), 'utf8');
	}

	createConversation(workspacePath: string, modelId?: string, title = 'New Chat'): ConversationRecord {
		const now = Date.now();
		const record: ConversationRecord = {
			id: `conv_${now}_${crypto.randomBytes(4).toString('hex')}`,
			title,
			createdAt: now,
			updatedAt: now,
			workspacePath: path.resolve(workspacePath || 'global'),
			modelId,
			messages: [],
			taskSummaries: [],
			executionState: { status: 'idle' },
		};
		const all = this.readAll(workspacePath);
		all.unshift(record);
		this.writeAll(workspacePath, all);
		return record;
	}

	listConversations(workspacePath: string, query?: string): ConversationRecord[] {
		const all = this.readAll(workspacePath).sort((a, b) => b.updatedAt - a.updatedAt);
		const q = (query ?? '').trim().toLowerCase();
		if (!q) {
			return all;
		}
		return all.filter(c =>
			c.title.toLowerCase().includes(q) ||
			c.messages.some(m => m.content.toLowerCase().includes(q))
		);
	}

	getConversation(workspacePath: string, id: string): ConversationRecord | undefined {
		return this.readAll(workspacePath).find(c => c.id === id);
	}

	appendMessage(workspacePath: string, id: string, message: Omit<ConversationMessage, 'timestamp'>): ConversationRecord | undefined {
		const all = this.readAll(workspacePath);
		const idx = all.findIndex(c => c.id === id);
		if (idx < 0) {
			return undefined;
		}
		const target = all[idx];
		const entry: ConversationMessage = { ...message, timestamp: Date.now() };
		target.messages.push(entry);
		target.updatedAt = entry.timestamp;
		if (message.role === 'user' && (target.title === 'New Chat' || !target.title.trim())) {
			target.title = autoGenerateConversationTitle(message.content);
		}
		this.writeAll(workspacePath, all);
		return target;
	}

	renameConversation(workspacePath: string, id: string, newTitle: string): boolean {
		const all = this.readAll(workspacePath);
		const target = all.find(c => c.id === id);
		if (!target) {
			return false;
		}
		target.title = newTitle.trim() || target.title;
		target.updatedAt = Date.now();
		this.writeAll(workspacePath, all);
		return true;
	}

	deleteConversation(workspacePath: string, id: string): boolean {
		const all = this.readAll(workspacePath);
		const filtered = all.filter(c => c.id !== id);
		if (filtered.length === all.length) {
			return false;
		}
		this.writeAll(workspacePath, filtered);
		return true;
	}

	updateExecutionState(workspacePath: string, id: string, state: ConversationExecutionState): boolean {
		const all = this.readAll(workspacePath);
		const target = all.find(c => c.id === id);
		if (!target) {
			return false;
		}
		target.executionState = state;
		target.updatedAt = Date.now();
		this.writeAll(workspacePath, all);
		return true;
	}
}
