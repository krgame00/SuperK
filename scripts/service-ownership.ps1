function Get-SuperKPortOwner {
    param([int]$Port)
    $ids = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
    if ($ids.Count -gt 1) { throw "Multiple listeners occupy port $Port." }
    if ($ids.Count -eq 1) {
        return Get-CimInstance Win32_Process -Filter "ProcessId = $($ids[0])" -ErrorAction Stop
    }
    return $null
}

function Resolve-SuperKNormalizedPath {
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path)) { return '' }
    $cleaned = $Path.Replace('/', '\')
    try {
        if ([IO.Path]::IsPathRooted($cleaned)) {
            $full = [IO.Path]::GetFullPath($cleaned).TrimEnd('\')
            # .NET Framework GetFullPath only expands nested Windows 8.3 short
            # path segments (e.g. RUNNER~1\SUPERK~1) when the target exists.
            # Expand the deepest existing ancestor so non-existent child paths
            # (like .next\standalone\server.js in isolated tests) normalize identically.
            if ($full.Contains('~') -and -not ([IO.File]::Exists($full) -or [IO.Directory]::Exists($full))) {
                $tail = [System.Collections.Generic.List[string]]::new()
                $cursor = $full
                while (-not [string]::IsNullOrEmpty($cursor) -and -not ([IO.File]::Exists($cursor) -or [IO.Directory]::Exists($cursor))) {
                    $leaf = [IO.Path]::GetFileName($cursor)
                    $parent = [IO.Path]::GetDirectoryName($cursor)
                    if ([string]::IsNullOrEmpty($leaf) -or [string]::IsNullOrEmpty($parent)) { break }
                    $tail.Insert(0, $leaf)
                    $cursor = $parent
                }
                if (-not [string]::IsNullOrEmpty($cursor) -and ([IO.File]::Exists($cursor) -or [IO.Directory]::Exists($cursor))) {
                    $expanded = [IO.Path]::GetFullPath($cursor).TrimEnd('\')
                    $full = if ($tail.Count -gt 0) { $expanded + '\' + ($tail -join '\') } else { $expanded }
                }
            }
            return $full.ToLowerInvariant()
        }
    } catch {
        # Fall back to lexical normalization if the path contains invalid characters.
    }
    return $cleaned.TrimEnd('\').ToLowerInvariant()
}

function Test-SuperKServiceProcess {
    param([object]$ProcessInfo, [string]$ProjectRoot)

    if (-not $ProcessInfo.ExecutablePath -or -not $ProcessInfo.CommandLine) { return $false }
    $rootPath = Resolve-SuperKNormalizedPath -Path $ProjectRoot
    $executableName = [IO.Path]::GetFileName($ProcessInfo.ExecutablePath).ToLowerInvariant()
    $arguments = @([regex]::Matches($ProcessInfo.CommandLine, '"([^"]*)"|(\S+)') | ForEach-Object {
        if ($_.Groups[1].Success) { $_.Groups[1].Value } else { $_.Groups[2].Value }
    })
    if ($arguments.Count -lt 2) { return $false }
    $entrypoint = $arguments[1].Replace('/', '\').ToLowerInvariant()

    if ($executableName -eq 'node.exe') {
        # Services may be launched with a relative entrypoint from the checkout
        # root (e.g. node .next/standalone/server.js); resolve those against
        # this checkout before the whitelist comparison. Also normalize rooted
        # paths via GetFullPath so Windows 8.3 short paths (e.g. RUNNER~1) match
        # the expanded $rootPath.
        $nodeEntrypoint = $arguments[1].Replace('/', '\')
        if (-not [IO.Path]::IsPathRooted($nodeEntrypoint)) {
            $nodeEntrypoint = Join-Path $rootPath $nodeEntrypoint
        }
        $normalizedNodeEntrypoint = Resolve-SuperKNormalizedPath -Path $nodeEntrypoint
        return $normalizedNodeEntrypoint -in @(
            "$rootPath\node_modules\next\dist\bin\next",
            "$rootPath\node_modules\next\dist\server\lib\start-server.js",
            "$rootPath\.next\standalone\server.js"
        )
    }
    if ($executableName -notin @('python.exe', 'pythonw.exe', 'uvicorn.exe')) { return $false }
    $venvScripts = @("$rootPath\ocr-service\venv\scripts", "$rootPath\ocr-service\.venv\scripts")
    $scopedUvicorn = @($venvScripts | ForEach-Object { "$_\uvicorn.exe" })
    $normalizedEntrypoint = Resolve-SuperKNormalizedPath -Path $entrypoint
    if ($normalizedEntrypoint -in $scopedUvicorn) {
        return $arguments.Count -ge 3 -and $arguments[2] -eq 'app.api:app'
    }
    $normalizedExecutablePath = Resolve-SuperKNormalizedPath -Path $ProcessInfo.ExecutablePath
    $executableDir = [IO.Path]::GetDirectoryName($normalizedExecutablePath)
    if (-not $executableDir) { return $false }
    $executableDir = $executableDir.TrimEnd('\').ToLowerInvariant()
    if ($executableDir -notin $venvScripts) { return $false }
    if ($executableName -eq 'uvicorn.exe') { return $entrypoint -eq 'app.api:app' }
    return $arguments.Count -ge 4 -and $entrypoint -eq '-m' -and
        $arguments[2] -eq 'uvicorn' -and $arguments[3] -eq 'app.api:app'
}

function Stop-SuperKServiceProcess {
    param([object]$ProcessInfo, [string]$ProjectRoot)

    if (-not (Test-SuperKServiceProcess -ProcessInfo $ProcessInfo -ProjectRoot $ProjectRoot)) { return $false }
    # Re-read immutable launch identity immediately before termination to catch PID reuse.
    $current = Get-CimInstance Win32_Process -Filter "ProcessId = $($ProcessInfo.ProcessId)" -ErrorAction Stop
    if (-not $current -or $current.CreationDate -ne $ProcessInfo.CreationDate -or
        $current.ExecutablePath -ne $ProcessInfo.ExecutablePath -or
        $current.CommandLine -ne $ProcessInfo.CommandLine) { return $false }
    $processObject = Get-Process -Id $current.ProcessId -ErrorAction Stop
    if (-not $current.CreationDate -or
        [Math]::Abs(($processObject.StartTime.ToUniversalTime() - $current.CreationDate.ToUniversalTime()).TotalSeconds) -gt 1) {
        return $false
    }
    $supportsTree = (Get-Command Stop-Process).Parameters.ContainsKey('Tree')
    if ($supportsTree) {
        Stop-Process -InputObject $processObject -Tree -Force -ErrorAction Stop
    } else {
        $children = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $($current.ProcessId)" -ErrorAction SilentlyContinue)
        foreach ($child in $children) {
            if ($child -and $child.ProcessId -and $child.ProcessId -ne $current.ProcessId) {
                try {
                    Stop-Process -Id $child.ProcessId -Force -ErrorAction SilentlyContinue
                } catch {}
            }
        }
        Stop-Process -InputObject $processObject -Force -ErrorAction Stop
    }
    return $true
}
