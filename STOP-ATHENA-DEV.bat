@echo off
setlocal

echo === Stopping Athena.IDE Development Environment ===
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$devDir = 'C:\Users\Admin\.athena-ide-dev';" ^
  "$pidFile = Join-Path $devDir 'watch-pids.json';" ^
  "if (Test-Path $pidFile) {" ^
  "  try {" ^
  "    $pids = Get-Content $pidFile -Raw | ConvertFrom-Json;" ^
  "    foreach ($p in @($pids.mcpPid, $pids.idePid)) {" ^
  "      if ($p) { taskkill /PID $p /T /F 2>$null | Out-Null }" ^
  "    }" ^
  "  } catch {};" ^
  "  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue;" ^
  "};" ^
  "$devProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and $_.CommandLine -like '*\.athena-ide-dev*' };" ^
  "foreach ($dp in $devProcs) {" ^
  "  taskkill /PID $dp.ProcessId /T /F 2>$null | Out-Null;" ^
  "  Write-Host ('Stopped dev process PID ' + $dp.ProcessId);" ^
  "}"

echo [OK] Development processes stopped. Production Athena.IDE was not touched.
endlocal
