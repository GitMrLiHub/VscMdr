[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$vscProject = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$vscLock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'language-pack.lock.json') -Encoding UTF8 -Raw | ConvertFrom-Json
$vscCache = Join-Path $vscProject ('.tools\language-packs\zh-hans-' + $vscLock.version + '.vsix')
if (-not (Test-Path -LiteralPath $vscCache)) {
    New-Item -ItemType Directory -Force -Path (Split-Path $vscCache -Parent) | Out-Null
    Invoke-WebRequest -Uri $vscLock.url -OutFile $vscCache -UseBasicParsing
}
if ((Get-FileHash -LiteralPath $vscCache -Algorithm SHA256).Hash.ToLowerInvariant() -ne $vscLock.sha256) { throw 'Chinese language pack checksum mismatch.' }
$vscOutput = [IO.Path]::GetFullPath($OutputDirectory)
$vscTarget = Join-Path $vscOutput ('extensions\' + $vscLock.directory)
New-Item -ItemType Directory -Force -Path $vscTarget | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $vscOutput 'defaults') | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$vscZip = [IO.Compression.ZipFile]::OpenRead($vscCache)
try {
    foreach ($vscFile in $vscLock.files) {
        $vscEntry = $vscZip.GetEntry('extension/' + $vscFile)
        if (-not $vscEntry) { throw ('Missing language pack asset: ' + $vscFile) }
        $vscDestination = [IO.Path]::GetFullPath((Join-Path $vscTarget $vscFile))
        if (-not $vscDestination.StartsWith($vscTarget + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid language pack asset path.' }
        New-Item -ItemType Directory -Force -Path (Split-Path $vscDestination -Parent) | Out-Null
        [IO.Compression.ZipFileExtensions]::ExtractToFile($vscEntry, $vscDestination, $true)
    }
} finally { $vscZip.Dispose() }
$vscManifest = Get-Content -LiteralPath (Join-Path $vscTarget 'package.json') -Encoding UTF8 -Raw | ConvertFrom-Json
if ($vscManifest.version -ne $vscLock.version -or $vscManifest.name -ne 'vscode-language-pack-zh-hans' -or $vscManifest.publisher.ToLowerInvariant() -ne 'ms-ceintl' -or $vscManifest.main -or $vscManifest.browser) { throw 'Unexpected language pack manifest.' }
$vscLocalization = @($vscManifest.contributes.localizations | Where-Object {$_.languageId -eq 'zh-cn'})
if ($vscLocalization.Count -ne 1) { throw 'Missing Simplified Chinese localization.' }
$vscTranslations = [ordered]@{}
foreach ($vscTranslation in $vscLocalization[0].translations) {
    $vscRelative = $vscTranslation.path -replace '^\./', ''
    if ($vscLock.files -notcontains $vscRelative) { throw ('Unlisted translation: ' + $vscRelative) }
    $vscTranslations[$vscTranslation.id] = '__VSCMDR_LANGUAGE_PACK_ROOT__/' + $vscRelative
}
$vscMd5 = [Security.Cryptography.MD5]::Create()
try { $vscDigest = ([BitConverter]::ToString($vscMd5.ComputeHash([Text.Encoding]::UTF8.GetBytes($vscLock.id + $vscLock.version)))).Replace('-','').ToLowerInvariant() } finally { $vscMd5.Dispose() }
$vscCatalog = @{ 'zh-cn' = [ordered]@{hash=$vscDigest;label=$vscLocalization[0].localizedLanguageName;extensions=@(@{extensionIdentifier=@{id=$vscLock.id};version=$vscLock.version});translations=$vscTranslations} }
[IO.File]::WriteAllText((Join-Path $vscOutput 'defaults\languagepacks.template.json'), ($vscCatalog | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $vscOutput 'defaults\language-pack.id'), $vscLock.directory, [Text.UTF8Encoding]::new($false))
Write-Output ('Prepared official Chinese language pack ' + $vscLock.version)
