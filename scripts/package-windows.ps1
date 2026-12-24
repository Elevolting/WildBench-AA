#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateNotNullOrEmpty()]
    [string] $OutputPath,

    [Parameter(Mandatory)]
    [ValidatePattern('^[0-9a-fA-F]{40}$')]
    [string] $SourceCommit,

    [Parameter(Mandatory)]
    [ValidateNotNullOrEmpty()]
    [string] $NodeExecutable
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-RequiredFile([string] $Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw [System.IO.FileNotFoundException]::new("Required package input is missing: $Path", $Path)
    }
    Get-Item -LiteralPath $Path -Force
}

function Get-PackageVersion([string] $Path) {
    $manifest = Get-Content -LiteralPath (Get-RequiredFile $Path).FullName -Raw | ConvertFrom-Json -AsHashtable
    $version = $manifest['version']
    if ($version -isnot [string] -or $version -cnotmatch '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$') {
        throw [System.IO.InvalidDataException]::new("Expected a version in $Path, got '$version'.")
    }
    $version
}

$root = Split-Path -Parent $PSScriptRoot
$buildRoot = Join-Path $root '.next'
$standalone = Join-Path $buildRoot 'standalone'
$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
if ([System.IO.Path]::GetExtension($target) -ine '.zip' -or
    $target.StartsWith($standalone + [System.IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw [System.ArgumentException]::new("OutputPath must name a .zip file outside the standalone directory: $target")
}

$version = Get-PackageVersion (Join-Path $root 'package.json')
$builtVersion = Get-PackageVersion (Join-Path $standalone 'package.json')
if ($builtVersion -cne $version) {
    throw [System.IO.InvalidDataException]::new("Standalone version '$builtVersion' differs from source version '$version'. Run npm run build.")
}

$buildIdFile = Get-RequiredFile (Join-Path $buildRoot 'BUILD_ID')
$buildId = [System.IO.File]::ReadAllText($buildIdFile.FullName).Trim()
$standaloneBuildId = Get-RequiredFile (Join-Path $standalone '.next/BUILD_ID')
$builtId = [System.IO.File]::ReadAllText($standaloneBuildId.FullName).Trim()
if ($buildId -cnotmatch '^[A-Za-z0-9_-]+$' -or $builtId -cne $buildId) {
    throw [System.IO.InvalidDataException]::new("Standalone BUILD_ID '$builtId' does not match build BUILD_ID '$buildId'. Run npm run build.")
}

$node = Get-RequiredFile $NodeExecutable
$nodeLicense = Get-RequiredFile (Join-Path $node.DirectoryName 'LICENSE')
$runtimeProbe = & $node.FullName -p 'JSON.stringify([process.platform,process.arch,process.version,process.release.name])' 2>&1
if ($LASTEXITCODE -ne 0) {
    throw [System.InvalidOperationException]::new("Node runtime probe failed for '$($node.FullName)' with exit code ${LASTEXITCODE}: $runtimeProbe")
}
$runtime = ConvertFrom-Json -InputObject ([string] $runtimeProbe) -NoEnumerate
if ($runtime -isnot [array] -or $runtime.Length -ne 4 -or $runtime[0] -cne 'win32' -or
    $runtime[1] -cne 'x64' -or $runtime[3] -cne 'node' -or
    $runtime[2] -cnotmatch '^v\d+\.\d+\.\d+$' -or $runtime[2] -cne "v$($node.VersionInfo.ProductVersion)") {
    throw [System.IO.InvalidDataException]::new("Expected a Windows x64 Node.js release executable at '$($node.FullName)'. Runtime probe returned $runtimeProbe and the file reports version '$($node.VersionInfo.ProductVersion)'.")
}

$requiredEntries = @(
    'server.js'
    'desk.cjs'
    'mcp.cjs'
    '.next/BUILD_ID'
    'api/backend/server.js'
    'api/shared/work-items.js'
    'api/cli/mcp.js'
    'api/backend/mcp/stdio.js'
    'node_modules/@modelcontextprotocol/server/package.json'
    'node_modules/@modelcontextprotocol/core/package.json'
    'node_modules/@opentelemetry/api/package.json'
    'node_modules/playwright-core/package.json'
    'node_modules/zod/package.json'
    'node_modules/hono/package.json'
    'node_modules/@hono/node-server/package.json'
    'web/builder.html'
    'web/builder/studio.html'
    'web/builder/studio/__next.builder.studio.__PAGE__.txt'
    'web/brand/wildbench-logo.svg'
)
foreach ($name in $requiredEntries) {
    $null = Get-RequiredFile (Join-Path $standalone $name)
}

$staticDirectory = Join-Path $standalone 'web/_next/static'
if (-not (Get-ChildItem -LiteralPath $staticDirectory -File -Recurse -Force | Select-Object -First 1)) {
    throw [System.IO.InvalidDataException]::new("No static assets found in '$staticDirectory'. Run npm run build.")
}

$extraFiles = [ordered] @{
    'LICENSE' = (Get-RequiredFile (Join-Path $root 'LICENSE')).FullName
    'runtime/node.exe' = $node.FullName
    'runtime/LICENSE' = $nodeLicense.FullName
    '启动野榜.cmd' = (Get-RequiredFile (Join-Path $PSScriptRoot '启动野榜.cmd')).FullName
    '使用说明.md' = (Get-RequiredFile (Join-Path $root 'docs/2.0.0-local-delivery.md')).FullName
}
$releaseJson = [ordered] @{
    version = $version
    commit = $SourceCommit.ToLowerInvariant()
    buildId = $buildId
} | ConvertTo-Json

$targetDirectory = Split-Path -Parent $target
$null = [System.IO.Directory]::CreateDirectory($targetDirectory)
$temporaryZip = Join-Path $targetDirectory ('.wildbench-' + [guid]::NewGuid().ToString('N') + '.tmp')
$encoding = [System.Text.UTF8Encoding]::new($false)
$compression = [System.IO.Compression.CompressionLevel]::Optimal
try {
    $archive = [System.IO.Compression.ZipFile]::Open($temporaryZip, [System.IO.Compression.ZipArchiveMode]::Create, $encoding)
    try {
        foreach ($item in Get-ChildItem -LiteralPath $standalone -Recurse -Force) {
            $name = [System.IO.Path]::GetRelativePath($standalone, $item.FullName).Replace('\', '/')
            if ($name -ieq '.next/cache' -or $name.StartsWith('.next/cache/', [StringComparison]::OrdinalIgnoreCase)) {
                continue
            }
            if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
                throw [System.IO.InvalidDataException]::new("Cannot package a reparse point in the standalone build: $($item.FullName)")
            }
            if (-not $item.PSIsContainer) {
                $null = [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $item.FullName, $name, $compression)
            }
        }
        foreach ($file in $extraFiles.GetEnumerator()) {
            $null = [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.Value, $file.Key, $compression)
        }
        $releaseEntry = $archive.CreateEntry('release.json', $compression)
        $writer = [System.IO.StreamWriter]::new($releaseEntry.Open(), $encoding)
        try {
            $writer.WriteLine($releaseJson)
        } finally {
            $writer.Dispose()
        }
    } finally {
        $archive.Dispose()
    }

    $archive = [System.IO.Compression.ZipFile]::OpenRead($temporaryZip)
    try {
        $entryNames = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($entry in $archive.Entries) {
            if (-not $entryNames.Add($entry.FullName)) {
                throw [System.IO.InvalidDataException]::new("Duplicate ZIP entry: $($entry.FullName)")
            }
        }
        foreach ($name in $requiredEntries + @('package.json', 'release.json') + @($extraFiles.Keys)) {
            if (-not $entryNames.Contains($name)) {
                throw [System.IO.InvalidDataException]::new("Required ZIP entry is missing: $name")
            }
        }
    } finally {
        $archive.Dispose()
    }

    [System.IO.File]::Move($temporaryZip, $target, $true)
} finally {
    [System.IO.File]::Delete($temporaryZip)
}

[pscustomobject] @{
    OutputPath = $target
    Version = $version
    Commit = $SourceCommit.ToLowerInvariant()
    BuildId = $buildId
    NodeVersion = $runtime[2]
}
