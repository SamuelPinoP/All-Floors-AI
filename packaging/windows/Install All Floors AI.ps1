# Install an extracted portable package for the current Windows user.
[CmdletBinding()]
param(
    [string]$InstallDirectory = (Join-Path $env:LOCALAPPDATA 'Programs\All Floors AI'),
    [switch]$NoLaunch,
    [switch]$NoShortcut
)

$ErrorActionPreference = 'Stop'
$source = [IO.Path]::GetFullPath($PSScriptRoot)
$destination = [IO.Path]::GetFullPath($InstallDirectory).TrimEnd('\')
$parent = [IO.Path]::GetDirectoryName($destination)
if (-not $parent -or $destination -eq $source) {
    throw 'Choose a separate installation folder.'
}
if (Test-Path -LiteralPath $destination) {
    throw "The installation folder already exists: $destination. Use its start.bat or choose a new folder."
}

# Copy only application files. Projects and local models are left where they are.
$items = @(
    'python', 'backend\app', 'frontend\dist', 'licenses', 'LICENSE', 'README.txt',
    'start.bat', 'start.ps1', 'Create Start Menu Shortcut.ps1',
    'Install All Floors AI.bat', 'Install All Floors AI.ps1'
)
foreach ($item in $items) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $item))) {
        throw "The extracted package is missing $item. Extract the whole ZIP again."
    }
}
New-Item -ItemType Directory -Path $parent -Force | Out-Null
$stage = Join-Path $parent ('.all-floors-install-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
try {
    foreach ($item in $items) {
        $target = Join-Path $stage $item
        $targetParent = [IO.Path]::GetDirectoryName($target)
        New-Item -ItemType Directory -Path $targetParent -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $source $item) -Destination $target -Recurse
    }
    Move-Item -LiteralPath $stage -Destination $destination
} finally {
    if (Test-Path -LiteralPath $stage) {
        $resolvedStage = [IO.Path]::GetFullPath($stage)
        if ([IO.Path]::GetDirectoryName($resolvedStage) -eq $parent -and
            [IO.Path]::GetFileName($resolvedStage).StartsWith('.all-floors-install-')) {
            Remove-Item -LiteralPath $resolvedStage -Recurse -Force
        }
    }
}
Write-Host "Installed All Floors AI in $destination"
if (-not $NoShortcut) {
    try {
        & (Join-Path $destination 'Create Start Menu Shortcut.ps1')
    } catch {
        Write-Warning "The studio was installed, but the Start menu shortcut could not be created. $_"
    }
}
if (-not $NoLaunch) {
    Start-Process -FilePath (Join-Path $destination 'start.bat')
}
