#!/usr/bin/env node
"use strict";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const readline = __importStar(require("readline"));
const agentTools_js_1 = require("../../Athena.IDE/extensions/athena-chat/out/agentTools.js");
const athenaLogger_js_1 = require("../../Athena.IDE/extensions/athena-chat/out/athenaLogger.js");
const memoryManager_js_1 = require("../../Athena.IDE/extensions/athena-chat/out/memoryManager.js");
const modelDetector_js_1 = require("../../Athena.IDE/extensions/athena-chat/out/modelDetector.js");
const C = {
    reset: '\x1b[0m',
    cyan: '\x1b[36m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    dim: '\x1b[2m',
    bold: '\x1b[1m',
};
const cache = new memoryManager_js_1.HotColdCompressedCache(4, 24);
let memoryMode = 'auto';
let models = [];
let selectedModel;
let history = [];
const workspaceDir = process.cwd();
const CONFIG_PATH = path.join(os.homedir(), '.athena-air.json');
function loadConfig() {
    try {
        return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
    catch {
        return {};
    }
}
function saveConfig(patch) {
    try {
        const next = { ...loadConfig(), ...patch };
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
    }
    catch {
        // Ignore config write failures
    }
}
async function ensureOllama() {
    for (const ep of (0, modelDetector_js_1.resolveOllamaEndpoints)()) {
        try {
            const res = await fetch(`${ep}/api/tags`, { signal: AbortSignal.timeout(1500) });
            if (res.ok)
                return ep;
        }
        catch {
            // Next endpoint
        }
    }
    const bin = (0, modelDetector_js_1.findOllamaBinary)();
    const env = { ...process.env, ...(0, memoryManager_js_1.getOllamaMemoryEnv)(memoryMode) };
    try {
        const child = (0, child_process_1.spawn)(bin, ['serve'], {
            stdio: 'ignore',
            windowsHide: true,
            detached: process.platform !== 'win32',
            env,
        });
        child.unref();
    }
    catch {
        return undefined;
    }
    for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 500));
        for (const ep of (0, modelDetector_js_1.resolveOllamaEndpoints)()) {
            try {
                const res = await fetch(`${ep}/api/tags`, { signal: AbortSignal.timeout(1000) });
                if (res.ok)
                    return ep;
            }
            catch {
                // Retry
            }
        }
    }
    return undefined;
}
async function printMemorySummary() {
    const r = await (0, memoryManager_js_1.getSystemMemoryReport)();
    const cs = cache.getStats();
    console.log(`${C.cyan}${C.bold}Athena.Air Memory Telemetry${C.reset}`);
    console.log(`  System RAM : ${r.system.usedMB} / ${r.system.totalMB} MB (${r.system.freeMB} MB free)`);
    console.log(`  Athena RAM : ${r.athena.workingSetMB} MB (${r.athena.processes} proc)`);
    console.log(`  Ollama RAM : ${r.ollama.workingSetMB} MB (${r.ollama.loadedModels.map(m => `${m.name}: ${m.vramMB}MB VRAM + ${m.ramMB}MB RAM`).join(', ') || 'idle'})`);
    console.log(`  Combined   : ${r.combinedWorkingSetMB} MB`);
    console.log(`  GPU VRAM   : ${r.gpu ? `${r.gpu.name} — ${r.gpu.usedMB} / ${r.gpu.totalMB} MB (${r.gpu.freeMB} MB free)` : 'None detected'}`);
    console.log(`  Swap/Page  : ${r.swap.usedMB} / ${r.swap.totalMB} MB (${r.swap.backingHint})`);
    console.log(`  Compression: ${r.compression.algorithm} — ${r.compression.detail}`);
    console.log(`  Zstd Cache : Hot ${cs.hotEntries} | Cold ${cs.coldEntries} | Dedup ${cs.dedupHits} | Saved ${cs.ratioPct}%`);
    console.log(`  KV Profile : ${memoryMode} (${(0, memoryManager_js_1.getOllamaMemoryEnv)(memoryMode).OLLAMA_KV_CACHE_TYPE}, FlashAttn=1, mmap=true)`);
    if (selectedModel) {
        const mb = selectedModel.sizeLabel
            ? (selectedModel.sizeLabel.includes('GB') ? Math.round(parseFloat(selectedModel.sizeLabel) * 1024) : Math.round(parseFloat(selectedModel.sizeLabel)))
            : 0;
        const qa = (0, memoryManager_js_1.recommendQuantization)(selectedModel.name, mb, r.system.freeMB, r.gpu?.freeMB ?? 0);
        console.log(`  Model Fit  : ${qa.modelName} [${qa.detectedQuant}] -> ${qa.recommendedQuant} (ctx=${qa.recommendedNumCtx}, kv=${qa.recommendedKvCache})`);
        if (qa.warning)
            console.log(`  ${C.yellow}! ${qa.warning}${C.reset}`);
    }
    for (const rec of r.recommendations) {
        console.log(`  ${C.yellow}! ${rec}${C.reset}`);
    }
}
async function runTask(prompt) {
    if (!selectedModel) {
        console.log(`${C.red}No model selected. Run /models to scan.${C.reset}`);
        return;
    }
    if (selectedModel.status !== 'running' && selectedModel.provider === 'ollama') {
        const ep = await ensureOllama();
        if (ep) {
            selectedModel = { ...selectedModel, status: 'running', endpoint: ep };
        }
    }
    if (!selectedModel.endpoint) {
        console.log(`${C.red}${selectedModel.name} is not running yet.${C.reset}`);
        return;
    }
    const startedAt = Date.now();
    (0, athenaLogger_js_1.appendAthenaLog)('User', prompt);
    history.push({ role: 'user', content: prompt });
    const desktopDir = (0, athenaLogger_js_1.getWindowsDesktopDir)();
    const allowExternal = (0, agentTools_js_1.userExplicitlyRequestedExternalPath)(prompt);
    const needsTools = (0, agentTools_js_1.requiresToolExecution)(prompt);
    const conversation = (0, agentTools_js_1.buildModelConversation)(workspaceDir, desktopDir, true, history);
    const report = await (0, memoryManager_js_1.getSystemMemoryReport)();
    const sizeMB = selectedModel.sizeLabel
        ? (selectedModel.sizeLabel.includes('GB') ? Math.round(parseFloat(selectedModel.sizeLabel) * 1024) : Math.round(parseFloat(selectedModel.sizeLabel)))
        : 0;
    const { options: opts, keepAlive } = (0, memoryManager_js_1.getOllamaRunOptions)(memoryMode, sizeMB, report.gpu?.freeMB ?? 0, report.system.freeMB);
    const frames = ['◐', '◓', '◑', '◒'];
    let frameIdx = 0;
    let stage = `Thinking (${selectedModel.name})...`;
    const spin = setInterval(() => {
        const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
        process.stdout.write(`\r${C.cyan}${frames[frameIdx++ % frames.length]} ${stage} (${sec}s)${C.reset}\x1b[K`);
    }, 150);
    const steps = [];
    let lastReply = '';
    let nudged = false;
    try {
        for (let i = 0; i < 20; i++) {
            const res = await fetch(`${selectedModel.endpoint}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: selectedModel.name,
                    messages: conversation,
                    tools: agentTools_js_1.AGENT_TOOLS_SCHEMA,
                    options: opts,
                    keep_alive: keepAlive,
                    stream: false,
                }),
            });
            const json = await res.json();
            if (json.error)
                throw new Error(json.error);
            const content = json.message?.content ?? '';
            const clean = (0, agentTools_js_1.stripToolMarkup)(content);
            if (clean)
                lastReply = clean;
            const nativeCalls = (json.message?.tool_calls ?? [])
                .filter(tc => tc.function?.name)
                .map((tc, idx) => ({
                id: tc.id || `cli-${idx}`,
                name: tc.function.name,
                args: tc.function.arguments ?? {},
            }));
            const calls = nativeCalls.length > 0 ? nativeCalls : (0, agentTools_js_1.parseTextToolCalls)(content);
            if (calls.length === 0) {
                if (needsTools && steps.length === 0 && !nudged) {
                    nudged = true;
                    conversation.push({ role: 'assistant', content: content || '(no tools)' });
                    conversation.push({
                        role: 'user',
                        content: `Execute real tools (create_dir/write_file/edit_file/run_command) inside "${workspaceDir}" NOW. Do not write code in chat.`,
                    });
                    continue;
                }
                break;
            }
            conversation.push({ role: 'assistant', content, ...(nativeCalls.length ? { tool_calls: json.message?.tool_calls } : {}) });
            for (const tc of calls) {
                const scoped = (0, agentTools_js_1.scopeToolArgsToProject)(tc.name, tc.args, workspaceDir, true, allowExternal);
                const desc = (0, agentTools_js_1.describeToolAction)(tc.name, scoped, workspaceDir);
                stage = desc.summary;
                const result = await (0, agentTools_js_1.executeToolCall)(tc.name, scoped, workspaceDir);
                const failed = /^(?:Error|Failed to spawn)|STDERR:|Exit code: [1-9]/m.test(result);
                steps.push({ label: desc.summary, ok: !failed });
                process.stdout.write(`\r\x1b[K  ${failed ? C.red + '✕' : C.green + '✓'}${C.reset} ${desc.summary}\n`);
                conversation.push({ role: 'tool', tool_name: tc.name, tool_call_id: tc.id, content: result });
            }
            stage = `Summarizing (${selectedModel.name})...`;
        }
    }
    finally {
        clearInterval(spin);
        process.stdout.write('\r\x1b[K');
    }
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    const summary = (0, agentTools_js_1.compactChatReply)(lastReply, steps.length > 0 || needsTools) || `Done in ${path.basename(workspaceDir)}.`;
    history.push({ role: 'assistant', content: summary });
    cache.set(`session:${workspaceDir}`, history.slice(-20));
    (0, athenaLogger_js_1.appendAthenaLog)('Athena', summary);
    console.log(`\n${summary}`);
    if (steps.length > 0) {
        console.log(`${C.dim}Walkthrough · Done in ${elapsedSec}s (${steps.filter(s => s.ok).length}/${steps.length} steps)${C.reset}`);
    }
    else {
        console.log(`${C.dim}Completed in ${elapsedSec}s${C.reset}`);
    }
}
async function main() {
    const cfg = loadConfig();
    if (cfg.memoryMode === 'auto' || cfg.memoryMode === 'balanced' || cfg.memoryMode === 'max-ram') {
        memoryMode = cfg.memoryMode;
    }
    models = await (0, modelDetector_js_1.detectLocalModels)();
    if (!models.some(m => m.status === 'running') && models.some(m => m.provider === 'ollama')) {
        await ensureOllama();
        models = await (0, modelDetector_js_1.detectLocalModels)();
    }
    selectedModel = (cfg.modelName ? models.find(m => m.name === cfg.modelName) : undefined)
        ?? models.find(m => m.status === 'running')
        ?? models[0];
    const oneShot = process.argv.slice(2).join(' ').trim();
    if (oneShot) {
        await runTask(oneShot);
        return;
    }
    console.log(`${C.cyan}${C.bold}Athena.Air${C.reset} ${C.dim}(Lightweight Local AI CLI · ${workspaceDir})${C.reset}`);
    console.log(`Active Model: ${C.green}${selectedModel?.name ?? 'None'}${C.reset} | Type ${C.cyan}/mem${C.reset}, ${C.cyan}/models${C.reset}, ${C.cyan}/mode max-ram${C.reset}, ${C.cyan}/help${C.reset}\n`);
    await printMemorySummary();
    console.log('');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: `${C.cyan}athena-air>${C.reset} ` });
    rl.prompt();
    rl.on('line', async (line) => {
        const input = line.trim();
        if (!input) {
            rl.prompt();
            return;
        }
        if (input === '/exit' || input === '/quit') {
            rl.close();
            return;
        }
        if (input === '/help') {
            console.log('Commands: /models | /model <index|name> | /mem | /mode <auto|balanced|max-ram> | /clear | /exit');
        }
        else if (input === '/models') {
            models = await (0, modelDetector_js_1.detectLocalModels)();
            models.forEach((m, idx) => {
                const mark = m.id === selectedModel?.id ? '*' : ' ';
                console.log(` ${mark} [${idx}] ${m.name} (${m.providerLabel}${m.sizeLabel ? ' · ' + m.sizeLabel : ''}) [${m.status}]`);
            });
        }
        else if (input.startsWith('/model ')) {
            const arg = input.slice(7).trim();
            const byIdx = /^\d+$/.test(arg) ? models[Number(arg)] : undefined;
            const found = byIdx ?? models.find(m => m.name.toLowerCase().includes(arg.toLowerCase()));
            if (found) {
                selectedModel = found;
                saveConfig({ modelName: found.name });
                console.log(`${C.green}Locked model to ${found.name} (will stay selected until you change it)${C.reset}`);
            }
            else {
                console.log(`${C.red}Model "${arg}" not found.${C.reset}`);
            }
        }
        else if (input === '/mem') {
            await printMemorySummary();
        }
        else if (input.startsWith('/mode ')) {
            const next = input.slice(6).trim();
            if (next === 'auto' || next === 'balanced' || next === 'max-ram') {
                memoryMode = next;
                saveConfig({ memoryMode: next });
                if (next === 'max-ram')
                    cache.demoteAllToCold();
                console.log(`${C.green}Memory mode set to ${memoryMode} (${(0, memoryManager_js_1.getOllamaMemoryEnv)(memoryMode).OLLAMA_KV_CACHE_TYPE} KV cache)${C.reset}`);
            }
            else {
                console.log('Use: /mode auto | /mode balanced | /mode max-ram');
            }
        }
        else if (input === '/clear') {
            history = [];
            cache.clear();
            console.log('Cleared history and cold cache.');
        }
        else {
            await runTask(input);
        }
        rl.prompt();
    });
    rl.on('close', () => process.exit(0));
}
void main();
