[CmdletBinding()]
param([string]$CodePath, [string]$FilePath, [string]$DataDirectory)
$ErrorActionPreference = 'Stop'
$vscRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$vscVersion = (Get-Content -LiteralPath (Join-Path $vscRoot 'prototype\package.json') -Encoding UTF8 -Raw | ConvertFrom-Json).version
$vscExe = Join-Path $vscRoot ('dist\VscMdr-' + $vscVersion + '-win-x64\VscMdr.exe')
if (-not (Test-Path -LiteralPath $vscExe)) { throw 'Build first: powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1' }
$vscArguments = @()
if (-not $DataDirectory) { $DataDirectory = Join-Path $vscRoot 'data' }
if ($DataDirectory) { $vscArguments += @('--data-dir', [IO.Path]::GetFullPath($DataDirectory)) }
if ($CodePath) {
    # Piping forces Windows PowerShell to wait for the GUI-subsystem launcher
    # before reading LASTEXITCODE; otherwise a successful start can look failed.
    & $vscExe @vscArguments --code ([IO.Path]::GetFullPath($CodePath)) | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Cannot save the selected VS Code path.' }
}
if ($FilePath) { $vscArguments += @('--open', [IO.Path]::GetFullPath($FilePath)) }
& $vscExe @vscArguments | Out-Host
if ($LASTEXITCODE -ne 0) { throw ('VscMdr exited with code ' + $LASTEXITCODE) }
