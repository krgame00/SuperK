param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot))

$ErrorActionPreference = 'Stop'
$rootPath = [IO.Path]::GetFullPath($ProjectRoot).TrimEnd('\')
$standaloneDir = Join-Path $rootPath '.next\standalone'
$prevStandaloneDir = Join-Path $rootPath '.next\standalone.prev'
$stagedPrevDir = Join-Path $rootPath '.superk-runtime\standalone.prev.staging'
$failedStandaloneDir = Join-Path $rootPath '.next\standalone.failed'

$rollbackSource = if (Test-Path -LiteralPath (Join-Path $prevStandaloneDir 'server.js')) {
    $prevStandaloneDir
} elseif (Test-Path -LiteralPath (Join-Path $stagedPrevDir 'server.js')) {
    $stagedPrevDir
} else {
    throw "No rollback artifact found at $prevStandaloneDir or $stagedPrevDir"
}

& (Join-Path $PSScriptRoot 'stop-services.ps1') -ProjectRoot $rootPath | Out-Null

if (Test-Path -LiteralPath $failedStandaloneDir) {
    Remove-Item -LiteralPath $failedStandaloneDir -Recurse -Force
}
if (Test-Path -LiteralPath $standaloneDir) {
    Move-Item -LiteralPath $standaloneDir -Destination $failedStandaloneDir -Force
}
Move-Item -LiteralPath $rollbackSource -Destination $standaloneDir -Force

& (Join-Path $PSScriptRoot 'start-production.ps1') -ProjectRoot $rootPath -SkipBuild
Write-Output "Rolled back standalone server from .next\standalone.prev and restarted SuperK without rebuilding."
