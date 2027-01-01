param(
    [string]$OutDir = ""
)

$ErrorActionPreference = 'Stop'

$packageId = 'CesiumLoader.Mobile.Patcher'
$packageVersion = '5.3.1'
$expectedSha256 = 'b11254a5c4033aff4b226ca3a21442fe565f914d0cc58ddc21f4030ffd9d8632'
$tag = "modloader-$packageVersion"
$fileName = "$packageId.$packageVersion.nupkg"
$urls = @(
    "https://github.com/aspatoys/CesiumLoader/releases/download/$tag/$fileName",
    "https://cnb.cool/aspatoys/CesiumLoader/-/releases/download/$tag/$fileName"
)

if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $repoRoot = Split-Path -Parent $PSScriptRoot
    $OutDir = Join-Path $repoRoot '.nuget-local'
}

$OutDir = [System.IO.Path]::GetFullPath($OutDir)
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$target = Join-Path $OutDir $fileName

if (Test-Path $target) {
    $cachedHash = (Get-FileHash -Path $target -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($cachedHash -eq $expectedSha256) {
        Write-Host "Using cached $target (SHA-256 verified)"
        exit 0
    }
    Remove-Item -Force $target -ErrorAction SilentlyContinue
}

$tmp = "$target.part"
$errors = [System.Collections.Generic.List[string]]::new()
foreach ($url in $urls) {
    try {
        Write-Host "Downloading $url ..."
        Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing -TimeoutSec 60
        $actualHash = (Get-FileHash -Path $tmp -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actualHash -ne $expectedSha256) {
            throw "SHA-256 mismatch: expected $expectedSha256, got $actualHash"
        }
        Move-Item -Force $tmp $target
        $size = (Get-Item $target).Length
        Write-Host "Verified $target ($size B)"
        exit 0
    } catch {
        $errors.Add("${url}: $($_.Exception.Message)")
        if (Test-Path $tmp) {
            Remove-Item -Force $tmp -ErrorAction SilentlyContinue
        }
    }
}

throw ("Failed to fetch ${fileName}:`n" + ($errors -join "`n"))
