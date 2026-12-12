param(
    [switch]$ForceInstall
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$IdeDir = Join-Path $RepoRoot 'Athena.IDE'
$McpDir = Join-Path $RepoRoot 'Athena.MCP'
$ChatExtDir = Join-Path $IdeDir 'extensions\athena-chat'
$DevUserDataDir = 'C:\Users\Admin\.athena-ide-dev'
$DevExtensionsDir = 'C:\Users\Admin\.athena-ide-extensions-dev'

Write-Host '=== Athena.IDE Development Environment Setup ===' -ForegroundColor Cyan

# 1. Check Node.js, pnpm, Git
foreach ($cmd in @('node', 'pnpm', 'git')) {
    $found = Get-Command $cmd -ErrorAction SilentlyContinue
    if (-not $found) {
        throw "Required tool '$cmd' was not found in PATH."
    }
    $ver = & $cmd --version 2>$null
    Write-Host "[OK] $cmd ($ver)" -ForegroundColor Green
}

# 2. Check repository structure
foreach ($dir in @($IdeDir, $McpDir, $ChatExtDir)) {
    if (-not (Test-Path $dir)) {
        throw "Missing expected directory: $dir"
    }
}
Write-Host '[OK] Repository structure verified' -ForegroundColor Green

# 3. Install Athena.IDE dependencies only if required
$IdeNodeModules = Join-Path $IdeDir 'node_modules'
if ($ForceInstall -or -not (Test-Path $IdeNodeModules)) {
    Write-Host 'Installing Athena.IDE dependencies via pnpm...' -ForegroundColor Yellow
    Push-Location $IdeDir
    try {
        pnpm install
        if ($LASTEXITCODE -ne 0) { throw "pnpm install failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }
} else {
    Write-Host '[OK] Athena.IDE/node_modules already present (skipping install)' -ForegroundColor Green
}

# 4. Build Athena.MCP and verify output
Write-Host 'Building Athena.MCP...' -ForegroundColor Yellow
Push-Location $McpDir
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Athena.MCP build failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$McpOut = Join-Path $McpDir 'out\mcpClient.js'
if (-not (Test-Path $McpOut)) {
    throw "Athena.MCP output missing: $McpOut"
}
Write-Host "[OK] Athena.MCP built: $McpOut" -ForegroundColor Green

# 5. Verify athena-chat compilation
$TscBin = Join-Path $IdeDir 'node_modules\.bin\tsc.cmd'
if (-not (Test-Path $TscBin)) {
    $TscBin = Join-Path $RepoRoot 'Athena.Website\node_modules\.bin\tsc.cmd'
}
if (Test-Path $TscBin) {
    Write-Host 'Compiling athena-chat extension...' -ForegroundColor Yellow
    & $TscBin -p $ChatExtDir
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "athena-chat tsc exited with code $LASTEXITCODE. Ensure Athena.IDE dependencies are installed."
    } else {
        Write-Host '[OK] athena-chat compiled' -ForegroundColor Green
    }
}

# 6. Create isolated development directories (never touch production)
foreach ($devDir in @($DevUserDataDir, $DevExtensionsDir)) {
    if (-not (Test-Path $devDir)) {
        New-Item -ItemType Directory -Path $devDir -Force | Out-Null
        Write-Host "[OK] Created dev directory: $devDir" -ForegroundColor Green
    } else {
        Write-Host "[OK] Dev directory exists: $devDir" -ForegroundColor Green
    }
}

Write-Host '=== Setup Complete ===' -ForegroundColor Cyan
