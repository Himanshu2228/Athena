$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$IdeDir = Join-Path $RepoRoot 'Athena.IDE'
$McpDir = Join-Path $RepoRoot 'Athena.MCP'
$DevUserDataDir = 'C:\Users\Admin\.athena-ide-dev'
$PidFile = Join-Path $DevUserDataDir 'watch-pids.json'

if (-not (Test-Path $DevUserDataDir)) {
    New-Item -ItemType Directory -Path $DevUserDataDir -Force | Out-Null
}

# Prevent overlapping watchers
if (Test-Path $PidFile) {
    try {
        $oldPids = Get-Content $PidFile -Raw | ConvertFrom-Json
        foreach ($p in @($oldPids.mcpPid, $oldPids.idePid)) {
            if ($p -and (Get-Process -Id $p -ErrorAction SilentlyContinue)) {
                Write-Host "Dev watchers already running (PID $p). Stop them first with STOP-ATHENA-DEV.bat." -ForegroundColor Yellow
                exit 0
            }
        }
    } catch {
        # Ignore stale PID file
    }
}

Write-Host '=== Starting Athena.IDE Development Watchers ===' -ForegroundColor Cyan

$TscBin = Join-Path $IdeDir 'node_modules\.bin\tsc.cmd'
if (-not (Test-Path $TscBin)) {
    $TscBin = Join-Path $RepoRoot 'Athena.Website\node_modules\.bin\tsc.cmd'
}

$mcpProc = $null
if (Test-Path $TscBin) {
    $mcpProc = Start-Process -FilePath $TscBin -ArgumentList "-p `"$McpDir`" --watch --preserveWatchOutput" -WorkingDirectory $McpDir -PassThru -NoNewWindow
    Write-Host "[OK] Athena.MCP watcher started (PID: $($mcpProc.Id))" -ForegroundColor Green
} else {
    Write-Warning "tsc.cmd not found; Athena.MCP watch skipped."
}

$ideProc = $null
if (Test-Path (Join-Path $IdeDir 'node_modules')) {
    $ideProc = Start-Process -FilePath 'pnpm.cmd' -ArgumentList 'run watch' -WorkingDirectory $IdeDir -PassThru -NoNewWindow
    Write-Host "[OK] Athena.IDE root watcher started (PID: $($ideProc.Id))" -ForegroundColor Green
} else {
    Write-Warning "Athena.IDE/node_modules not found; run scripts/setup-athena-dev.ps1 first."
}

@{
    mcpPid = if ($mcpProc) { $mcpProc.Id } else { $null }
    idePid = if ($ideProc) { $ideProc.Id } else { $null }
    startedAt = (Get-Date).ToString('o')
} | ConvertTo-Json | Set-Content $PidFile -Encoding UTF8

Write-Host 'Watchers are running. Press Ctrl+C to stop all watchers.' -ForegroundColor Cyan
try {
    while ($true) {
        Start-Sleep -Seconds 2
    }
} finally {
    foreach ($p in @($mcpProc, $ideProc)) {
        if ($p -and -not $p.HasExited) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        }
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    Write-Host 'All dev watchers stopped.' -ForegroundColor Yellow
}
