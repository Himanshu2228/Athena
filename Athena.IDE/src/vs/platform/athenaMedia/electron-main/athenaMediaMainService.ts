/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { desktopCapturer } from 'electron';
import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { ILogService } from '../../log/common/log.js';
import {
	IAthenaMediaService,
	IMediaSession,
	IMediaState,
	IMediaWindowTab,
	MediaControlAction,
	MediaPlaybackStatus,
} from '../common/athenaMedia.js';

interface WorkerSessionRaw {
	id?: string;
	app?: string;
	title?: string;
	artist?: string;
	status?: string;
	pos?: number;
	dur?: number;
	isCurrent?: boolean;
	thumb?: string;
}

interface WorkerBrowserTabRaw {
	pid?: number;
	app?: string;
	winTitle?: string;
	title?: string;
	active?: boolean;
}

interface WorkerResponse {
	id: string;
	sessions?: WorkerSessionRaw[];
	tabs?: WorkerBrowserTabRaw[];
	error?: string;
}

const WIN_MEDIA_WORKER_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName UIAutomationClient

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
	$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRt($WinRtTask, $ResultType) {
	if ($null -eq $WinRtTask) { return $null }
	$netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
	$netTask.Wait(2000) | Out-Null
	return $netTask.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null

$mgr = Await-WinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$preferredSessionId = $null

function Get-SmtcThumb($thumbRef) {
	if ($null -eq $thumbRef) { return $null }
	try {
		$stream = Await-WinRt ($thumbRef.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
		if ($null -eq $stream -or $stream.Size -le 0 -or $stream.Size -gt 524288) { return $null }
		$netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
		$ms = New-Object System.IO.MemoryStream
		$netStream.CopyTo($ms)
		$b64 = [Convert]::ToBase64String($ms.ToArray())
		$ms.Dispose()
		$netStream.Dispose()
		$ct = if ($stream.ContentType) { $stream.ContentType } else { 'image/png' }
		return "data:$ct;base64,$b64"
	} catch {
		return $null
	}
}

function Read-SmtcSessions([bool]$withThumbs) {
	$list = @()
	if ($null -eq $mgr) { return $list }
	$cur = $mgr.GetCurrentSession()
	$curId = if ($cur) { $cur.SourceAppUserModelId } else { '' }
	$sessions = $mgr.GetSessions()
	foreach ($s in $sessions) {
		try {
			$info = Await-WinRt ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
			$pb = $s.GetPlaybackInfo()
			$tl = $s.GetTimelineProperties()
			$sid = [string]$s.SourceAppUserModelId
			$thumb = $null
			if ($withThumbs -and $info -and $info.Thumbnail) {
				$thumb = Get-SmtcThumb $info.Thumbnail
			}
			$list += @{
				id = $sid
				app = ($sid -replace '\\.exe$','')
				title = if ($info -and $info.Title) { [string]$info.Title } else { 'Unknown Media' }
				artist = if ($info -and $info.Artist) { [string]$info.Artist } else { '' }
				status = ([string]$pb.PlaybackStatus).ToLower()
				pos = [Math]::Round($tl.Position.TotalSeconds, 1)
				dur = [Math]::Round($tl.EndTime.TotalSeconds, 1)
				isCurrent = if ($preferredSessionId) { $sid -eq $preferredSessionId } else { $sid -eq $curId }
				thumb = $thumb
			}
		} catch {}
	}
	return $list
}

function Read-BrowserTabs {
	$tabsOut = @()
	try {
		$root = [System.Windows.Automation.AutomationElement]::RootElement
		$winCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Window)
		$tabCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
		$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)
		foreach ($w in $wins) {
			try {
				$pidVal = [int]$w.Current.ProcessId
				$proc = (Get-Process -Id $pidVal -ErrorAction SilentlyContinue).ProcessName
				if ($proc -notmatch '^(brave|chrome|msedge|firefox|opera)$') { continue }
				$winTitle = [string]$w.Current.Name
				$tabs = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)
				foreach ($t in $tabs) {
					$tName = [string]$t.Current.Name
					if (-not $tName -or $tName -eq 'New Tab') { continue }
					$isSel = $false
					try {
						$sel = $t.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
						if ($sel) { $isSel = [bool]$sel.Current.IsSelected }
					} catch {}
					$tabsOut += @{
						pid = $pidVal
						app = $proc
						winTitle = $winTitle
						title = $tName
						active = $isSel
					}
				}
			} catch {}
		}
	} catch {}
	return $tabsOut
}

function Select-BrowserTab([int]$targetPid, [string]$targetTitle) {
	try {
		$root = [System.Windows.Automation.AutomationElement]::RootElement
		$winCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Window)
		$tabCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
		$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)
		foreach ($w in $wins) {
			if ([int]$w.Current.ProcessId -ne $targetPid) { continue }
			$tabs = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)
			foreach ($t in $tabs) {
				if ([string]$t.Current.Name -eq $targetTitle) {
					try {
						$sel = $t.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
						if ($sel) { $sel.Select(); return $true }
					} catch {}
				}
			}
		}
	} catch {}
	return $false
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
	if (-not $line.Trim()) { continue }
	try {
		$req = $line | ConvertFrom-Json
		$res = @{ id = [string]$req.id }
		if ($req.cmd -eq 'control') {
			$sid = if ($req.sessionId) { [string]$req.sessionId } elseif ($preferredSessionId) { $preferredSessionId } else { $null }
			if ($req.action -eq 'selectSession') {
				$preferredSessionId = [string]$req.sessionId
			} elseif ($mgr) {
				$sessions = $mgr.GetSessions()
				$target = $null
				if ($sid) { $target = $sessions | Where-Object { $_.SourceAppUserModelId -eq $sid } | Select-Object -First 1 }
				if ($null -eq $target) { $target = $mgr.GetCurrentSession() }
				if ($null -eq $target -and $sessions.Count -gt 0) { $target = $sessions[0] }
				if ($target) {
					switch ($req.action) {
						'playPause' { Await-WinRt ($target.TryTogglePlayPauseAsync()) ([bool]) | Out-Null }
						'prev' { Await-WinRt ($target.TrySkipPreviousAsync()) ([bool]) | Out-Null }
						'next' { Await-WinRt ($target.TrySkipNextAsync()) ([bool]) | Out-Null }
						'seekBack10' {
							$pos = $target.GetTimelineProperties().Position
							$ticks = [Math]::Max([long]0, $pos.Ticks - [TimeSpan]::FromSeconds(10).Ticks)
							Await-WinRt ($target.TryChangePlaybackPositionAsync($ticks)) ([bool]) | Out-Null
						}
						'seekForward10' {
							$tl = $target.GetTimelineProperties()
							$ticks = $tl.Position.Ticks + [TimeSpan]::FromSeconds(10).Ticks
							if ($tl.EndTime.Ticks -gt 0 -and $ticks -gt $tl.EndTime.Ticks) { $ticks = $tl.EndTime.Ticks }
							Await-WinRt ($target.TryChangePlaybackPositionAsync($ticks)) ([bool]) | Out-Null
						}
					}
					Start-Sleep -Milliseconds 90
				}
			}
			$res.sessions = Read-SmtcSessions $true
			$res.tabs = @()
		} elseif ($req.cmd -eq 'activateTab') {
			Select-BrowserTab ([int]$req.pid) ([string]$req.tabTitle) | Out-Null
			$res.sessions = @()
			$res.tabs = @()
		} else {
			$res.sessions = Read-SmtcSessions ([bool]$req.withThumbs)
			$res.tabs = Read-BrowserTabs
		}
		Write-Output ($res | ConvertTo-Json -Depth 5 -Compress)
	} catch {
		$errRes = @{ id = if ($req.id) { [string]$req.id } else { '' }; error = $_.Exception.Message }
		Write-Output ($errRes | ConvertTo-Json -Compress)
	}
}
`;

export class AthenaMediaMainService extends Disposable implements IAthenaMediaService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeMediaState = this._register(new Emitter<IMediaState>());
	readonly onDidChangeMediaState = this._onDidChangeMediaState.event;

	private worker: ChildProcessWithoutNullStreams | undefined;
	private workerBuffer = '';
	private seq = 0;
	private readonly pending = new Map<string, { resolve: (res: WorkerResponse) => void; timer: ReturnType<typeof setTimeout> }>();

	private activeSessionId: string | undefined;
	private pipSourceId: string | undefined;
	private lastTabs: WorkerBrowserTabRaw[] = [];
	private lastIncludeThumbnails = false;
	private readonly cachedWindowThumbs = new Map<string, string>();
	private readonly cachedTabThumbs = new Map<string, string>();

	constructor(
		@ILogService private readonly logService: ILogService,
	) {
		super();
		// Pre-warm hidden PowerShell WinRT worker so first sidebar open / status bar click is instant.
		this.ensureWorker();
	}

	getSelectedPipSourceId(): string | undefined {
		return this.pipSourceId;
	}

	private ensureWorker(): ChildProcessWithoutNullStreams | undefined {
		if (process.platform !== 'win32') {
			return undefined;
		}
		if (this.worker && !this.worker.killed) {
			return this.worker;
		}
		const encoded = Buffer.from(WIN_MEDIA_WORKER_SCRIPT, 'utf16le').toString('base64');
		const child = spawn(
			'powershell.exe',
			['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
			{ windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
		);
		this.workerBuffer = '';
		child.stdout.on('data', (chunk: Buffer) => {
			this.workerBuffer += chunk.toString('utf8');
			let idx: number;
			while ((idx = this.workerBuffer.indexOf('\n')) >= 0) {
				const line = this.workerBuffer.slice(0, idx).trim();
				this.workerBuffer = this.workerBuffer.slice(idx + 1);
				if (!line) {
					continue;
				}
				try {
					const msg = JSON.parse(line) as WorkerResponse;
					const waiter = this.pending.get(msg.id);
					if (waiter) {
						clearTimeout(waiter.timer);
						this.pending.delete(msg.id);
						waiter.resolve(msg);
					}
				} catch {
					// Ignore non-JSON worker lines
				}
			}
		});
		child.stderr.on('data', (chunk: Buffer) => {
			this.logService.trace('[Athena.Media worker]', chunk.toString('utf8').trim());
		});
		child.on('exit', () => {
			if (this.worker === child) {
				this.worker = undefined;
			}
			for (const [id, waiter] of this.pending) {
				clearTimeout(waiter.timer);
				this.pending.delete(id);
				waiter.resolve({ id, error: 'Media worker stopped' });
			}
		});
		this.worker = child;
		return child;
	}

	private requestWorker(payload: Record<string, unknown>): Promise<WorkerResponse> {
		const proc = this.ensureWorker();
		if (!proc) {
			return Promise.resolve({ id: '', sessions: [], tabs: [] });
		}
		const id = String(++this.seq);
		return new Promise(resolve => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				resolve({ id, error: 'Media worker timeout' });
			}, 4500);
			this.pending.set(id, { resolve, timer });
			proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`, 'utf8');
		});
	}

	private normalizeStatus(raw?: string): MediaPlaybackStatus {
		if (raw === 'playing') { return 'playing'; }
		if (raw === 'paused') { return 'paused'; }
		if (raw === 'stopped' || raw === 'closed') { return 'stopped'; }
		return 'unknown';
	}

	private toArray<T>(raw: T | readonly T[] | null | undefined): T[] {
		if (!raw) {
			return [];
		}
		return Array.isArray(raw) ? [...raw] : [raw as T];
	}

	private mapSessions(raw?: WorkerSessionRaw | readonly WorkerSessionRaw[] | null): IMediaSession[] {
		return this.toArray(raw).map(s => ({
			id: s.id || 'unknown',
			appName: s.app || 'Media',
			title: s.title || 'Unknown Media',
			artist: s.artist || '',
			status: this.normalizeStatus(s.status),
			positionSec: typeof s.pos === 'number' ? s.pos : 0,
			durationSec: typeof s.dur === 'number' ? s.dur : 0,
			isCurrent: Boolean(s.isCurrent),
			thumbnailDataUrl: typeof s.thumb === 'string' && s.thumb.startsWith('data:') ? s.thumb : undefined,
		}));
	}

	private async collectWindowsAndTabs(rawTabs: readonly WorkerBrowserTabRaw[] = [], includeThumbnails = false): Promise<IMediaWindowTab[]> {
		const sources = await desktopCapturer.getSources({
			types: ['window'],
			thumbnailSize: includeThumbnails ? { width: 320, height: 180 } : { width: 0, height: 0 },
		});

		const filteredWindows = sources.filter(s => s.name && !s.name.includes('Athena.IDE') && s.name !== 'Program Manager');
		const entries: IMediaWindowTab[] = [];
		const matchedWindowIds = new Set<string>();

		if (includeThumbnails) {
			for (const w of filteredWindows) {
				if (!w.thumbnail.isEmpty()) {
					this.cachedWindowThumbs.set(w.id, w.thumbnail.toDataURL());
				}
			}
		}

		// Group browser tabs against matching desktopCapturer browser windows so every tab stays visible with its screen preview.
		for (let i = 0; i < rawTabs.length; i++) {
			const tab = rawTabs[i];
			const title = tab.title?.trim();
			if (!title) {
				continue;
			}
			const winMatch = filteredWindows.find(w =>
				(tab.winTitle && w.name === tab.winTitle) ||
				w.name.toLowerCase().includes(title.toLowerCase()) ||
				(tab.app && w.name.toLowerCase().includes(tab.app.toLowerCase()))
			) ?? filteredWindows[0];
			if (!winMatch) {
				continue;
			}
			matchedWindowIds.add(winMatch.id);
			const winThumb = includeThumbnails
				? ((!winMatch.thumbnail.isEmpty() ? winMatch.thumbnail.toDataURL() : undefined) ?? this.cachedWindowThumbs.get(winMatch.id))
				: undefined;
			const tabKey = `${tab.pid ?? 0}:${title}`;
			if (includeThumbnails && tab.active && winThumb) {
				this.cachedTabThumbs.set(tabKey, winThumb);
			}
			entries.push({
				id: `tab:${tab.pid ?? 0}:${i}:${title}`,
				windowSourceId: winMatch.id,
				title,
				appName: tab.app || 'Browser',
				kind: 'browser-tab',
				active: Boolean(tab.active),
				processId: tab.pid,
				thumbnailDataUrl: includeThumbnails ? (this.cachedTabThumbs.get(tabKey) ?? winThumb) : undefined,
			});
		}

		for (const w of filteredWindows) {
			const thumb = includeThumbnails
				? ((!w.thumbnail.isEmpty() ? w.thumbnail.toDataURL() : undefined) ?? this.cachedWindowThumbs.get(w.id))
				: undefined;
			entries.push({
				id: w.id,
				windowSourceId: w.id,
				title: w.name,
				appName: 'Window',
				kind: 'window',
				active: !matchedWindowIds.has(w.id) || w.id === this.pipSourceId,
				thumbnailDataUrl: thumb,
			});
		}
		return entries;
	}

	async getMediaState(includeThumbnails = false): Promise<IMediaState> {
		this.lastIncludeThumbnails = includeThumbnails;
		const workerRes = await this.requestWorker({ cmd: 'state', withThumbs: includeThumbnails });
		const sessions = this.mapSessions(workerRes.sessions);
		const current = sessions.find(s => s.isCurrent) ?? sessions[0];
		if (current) {
			this.activeSessionId = current.id;
		}
		const freshTabs = this.toArray(workerRes.tabs);
		if (freshTabs.length > 0 || !workerRes.error) {
			this.lastTabs = freshTabs;
		}
		const windowsAndTabs = await this.collectWindowsAndTabs(this.lastTabs, includeThumbnails);
		return {
			sessions,
			windowsAndTabs,
			activeSessionId: this.activeSessionId,
			pipSourceId: this.pipSourceId,
			error: workerRes.error,
		};
	}

	async controlSession(action: MediaControlAction, sessionId?: string): Promise<IMediaState> {
		if (action === 'selectSession' && sessionId) {
			this.activeSessionId = sessionId;
		}
		const targetId = sessionId ?? this.activeSessionId;
		const workerRes = await this.requestWorker({ cmd: 'control', action, sessionId: targetId });
		const sessions = this.mapSessions(workerRes.sessions);
		const current = sessions.find(s => s.isCurrent) ?? sessions[0];
		if (current) {
			this.activeSessionId = current.id;
		}
		const nextState: IMediaState = {
			sessions,
			windowsAndTabs: await this.collectWindowsAndTabs(this.lastTabs, this.lastIncludeThumbnails),
			activeSessionId: this.activeSessionId,
			pipSourceId: this.pipSourceId,
			error: workerRes.error,
		};
		this._onDidChangeMediaState.fire(nextState);
		return nextState;
	}

	async selectPipSource(sourceId?: string, processId?: number, tabTitle?: string): Promise<void> {
		this.pipSourceId = sourceId;
		if (processId && tabTitle) {
			await this.requestWorker({ cmd: 'activateTab', pid: processId, tabTitle });
		}
	}

	override dispose(): void {
		try {
			this.worker?.kill();
		} catch {
			// Ignore shutdown kill errors
		}
		super.dispose();
	}
}

