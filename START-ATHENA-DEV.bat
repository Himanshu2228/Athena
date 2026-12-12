@echo off
setlocal
cd /d "%~dp0"

echo === Starting Athena.IDE Live Development Environment ===
start "Athena.IDE Dev Watchers" powershell -NoExit -ExecutionPolicy Bypass -File "%~dp0scripts\watch-athena-dev.ps1"

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-athena-dev.ps1" %*
if errorlevel 1 (
    echo [ERROR] Failed to start Athena.IDE development instance.
    pause
    exit /b 1
)

echo [OK] Athena.IDE Development Environment is running.
endlocal
