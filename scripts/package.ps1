[CmdletBinding()]
param([switch]$SkipBuild, [switch]$Zip)
$ErrorActionPreference = 'Stop'
$vscRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$vscPackage = Get-Content -LiteralPath (Join-Path $vscRoot 'prototype\package.json') -Encoding UTF8 -Raw | ConvertFrom-Json
$vscVersion = $vscPackage.version
$vscOutput = Join-Path $vscRoot ('dist\VscMdR-' + $vscVersion + '-win-x64')
if (-not $SkipBuild) {
    & npm --prefix (Join-Path $vscRoot 'prototype') run typecheck
    if ($LASTEXITCODE -ne 0) { throw 'Extension typecheck failed.' }
    Push-Location -LiteralPath (Join-Path $vscRoot 'prototype')
    try { & node scripts/build.mjs --release; if ($LASTEXITCODE -ne 0) { throw 'Extension build failed.' } } finally { Pop-Location }
    & (Join-Path $PSScriptRoot 'build-launcher.ps1')
}
if (Test-Path -LiteralPath $vscOutput) {
    $vscResolved = [IO.Path]::GetFullPath($vscOutput)
    $vscExpected = [IO.Path]::GetFullPath((Join-Path $vscRoot ('dist\VscMdR-' + $vscVersion + '-win-x64')))
    if ($vscResolved -ne $vscExpected -or ((Get-Item -LiteralPath $vscOutput -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -or ((Get-Item -LiteralPath (Split-Path $vscOutput -Parent) -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Refusing to clean a redirected release directory.' }
    Get-ChildItem -LiteralPath $vscOutput -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint } | ForEach-Object { throw 'Release directory contains a link.' }
    Remove-Item -LiteralPath $vscResolved -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $vscOutput | Out-Null
Copy-Item -LiteralPath (Join-Path $vscRoot 'build\launcher\VscMdR.exe') -Destination (Join-Path $vscOutput 'VscMdR.exe')
$vscExtension = Join-Path $vscOutput ('extensions\local-vscmdr.vscmdr-prototype-' + $vscVersion)
New-Item -ItemType Directory -Force -Path (Join-Path $vscExtension 'dist\webview') | Out-Null
Copy-Item -LiteralPath (Join-Path $vscRoot 'prototype\package.json') -Destination $vscExtension
foreach ($vscFile in @('extension.cjs','render-worker.cjs')) {
    Copy-Item -LiteralPath (Join-Path $vscRoot ('prototype\dist\' + $vscFile)) -Destination (Join-Path $vscExtension 'dist')
}
foreach ($vscFile in @('main.js','reader.css','code-light.css','code-dark.css','markdown.svg')) {
    Copy-Item -LiteralPath (Join-Path $vscRoot ('prototype\dist\webview\' + $vscFile)) -Destination (Join-Path $vscExtension 'dist\webview')
}
Copy-Item -LiteralPath (Join-Path $vscRoot 'prototype\icons') -Destination (Join-Path $vscExtension 'icons') -Recurse
[IO.File]::WriteAllText((Join-Path $vscExtension 'build.id'), [guid]::NewGuid().ToString('N'), [Text.UTF8Encoding]::new($false))
New-Item -ItemType Directory -Force -Path (Join-Path $vscOutput 'defaults') | Out-Null
Copy-Item -LiteralPath (Join-Path $vscRoot 'prototype\profile-defaults.json') -Destination (Join-Path $vscOutput 'defaults\settings.json')
& (Join-Path $PSScriptRoot 'prepare-language-pack.ps1') -OutputDirectory $vscOutput
Copy-Item -LiteralPath (Join-Path $vscRoot 'USAGE.md') -Destination $vscOutput
& node (Join-Path $PSScriptRoot 'notices.mjs') $vscOutput
if ($LASTEXITCODE -ne 0) { throw 'Dependency notice collection failed.' }
& node (Join-Path $PSScriptRoot 'check-package.mjs') $vscOutput --write
if ($LASTEXITCODE -ne 0) { throw 'Release verification failed.' }
if ($Zip) {
    $vscZip = Join-Path $vscRoot ('dist\VscMdR-' + $vscVersion + '-win-x64.zip')
    Compress-Archive -Path (Join-Path $vscOutput '*') -DestinationPath $vscZip -Force
    Get-Item -LiteralPath $vscZip | Select-Object FullName,Length
}
Write-Output ('Ready: ' + (Join-Path $vscOutput 'VscMdR.exe'))
