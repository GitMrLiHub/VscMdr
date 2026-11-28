[CmdletBinding()]
param(
    [string]$CodePath,
    [string]$FilePath,
    [switch]$IntegrationTest
)
$ErrorActionPreference = 'Stop'
$vscProjectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (-not (Test-Path -LiteralPath (Join-Path $vscProjectRoot 'dist\extension.cjs'))) {
    throw 'Build the prototype first: npm ci, then npm run build.'
}
if (-not $CodePath) {
    $vscCandidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft VS Code\Code.exe')
    )
    $vscCommand = Get-Command code.cmd -ErrorAction SilentlyContinue
    if ($vscCommand) {
        $vscCandidates += Join-Path (Split-Path (Split-Path $vscCommand.Source -Parent) -Parent) 'Code.exe'
    }
    $CodePath = $vscCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}
if (-not $CodePath) { throw 'VS Code not found. Supply -CodePath with the full path to Code.exe.' }
$vscExe = (Resolve-Path -LiteralPath $CodePath).Path
if ([IO.Path]::GetExtension($vscExe) -ne '.exe') { throw '-CodePath must point to a VS Code executable.' }
$vscProduct = (Get-Item -LiteralPath $vscExe).VersionInfo
if ($vscProduct.ProductName -notmatch 'Visual Studio Code') { throw 'The selected executable is not a Microsoft VS Code installation.' }
if ($vscProduct.ProductVersion -notmatch '^(\d+\.\d+\.\d+)') { throw 'Cannot determine the VS Code version.' }
$vscVersion = [version]$Matches[1]
if ($vscVersion -lt [version]'1.90.0') { throw 'This prototype requires VS Code 1.90.0 or newer.' }
if (Test-Path -LiteralPath (Join-Path (Split-Path $vscExe -Parent) 'data') -PathType Container) {
    throw 'Portable VS Code data overrides the isolation arguments. Use a separate VS Code installation without an adjacent data folder.'
}
if ($FilePath) {
    $vscSource = Get-Item -LiteralPath $FilePath
    if ($vscSource.PSIsContainer -or @('.md', '.markdown', '.mkd') -notcontains $vscSource.Extension.ToLowerInvariant()) {
        throw '-FilePath must point to an existing .md, .markdown or .mkd file.'
    }
    $FilePath = $vscSource.FullName
}

$vscStateRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VscMdr\prototype'
$vscSessionRoot = Join-Path $vscStateRoot ('session-' + [Guid]::NewGuid().ToString('N'))
$vscUserData = Join-Path $vscSessionRoot 'user-data'
$vscUserSettings = Join-Path $vscUserData 'User'
$vscExtensionRoot = Join-Path $vscStateRoot 'extensions'
New-Item -ItemType Directory -Path $vscUserSettings -Force | Out-Null
New-Item -ItemType Directory -Path $vscExtensionRoot -Force | Out-Null
$vscSettings = [ordered]@{
    'files.autoSave' = 'off'
    'files.hotExit' = 'off'
    'window.restoreWindows' = 'none'
    'workbench.startupEditor' = 'none'
    'workbench.editor.enablePreview' = $false
    'workbench.editor.enablePreviewFromQuickOpen' = $false
    'workbench.activityBar.location' = 'hidden'
    'telemetry.telemetryLevel' = 'off'
    'update.mode' = 'none'
    'extensions.autoUpdate' = $false
    'extensions.autoCheckUpdates' = $false
    'extensions.ignoreRecommendations' = $true
    'workbench.enableExperiments' = $false
    'workbench.settings.enableNaturalLanguageSearch' = $false
    'workbench.editorAssociations' = @{
        '*.[mM][dD]' = 'vscmdr.reader'
        '*.[mM][aA][rR][kK][dD][oO][wW][nN]' = 'vscmdr.reader'
        '*.[mM][kK][dD]' = 'vscmdr.reader'
    }
    'files.readonlyInclude' = @{
        '**/*.[mM][dD]' = $true
        '**/*.[mM][aA][rR][kK][dD][oO][wW][nN]' = $true
        '**/*.[mM][kK][dD]' = $true
    }
}
if ($vscVersion -ge [version]'1.104.0') { $vscSettings['chat.disableAIFeatures'] = $true }
[IO.File]::WriteAllText(
    (Join-Path $vscUserSettings 'settings.json'),
    ($vscSettings | ConvertTo-Json -Depth 5),
    [Text.UTF8Encoding]::new($false)
)
$vscOldMode = $env:VSCMDR_P0
$vscOldFile = $env:VSCMDR_P0_FILE
$vscOldSession = $env:VSCMDR_P0_SESSION
$vscInheritedEnvironment = @{}
Get-ChildItem Env: | Where-Object { $_.Name.StartsWith('VSCODE_', [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object {
    $vscInheritedEnvironment[$_.Name] = $_.Value
}
$vscOldElectronMode = $env:ELECTRON_RUN_AS_NODE
$vscOldIntegration = $env:VSCMDR_INTEGRATION
$vscOldReport = $env:VSCMDR_INTEGRATION_REPORT
try {
    foreach ($vscEnvironmentName in $vscInheritedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($vscEnvironmentName, $null, 'Process')
    }
    $env:ELECTRON_RUN_AS_NODE = $null
    $env:VSCMDR_P0 = '1'
    $env:VSCMDR_P0_FILE = $FilePath
    $env:VSCMDR_P0_SESSION = $vscSessionRoot
    $env:VSCMDR_INTEGRATION = $null
    $env:VSCMDR_INTEGRATION_REPORT = $null
    $vscArguments = @(
        '--new-window',
        '--user-data-dir', $vscUserData,
        '--extensions-dir', $vscExtensionRoot,
        ('--extensionDevelopmentPath=' + $vscProjectRoot)
    )
    if ($IntegrationTest) {
        if (-not $FilePath) { throw '-IntegrationTest requires -FilePath pointing to the supplied demonstration Markdown.' }
        $env:VSCMDR_INTEGRATION = '1'
        $env:VSCMDR_INTEGRATION_REPORT = Join-Path $vscSessionRoot 'integration-result.json'
        $vscArguments += '--extensionTestsPath=' + (Join-Path $vscProjectRoot 'tests\vscode\run.cjs')
        Write-Output ('Integration report: ' + $env:VSCMDR_INTEGRATION_REPORT)
    }
    Write-Output ('Prototype session: ' + $vscSessionRoot)
    & $vscExe @vscArguments
} finally {
    $env:VSCMDR_P0 = $vscOldMode
    $env:VSCMDR_P0_FILE = $vscOldFile
    $env:VSCMDR_P0_SESSION = $vscOldSession
    foreach ($vscEnvironmentName in $vscInheritedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($vscEnvironmentName, $vscInheritedEnvironment[$vscEnvironmentName], 'Process')
    }
    $env:ELECTRON_RUN_AS_NODE = $vscOldElectronMode
    $env:VSCMDR_INTEGRATION = $vscOldIntegration
    $env:VSCMDR_INTEGRATION_REPORT = $vscOldReport
}
