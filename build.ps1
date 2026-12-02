<#
.SYNOPSIS
    Build, test, or publish AstralParty.Toys using the dotnet CLI
    (frontend React/Vite assets are built automatically via MSBuild targets).

.EXAMPLE
    .\build.ps1
    Builds AstralParty.Toys (Release), including frontend WebUI bundling via dotnet.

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

    [string]$OutputDir
)

$ErrorActionPreference = 'Stop'

$repoRoot = $PSScriptRoot
$appProject = Join-Path $repoRoot 'src/AstralParty.Toys/AstralParty.Toys.csproj'
$testProject = Join-Path $repoRoot 'tests/AstralParty.Toys.Tests/AstralParty.Toys.Tests.csproj'

if (-not (Test-Path -LiteralPath $appProject)) {
    throw "Project file not found: $appProject"
}

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw 'dotnet SDK not found in PATH.'
}

if ($ForceFrontend) {
    $objDir = Join-Path $repoRoot 'src/AstralParty.Toys/obj'
    if (Test-Path -LiteralPath $objDir) {
        Get-ChildItem -LiteralPath $objDir -Filter 'frontend-webui*.stamp' -ErrorAction SilentlyContinue |
            Remove-Item -Force -ErrorAction SilentlyContinue
    }
}

$skipProp = if ($SkipWebUiBuild) { 'true' } else { 'false' }

Push-Location $repoRoot
try {
    if ($Publish) {
        $publishOut = if ($OutputDir) {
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
            '--output', $publishOut,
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

        Write-Host "Publishing AstralParty.Toys ($Configuration, $Runtime, self-contained=$selfContainedFlag, single-file=$singleFileFlag)..."
        & dotnet @dotnetArgs
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        Write-Host "Published to $publishOut"
    } else {
        $dotnetArgs = @(
            'build', $appProject,
            '--configuration', $Configuration,
            "-p:SkipWebUiBuild=$skipProp"
        )
        if ($OutputDir) {
            $outPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir)
            $dotnetArgs += @('--output', $outPath)
        }

        Write-Host "Building AstralParty.Toys ($Configuration)..."
        & dotnet @dotnetArgs
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    if ($Test) {
        Write-Host "Running C# test suite ($Configuration)..."
        & dotnet test $testProject --configuration $Configuration "-p:SkipWebUiBuild=$skipProp" --nologo
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
} finally {
    Pop-Location
}
