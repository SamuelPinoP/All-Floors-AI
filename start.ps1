<#
.SYNOPSIS
  Starts All Floors AI on this PC and opens the studio in your browser.

.DESCRIPTION
  The app listens on 127.0.0.1 only, so nothing outside this PC can reach it.
  Keep this window open while you use the studio; press Ctrl+C to stop it.
  If the app is already running, this just opens the studio.

  Run setup.ps1 once first. Then:
    powershell -ExecutionPolicy Bypass -File start.ps1
  or double-click start.bat.

.PARAMETER Port
  The port on 127.0.0.1 to use. Default 8000.

.PARAMETER NoBrowser
  Start the app without opening the browser.

.PARAMETER CreateShortcut
  Create the portable copy's per-user Start menu shortcut and exit.
#>
[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)][int]$Port = 8000,
    [switch]$NoBrowser,
    [switch]$CreateShortcut
)

# This file must stay ASCII: Windows PowerShell 5.1 reads a file without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
if ($CreateShortcut) {
    $shortcutScript = Join-Path $Root 'Create Start Menu Shortcut.ps1'
    if (-not (Test-Path -LiteralPath $shortcutScript)) {
        Write-Error 'The Start menu shortcut is available in the portable package.'
        exit 1
    }
    & $shortcutScript
    exit 0
}
$Url = "http://127.0.0.1:$Port"
$python = Join-Path $Root '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) {
    $python = Join-Path $Root 'python\python.exe'
}

function Stop-Start([string]$Problem, [string]$Fix) {
    Write-Host "[!!] $Problem" -ForegroundColor Red
    if ($Fix) { Write-Host "     $Fix" -ForegroundColor Yellow }
    exit 1
}

# What answers on the port: 'app' (this app), 'other' (something else) or 'free'.
function Get-PortOwner {
    try {
        $health = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2 -UseBasicParsing
        if ($health.status -eq 'ok' -and $health.version) { return 'app' }
        return 'other'
    } catch {
        $client = New-Object System.Net.Sockets.TcpClient
        try {
            $connect = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
            if ($connect.AsyncWaitHandle.WaitOne(300) -and $client.Connected) { return 'other' }
            return 'free'
        } finally {
            $client.Close()
        }
    }
}

if (-not (Test-Path $python) -or -not (Test-Path (Join-Path $Root 'frontend\dist\index.html'))) {
    Stop-Start 'All Floors AI is not set up yet.' 'For a source checkout, run setup.ps1. For a portable copy, extract the whole folder again.'
}

switch (Get-PortOwner) {
    'app' {
        Write-Host "All Floors AI is already running at $Url" -ForegroundColor Green
        if (-not $NoBrowser) { Start-Process $Url }
        exit 0
    }
    'other' {
        Stop-Start "Another program is using port $Port." "Close it, or start on another port: powershell -ExecutionPolicy Bypass -File start.ps1 -Port 8001"
    }
}

# Open the browser once the app answers, from a background thread of this
# process, so the server itself runs in the foreground and Ctrl+C reaches it.
$opener = $null
if (-not $NoBrowser) {
    $opener = [powershell]::Create().AddScript({
        param($Url)
        $deadline = (Get-Date).AddSeconds(60)
        while ((Get-Date) -lt $deadline) {
            try {
                Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 1 -UseBasicParsing | Out-Null
                Start-Process $Url
                return
            } catch {
                Start-Sleep -Milliseconds 300
            }
        }
    }).AddArgument($Url)
    $null = $opener.BeginInvoke()
}

Write-Host "Starting All Floors AI at $Url" -ForegroundColor Cyan
Write-Host 'Keep this window open while you use the studio. Press Ctrl+C to stop it.'
try {
    & $python -m uvicorn app.main:app --app-dir (Join-Path $Root 'backend') --host 127.0.0.1 --port $Port
    $code = $LASTEXITCODE
} finally {
    if ($opener) { $opener.Stop(); $opener.Dispose() }
}
exit $code
