<#
.SYNOPSIS
  One-command launcher for KomaLens-AI (Local FastAPI Engine + Offline Demo Reader).
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host ""
Write-Host "==========================================================" -ForegroundColor DarkGray
Write-Host "  KomaLens-AI — 100% Free Local-First Manga Translator" -ForegroundColor Red
Write-Host "==========================================================" -ForegroundColor DarkGray

$PythonExe = Join-Path $Root "engine\.venv\Scripts\python.exe"
if (-not (Test-Path $PythonExe)) {
    Write-Host "[1/3] Creating Python virtual environment & installing engine deps..." -ForegroundColor Yellow
    py -3.12 -m venv (Join-Path $Root "engine\.venv")
    & $PythonExe -m pip install -r (Join-Path $Root "engine\requirements.txt") -q
}

Write-Host "[1/3] Starting Local FastAPI Inference Engine on http://127.0.0.1:8787 ..." -ForegroundColor Green
$EngineProc = Start-Process -FilePath $PythonExe `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8787" `
    -WorkingDirectory (Join-Path $Root "engine") `
    -PassThru

Write-Host "[2/3] Starting Offline Demo Reader on http://127.0.0.1:5173/src/demo/index.html ..." -ForegroundColor Green
$DemoProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev" `
    -WorkingDirectory (Join-Path $Root "extension") `
    -PassThru

Write-Host ""
Write-Host "[3/3] Chrome Extension Setup (Manifest V3):" -ForegroundColor Cyan
Write-Host "  1. Open Chrome and navigate to: chrome://extensions"
Write-Host "  2. Enable 'Developer mode' (top-right toggle)"
Write-Host "  3. Click 'Load unpacked' and select: $Root\extension\dist"
Write-Host "  4. Open any manga page (or the Demo Reader) and click 'Translate Page'!"
Write-Host ""
Write-Host "Press Ctrl+C to stop both local servers." -ForegroundColor DarkGray

try {
    Wait-Process -Id $EngineProc.Id, $DemoProc.Id
} finally {
    if (-not $EngineProc.HasExited) { Stop-Process -Id $EngineProc.Id -Force }
    if (-not $DemoProc.HasExited) { Stop-Process -Id $DemoProc.Id -Force }
}
