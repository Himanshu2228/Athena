param(
    [string]$WorkspacePath = ''
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$IdeDir = Join-Path $RepoRoot 'Athena.IDE'
$CodeBat = Join-Path $IdeDir 'scripts\code.bat'
$McpOut = Join-Path $RepoRoot 'Athena.MCP\out\mcpClient.js'
$DevUserDataDir = 'C:\Users\Admin\.athena-ide-dev'
$DevExtensionsDir = 'C:\Users\Admin\.athena-ide-extensions-dev'

if (-not (Test-Path $CodeBat)) {
    throw "Launch script not found: $CodeBat"
}
if (-not (Test-Path $McpOut)) {
    throw "Athena.MCP compiled output not found at $McpOut. Run scripts/setup-athena-dev.ps1 first."
}

# Ensure dev directories exist
foreach ($d in @($DevUserDataDir, $DevExtensionsDir)) {
    if (-not (Test-Path $d)) {
        New-Item -ItemType Directory -Path $d -Force | Out-Null
    }
}

# Detect already-running development instance
$existing = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.CommandLine -and $_.CommandLine -like "*$DevUserDataDir*"
}
if ($existing) {
    Write-Host "Athena.IDE development instance is already running (PID: $($existing.ProcessId -join ', '))." -ForegroundColor Yellow
    exit 0
}

$argsList = @(
    "--user-data-dir", "`"$DevUserDataDir`"",
    "--extensions-dir", "`"$DevExtensionsDir`""
)
if ($WorkspacePath -and (Test-Path $WorkspacePath)) {
    $resolvedWs = (Resolve-Path $WorkspacePath).Path
    $argsList += "`"$resolvedWs`""
}

Write-Host "Launching Athena.IDE (Development) from $IdeDir..." -ForegroundColor Cyan
Write-Host "  User Data : $DevUserDataDir" -ForegroundColor Gray
Write-Host "  Extensions: $DevExtensionsDir" -ForegroundColor Gray

$env:ATHENA_DEV_MODE = '1'
$env:ATHENA_REPO_ROOT = $RepoRoot

$proc = Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"`"$CodeBat`" $($argsList -join ' ')`"" -WorkingDirectory $IdeDir -PassThru
Write-Host "[OK] Launched Athena.IDE dev process (PID: $($proc.Id))" -ForegroundColor Green
