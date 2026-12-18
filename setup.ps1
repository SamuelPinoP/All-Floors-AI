<#
.SYNOPSIS
  Sets up All Floors AI on this PC: the Python backend, the studio and, if you want, the local model.

.DESCRIPTION
  Safe to run again at any time; it only redoes what is missing or out of date.
  Needs no administrator rights. Everything stays inside this folder:
  .venv (Python packages), frontend\node_modules and frontend\dist (the studio),
  and .runtime (the optional local model).

  Run it from PowerShell:
    powershell -ExecutionPolicy Bypass -File setup.ps1

.PARAMETER Dev
  Also install the contributor tools (ruff) that the checks in CONTRIBUTING.md use.

.PARAMETER Model
  Download the local model (more than 6 GB) without asking.

.PARAMETER SkipModel
  Don't download the local model and don't ask. The app works without it.
#>
[CmdletBinding()]
param(
    [switch]$Dev,
    [switch]$Model,
    [switch]$SkipModel
)

# This file must stay ASCII: Windows PowerShell 5.1 reads a file without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$MinPython = [version]'3.11'
$MinNode = [version]'20.0'

function Write-Step([string]$Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "   [ok] $Text" -ForegroundColor Green }
function Stop-Setup([string]$Problem, [string]$Fix) {
    Write-Host "`n   [!!] $Problem" -ForegroundColor Red
    if ($Fix) { Write-Host "        $Fix" -ForegroundColor Yellow }
    exit 1
}
function Invoke-Native([string]$What, [scriptblock]$Command) {
    & $Command
    if ($LASTEXITCODE -ne 0) { Stop-Setup "$What failed (exit code $LASTEXITCODE)." 'Read the messages above, fix the cause and run setup again.' }
}

# The version a command reports, or $null when the command is missing or is the Microsoft Store stub.
function Get-ToolVersion([string]$Exe, [string[]]$Arguments) {
    if (-not (Get-Command $Exe -ErrorAction SilentlyContinue)) { return $null }
    try {
        $out = (& $Exe @Arguments 2>$null | Out-String).Trim()
    } catch {
        return $null
    }
    if ($LASTEXITCODE -ne 0 -or -not $out) { return $null }
    $match = [regex]::Match($out, '(\d+)\.(\d+)(\.(\d+))?')
    if (-not $match.Success) { return $null }
    return [version]$match.Value
}

Write-Host 'All Floors AI setup' -ForegroundColor White
Write-Host "Folder: $Root"

# 1. Python ---------------------------------------------------------------
Write-Step 'Checking Python'
$python = $null
foreach ($candidate in @(@{ Exe = 'python'; Pre = @() }, @{ Exe = 'py'; Pre = @('-3') })) {
    $found = Get-ToolVersion $candidate.Exe ($candidate.Pre + @('-c', 'import sys; print(sys.version.split()[0])'))
    if ($found -and $found -ge $MinPython) { $python = $candidate; Write-Ok "Python $found"; break }
}
if (-not $python) {
    Stop-Setup "Python $MinPython or newer was not found." ("Install it from https://www.python.org/downloads/ (tick 'Add python.exe to PATH') " +
        'or run: winget install Python.Python.3.13 . Then open a new PowerShell window and run setup again.')
}

# 2. Node.js --------------------------------------------------------------
Write-Step 'Checking Node.js'
$node = Get-ToolVersion 'node' @('--version')
if (-not $node -or $node -lt $MinNode) {
    $seen = if ($node) { " (found $node)" } else { '' }
    Stop-Setup "Node.js $MinNode or newer was not found$seen." ('Install the LTS version from https://nodejs.org ' +
        'or run: winget install OpenJS.NodeJS.LTS . Then open a new PowerShell window and run setup again.')
}
Write-Ok "Node.js $node"

# 3. Backend --------------------------------------------------------------
Write-Step 'Installing the backend into .venv'
$venvPython = Join-Path $Root '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPython)) {
    Invoke-Native 'Creating .venv' { & $python.Exe @($python.Pre + @('-m', 'venv', (Join-Path $Root '.venv'))) }
    Write-Ok 'Created .venv'
} else {
    Write-Ok '.venv already exists'
}
$requirements = if ($Dev) { 'backend\requirements-dev.txt' } else { 'backend\requirements.txt' }
Invoke-Native 'Installing the Python packages' {
    & $venvPython -m pip install --disable-pip-version-check --quiet -r (Join-Path $Root $requirements)
}
Write-Ok "Installed $requirements"

# 4. Studio ---------------------------------------------------------------
Write-Step 'Installing and building the studio'
$frontend = Join-Path $Root 'frontend'
$lock = Join-Path $frontend 'package-lock.json'
$installed = Join-Path $frontend 'node_modules\.package-lock.json'
if ((Test-Path $installed) -and ((Get-Item $installed).LastWriteTime -ge (Get-Item $lock).LastWriteTime)) {
    Write-Ok 'The studio packages are up to date'
} else {
    Invoke-Native 'Installing the studio packages' { npm --prefix $frontend ci --no-audit --no-fund --loglevel=error }
    Write-Ok 'Installed the studio packages'
}
Invoke-Native 'Building the studio' { npm --prefix $frontend run build --silent }
Write-Ok 'Built the studio into frontend\dist'

# 5. Local model (optional) -----------------------------------------------
Write-Step 'Local model (optional)'
$weights = Join-Path $Root '.runtime\models\Qwen3VL-8B-Instruct-Q4_K_M.gguf'
$server = Join-Path $Root '.runtime\llama\llama-server.exe'
if ((Test-Path $weights) -and (Test-Path $server)) {
    Write-Ok 'The local model is installed'
} elseif ($SkipModel) {
    Write-Ok 'Skipped. The app runs with its deterministic planner until you install the model.'
} else {
    $download = [bool]$Model
    if (-not $download -and -not $env:CI) {
        Write-Host '   The app works without it, using a deterministic planner that is labelled NO AI.'
        Write-Host '   The local model is llama.cpp (CUDA 12.4) with Qwen3-VL 8B: more than 6 GB from GitHub and Hugging Face,'
        Write-Host '   kept in .runtime. It needs an NVIDIA GPU with 8 GB of VRAM.'
        $answer = Read-Host '   Download it now? [y/N]'
        $download = $answer -match '^(y|yes)$'
    }
    if ($download) {
        $gitBashCandidates = @()
        if ($env:ProgramFiles) {
            $gitBashCandidates += Join-Path $env:ProgramFiles 'Git\bin\bash.exe'
        }
        if ($env:LOCALAPPDATA) {
            $gitBashCandidates += Join-Path $env:LOCALAPPDATA 'Programs\Git\bin\bash.exe'
        }
        $gitCommand = Get-Command git -ErrorAction SilentlyContinue
        if ($gitCommand -and $gitCommand.Source) {
            $gitRoot = Split-Path (Split-Path $gitCommand.Source -Parent) -Parent
            $gitBashCandidates += Join-Path $gitRoot 'bin\bash.exe'
        }
        $bashPath = $gitBashCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
        if (-not $bashPath) {
            Stop-Setup 'The model download needs Git Bash, which was not found.' 'Install Git for Windows from https://git-scm.com, then run: powershell -ExecutionPolicy Bypass -File setup.ps1 -Model'
        }
        $previousPath = $env:PATH
        $env:PATH = "$(Join-Path $Root '.venv\Scripts');$previousPath"
        Push-Location $Root
        try {
            & $bashPath './scripts/setup-local-model.sh'
            $modelSetupExitCode = $LASTEXITCODE
        } finally {
            Pop-Location
            $env:PATH = $previousPath
        }
        if ($modelSetupExitCode -ne 0) {
            Stop-Setup 'Downloading the local model failed.' 'Read the messages above, fix the cause and run setup again.'
        }
        Write-Ok 'Installed the local model'
    } else {
        Write-Ok 'Skipped. To add it later: powershell -ExecutionPolicy Bypass -File setup.ps1 -Model'
    }
}

Write-Host "`nSetup finished. Start the app with:" -ForegroundColor Green
Write-Host '   powershell -ExecutionPolicy Bypass -File start.ps1     (or double-click start.bat)'
exit 0
