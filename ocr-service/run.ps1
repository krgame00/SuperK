$ErrorActionPreference = "Stop"
$serviceRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $serviceRoot

# Opt-in external cache root (set SUPERK_CACHE_ROOT to relocate caches off repo dir).
$cacheRoot = if ($env:SUPERK_CACHE_ROOT) { $env:SUPERK_CACHE_ROOT.Trim() } else { "" }
if ($cacheRoot) {
    New-Item -ItemType Directory -Path "$cacheRoot\ocr-jobs", "$cacheRoot\paddle", "$cacheRoot\torch", "$cacheRoot\huggingface", "$cacheRoot\temp" -Force | Out-Null
    $env:SUPERK_CACHE_DIR = "$cacheRoot\ocr-jobs"
    $env:PADDLE_HOME = "$cacheRoot\paddle"
    $env:TORCH_HOME = "$cacheRoot\torch"
    $env:HF_HOME = "$cacheRoot\huggingface"
    $env:TEMP = "$cacheRoot\temp"
}

$pythonExe = if (Test-Path ".\.venv\Scripts\python.exe") { ".\.venv\Scripts\python.exe" } else { ".\venv\Scripts\python.exe" }
& $pythonExe -m uvicorn app.api:app --host 127.0.0.1 --port 8765
