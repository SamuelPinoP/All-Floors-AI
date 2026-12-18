# Create a shortcut for the current Windows user.
[CmdletBinding()]
param([string]$ProgramsDirectory = [Environment]::GetFolderPath('Programs'))

$ErrorActionPreference = 'Stop'
$target = Join-Path $PSScriptRoot 'start.bat'
$shortcutPath = Join-Path $ProgramsDirectory 'All Floors AI.lnk'
$shell = New-Object -ComObject WScript.Shell

if (Test-Path -LiteralPath $shortcutPath) {
    $existing = $shell.CreateShortcut($shortcutPath)
    if ($existing.TargetPath -ne $target) {
        throw 'An All Floors AI shortcut already exists. Remove it before creating one for this folder.'
    }
    Write-Host 'The Start menu shortcut already points to this folder.'
    exit 0
}

$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $target
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Save()
Write-Host 'Created the All Floors AI Start menu shortcut.'
