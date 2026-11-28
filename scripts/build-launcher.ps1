[CmdletBinding()]
param([string]$OutputDirectory, [switch]$TestRegistration)
$ErrorActionPreference = 'Stop'
$vscRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $vscRoot 'build\launcher' }
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$vscVswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (-not (Test-Path -LiteralPath $vscVswhere)) { throw 'Install Visual Studio Build Tools with the C++ desktop workload.' }
$vscVs = & $vscVswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vscVs) { throw 'No MSVC x64 toolchain found.' }
$vscBatch = Join-Path $OutputDirectory 'compile.cmd'
$vscTestBuild = if ($TestRegistration) { @"
if errorlevel 1 exit /b 1
cl.exe /nologo /std:c++17 /EHsc /utf-8 /W4 /MT /O1 /Fo"$OutputDirectory\registration-tests.obj" /Fe"$OutputDirectory\registration-tests.exe" "$vscRoot\tests\native-registration.cpp" /link /SUBSYSTEM:CONSOLE user32.lib shell32.lib ole32.lib advapi32.lib comdlg32.lib version.lib uuid.lib runtimeobject.lib
"@ } else { '' }
$vscText = @"
@echo off
call "$vscVs\VC\Auxiliary\Build\vcvars64.bat" >nul
if errorlevel 1 exit /b 1
rc.exe /nologo /i"$vscRoot\launcher" /fo"$OutputDirectory\version.res" "$vscRoot\launcher\version.rc"
if errorlevel 1 exit /b 1
cl.exe /nologo /std:c++17 /EHsc /utf-8 /W4 /MT /O1 /Gy /Gw /Fo"$OutputDirectory\main.obj" /Fe"$OutputDirectory\VscMdr.exe" "$vscRoot\launcher\main.cpp" "$OutputDirectory\version.res" /link /SUBSYSTEM:WINDOWS /OPT:REF /OPT:ICF /MANIFEST:EMBED /MANIFESTINPUT:"$vscRoot\launcher\app.manifest" user32.lib shell32.lib ole32.lib advapi32.lib comdlg32.lib version.lib uuid.lib runtimeobject.lib
$vscTestBuild
exit /b %errorlevel%
"@
[IO.File]::WriteAllText($vscBatch, $vscText, [Text.Encoding]::Default)
Push-Location -LiteralPath $OutputDirectory
try { & $env:ComSpec /d /c $vscBatch; if ($LASTEXITCODE -ne 0) { throw 'Native launcher build failed.' } }
finally { Pop-Location }
Write-Output ('Native launcher: ' + (Join-Path $OutputDirectory 'VscMdr.exe'))
if ($TestRegistration) {
    & (Join-Path $OutputDirectory 'registration-tests.exe')
    if ($LASTEXITCODE -ne 0) { throw 'Native registration tests failed.' }
}
