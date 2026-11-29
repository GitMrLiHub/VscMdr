[CmdletBinding(SupportsShouldProcess)]
param([switch]$Execute)
$ErrorActionPreference = 'Stop'
$vscRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\')
$vscTargets = @('host\bin', 'host\obj', '.tools\dotnet', '.tools\dotnet-sdk.zip')
$vscProcesses = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('Code.exe','VscMdR.exe','dotnet.exe') })
foreach ($vscParent in @('.tools','prototype\.audit')) {
    $vscDirectory = Join-Path $vscRoot $vscParent
    if (Test-Path -LiteralPath $vscDirectory) {
        Get-ChildItem -LiteralPath $vscDirectory -Directory | Where-Object { $_.Name -match '^(standalone|session|run)-[a-f0-9-]{32,36}$' } | ForEach-Object { $vscTargets += Join-Path $vscParent $_.Name }
    }
}
foreach ($vscRelative in $vscTargets) {
    $vscTarget = [IO.Path]::GetFullPath((Join-Path $vscRoot $vscRelative))
    if (-not $vscTarget.StartsWith($vscRoot + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Cleanup path escapes workspace.' }
    if (-not (Test-Path -LiteralPath $vscTarget)) { continue }
    $vscItem = Get-Item -LiteralPath $vscTarget -Force
    if ($vscItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw ('Linked cleanup target: ' + $vscTarget) }
    $vscItems = if ($vscItem.PSIsContainer) { @(Get-ChildItem -LiteralPath $vscTarget -Recurse -Force) } else { @($vscItem) }
    if ($vscItems | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) { throw ('Linked item below cleanup target: ' + $vscTarget) }
    if ($vscProcesses | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($vscTarget,[StringComparison]::OrdinalIgnoreCase) -or $_.CommandLine -and $_.CommandLine.IndexOf($vscTarget,[StringComparison]::OrdinalIgnoreCase) -ge 0 }) {
        Write-Warning ('In use, skipped: ' + $vscTarget); continue
    }
    $vscBytes = ($vscItems | Where-Object { -not $_.PSIsContainer } | Measure-Object Length -Sum).Sum
    [pscustomobject]@{Path=$vscTarget;Bytes=$vscBytes;Action=$(if($Execute){'Delete'}else{'Preview'})}
    if ($Execute -and $PSCmdlet.ShouldProcess($vscTarget,'Delete generated legacy files')) { Remove-Item -LiteralPath $vscTarget -Recurse -Force }
}
if (-not $Execute) { Write-Output 'Preview only. Add -Execute to remove the listed generated files. VS Code runtime fixtures and user reading state are excluded.' }
