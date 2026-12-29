param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot))

$ErrorActionPreference = 'Stop'
$rootPath = [IO.Path]::GetFullPath($ProjectRoot).TrimEnd('\')
$standaloneDir = Join-Path $rootPath '.next\standalone'
$prevStandaloneDir = Join-Path $rootPath '.next\standalone.prev'
$failedStandaloneDir = Join-Path $rootPath '.next\standalone.failed'

if (-not (Test-Path -LiteralPath (Join-Path $prevStandaloneDir 'server.js'))) {
    throw "No rollback artifact found at $prevStandaloneDir"
}

& (Join-Path $PSScriptRoot 'stop-services.ps1') -ProjectRoot $rootPath | Out-Null

if (Test-Path -LiteralPath $failedStandaloneDir) {
    Remove-Item -LiteralPath $failedStandaloneDir -Recurse -Force
}
if (Test-Path -LiteralPath $standaloneDir) {
    Move-Item -LiteralPath $standaloneDir -Destination $failedStandaloneDir -Force
}
Move-Item -LiteralPath $prevStandaloneDir -Destination $standaloneDir -Force

& (Join-Path $PSScriptRoot 'start-production.ps1') -ProjectRoot $rootPath -SkipBuild
Write-Output "Rolled back standalone server from .next\standalone.prev and restarted SuperK without rebuilding."
