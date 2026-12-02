<#
.SYNOPSIS
    Build, test, or publish AstralParty.Toys using the dotnet CLI
    (frontend React/Vite assets are built automatically via MSBuild targets).

.EXAMPLE
    .\build.ps1
    Builds AstralParty.Toys (Release), including frontend WebUI bundling via dotnet.

.EXAMPLE
    .\build.ps1 -ForceFrontend
    Clears WebUI incremental stamps so dotnet re-runs pnpm build and prints Vite bundle output.

.EXAMPLE
    .\build.ps1 -Configuration Debug -Test
    Builds Debug and runs the C# test suite.

.EXAMPLE
    .\build.ps1 -Publish -SelfContained -SingleFile
    Publishes a Release win-x64 self-contained single-file binary into .\publish\.
#>
[CmdletBinding()]
param(
    [ValidateSet('Debug', 'Release')]
    [string]$Configuration = 'Release',

    [string]$Runtime = 'win-x64',

    [switch]$Publish,

    [switch]$SelfContained,

    [switch]$SingleFile,

    [switch]$Test,

    [switch]$SkipWebUiBuild,

    [switch]$ForceFrontend,

    [ValidateSet('quiet', 'minimal', 'normal', 'detailed')]
    [string]$Verbosity = 'minimal',

    [string]$OutputDir
)

$ErrorActionPreference = 'Stop'
$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()

$repoRoot = $PSScriptRoot
$appProjectDir = Join-Path $repoRoot 'src/AstralParty.Toys'
$appProject = Join-Path $appProjectDir 'AstralParty.Toys.csproj'
$testProject = Join-Path $repoRoot 'tests/AstralParty.Toys.Tests/AstralParty.Toys.Tests.csproj'
$frontendDir = Join-Path $repoRoot 'frontend'
$webUiDir = Join-Path $appProjectDir 'WebUI'
$objDir = Join-Path $appProjectDir 'obj'

if (-not (Test-Path -LiteralPath $appProject)) {
    throw "Project file not found: $appProject"
}

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw 'dotnet SDK not found in PATH.'
}

function Format-FileSize([long]$Bytes) {
    if ($Bytes -ge 1MB) { return '{0:N2} MB' -f ($Bytes / 1MB) }
    if ($Bytes -ge 1KB) { return '{0:N1} KB' -f ($Bytes / 1KB) }
    return "$Bytes B"
}

function Get-ToolVersion([string]$Command, [string[]]$VersionArgs) {
    if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) { return 'not found' }
    try {
        $out = & $Command @VersionArgs 2>$null | Select-Object -First 1
        if ($out) { return $out.Trim() }
    } catch {}
    return 'unknown'
}

[xml]$projXml = Get-Content -LiteralPath $appProject -Raw
$appVersion = $projXml.SelectSingleNode('/Project/PropertyGroup/Version')?.InnerText.Trim()
if (-not $appVersion) { $appVersion = 'unknown' }

$frontendPkgPath = Join-Path $frontendDir 'package.json'
$frontendVersion = if (Test-Path -LiteralPath $frontendPkgPath) {
    (Get-Content -LiteralPath $frontendPkgPath -Raw | ConvertFrom-Json).version
} else {
    'unknown'
}

if ($ForceFrontend -and (Test-Path -LiteralPath $objDir)) {
    Get-ChildItem -LiteralPath $objDir -Filter 'frontend-webui*.stamp' -ErrorAction SilentlyContinue |
        Remove-Item -Force -ErrorAction SilentlyContinue
}

$stampFile = Join-Path $objDir "frontend-webui-$Configuration.stamp"
$webUiIndex = Join-Path $webUiDir 'index.html'
$frontendStatus = 'Skipped (-SkipWebUiBuild)'
if (-not $SkipWebUiBuild) {
    if ($ForceFrontend) {
        $frontendStatus = 'Will run pnpm build via dotnet (-ForceFrontend cleared incremental stamp)'
    } elseif (-not (Test-Path -LiteralPath $stampFile) -or -not (Test-Path -LiteralPath $webUiIndex)) {
        $frontendStatus = 'Will run pnpm build via dotnet (stamp or WebUI/index.html missing)'
    } else {
        $stampTime = (Get-Item -LiteralPath $stampFile).LastWriteTime
        $latestInput = Get-ChildItem -LiteralPath (Join-Path $frontendDir 'src') -Recurse -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending |
            Select-Object -First 1
        if ($latestInput -and $latestInput.LastWriteTime -gt $stampTime) {
            $frontendStatus = "Will run pnpm build via dotnet (newer input: $($latestInput.Name) @ $($latestInput.LastWriteTime.ToString('HH:mm:ss')))"
        } else {
            $frontendStatus = "Incremental stamp up-to-date ($($stampTime.ToString('yyyy-MM-dd HH:mm:ss'))); pass -ForceFrontend to rebuild"
        }
    }
}

Write-Host '================ AstralParty.Toys Build ================' -ForegroundColor Cyan
Write-Host "App Version    : v$appVersion (WebUI v$frontendVersion)"
Write-Host "Mode           : $(if ($Publish) { 'Publish' } else { 'Build' }) ($Configuration)"
Write-Host "Toolchain      : dotnet $(Get-ToolVersion 'dotnet' @('--version')) | node $(Get-ToolVersion 'node' @('--version')) | pnpm $(Get-ToolVersion 'pnpm' @('--version'))"
Write-Host "Frontend Step  : $frontendStatus"
Write-Host '========================================================' -ForegroundColor Cyan

$skipProp = if ($SkipWebUiBuild) { 'true' } else { 'false' }
$resolvedOutputDir = $null

Push-Location $repoRoot
try {
    if ($Publish) {
        $resolvedOutputDir = if ($OutputDir) {
            $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir)
        } else {
            Join-Path $repoRoot 'publish'
        }

        $selfContainedFlag = if ($SelfContained) { 'true' } else { 'false' }
        $singleFileFlag = if ($SingleFile) { 'true' } else { 'false' }

        $dotnetArgs = @(
            'publish', $appProject,
            '--configuration', $Configuration,
            '--runtime', $Runtime,
            '--self-contained', $selfContainedFlag,
            '--output', $resolvedOutputDir,
            '--verbosity', $Verbosity,
            '-consoleloggerparameters:Summary',
            "-p:SkipWebUiBuild=$skipProp",
            "-p:PublishSingleFile=$singleFileFlag"
        )

        if ($Configuration -eq 'Release') {
            $dotnetArgs += @('-p:DebugType=None', '-p:DebugSymbols=false')
        }
        if ($SingleFile) {
            $dotnetArgs += '-p:IncludeAllContentForSelfExtract=true'
            if ($SelfContained) {
                $dotnetArgs += '-p:EnableCompressionInSingleFile=true'
            }
        }

        Write-Host "`n> dotnet $($dotnetArgs -join ' ')" -ForegroundColor DarkGray
        & dotnet @dotnetArgs
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } else {
        $resolvedOutputDir = if ($OutputDir) {
            $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir)
        } else {
            Join-Path $appProjectDir "bin/$Configuration/net8.0-windows"
        }

        $dotnetArgs = @(
            'build', $appProject,
            '--configuration', $Configuration,
            '--verbosity', $Verbosity,
            '-consoleloggerparameters:Summary',
            "-p:SkipWebUiBuild=$skipProp"
        )
        if ($OutputDir) {
            $dotnetArgs += @('--output', $resolvedOutputDir)
        }

        Write-Host "`n> dotnet $($dotnetArgs -join ' ')" -ForegroundColor DarkGray
        & dotnet @dotnetArgs
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    if ($Test) {
        $testArgs = @(
            'test', $testProject,
            '--configuration', $Configuration,
            '--verbosity', $Verbosity,
            "-p:SkipWebUiBuild=$skipProp",
            '--nologo'
        )
        Write-Host "`n> dotnet $($testArgs -join ' ')" -ForegroundColor DarkGray
        & dotnet @testArgs
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
} finally {
    Pop-Location
}

Write-Host "`n---------------- Build Artifacts ----------------" -ForegroundColor Green
if (Test-Path -LiteralPath $webUiDir) {
    $webUiFiles = Get-ChildItem -LiteralPath $webUiDir -Recurse -File |
        Where-Object { $_.FullName -match '\\WebUI\\(index\.html|assets\\)' } |
        Sort-Object FullName
    Write-Host "Embedded WebUI ($webUiDir):"
    foreach ($f in $webUiFiles) {
        $rel = $f.FullName.Substring($webUiDir.Length).TrimStart('\', '/')
        Write-Host ("  - {0,-38} {1,10}  ({2})" -f $rel, (Format-FileSize $f.Length), $f.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))
    }
}

$exePath = Join-Path $resolvedOutputDir 'AstralParty.Toys.exe'
if (Test-Path -LiteralPath $exePath) {
    $exeInfo = Get-Item -LiteralPath $exePath
    Write-Host "Executable Output:"
    Write-Host "  - $($exeInfo.FullName) ($(Format-FileSize $exeInfo.Length), $($exeInfo.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss')))"
} else {
    Write-Warning "Executable not found at expected path: $exePath"
}

$stopwatch.Stop()
Write-Host ("Completed in {0:N2}s" -f $stopwatch.Elapsed.TotalSeconds) -ForegroundColor Cyan
