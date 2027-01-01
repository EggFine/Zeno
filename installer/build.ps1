# Makes the installer of Zeno for Windows from the package of the app.
#   installer/build.ps1 -Zip zeno-windows-x86_64.zip -Output dist/zeno-windows-x86_64-setup.exe
param(
    [Parameter(Mandatory)][string] $Zip,
    [Parameter(Mandatory)][string] $Output
)
$ErrorActionPreference = 'Stop'
$compiler = Join-Path (& (Join-Path $PSScriptRoot 'nsh-setup.ps1')) 'ISCC.exe'

$work = Join-Path ([IO.Path]::GetTempPath()) "zeno-setup-$PID"
try {
    Expand-Archive -LiteralPath $Zip -DestinationPath $work -Force
    $folder = Join-Path $work 'Zeno'
    # The version that the app was packaged with.
    $version = (Get-Content -Raw -LiteralPath (Join-Path $folder 'nsh\app.json') | ConvertFrom-Json).version
    if (-not $version) { throw "$Zip does not tell its version." }
    $Output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
    & $compiler /Q "/DFolder=$folder" "/DVersion=$version" "/DFileVersion=$($version -replace '[-+].*')" `
        "/O$(Split-Path -Parent $Output)" "/F$([IO.Path]::GetFileNameWithoutExtension($Output))" (Join-Path $PSScriptRoot 'setup.iss')
    if ($LASTEXITCODE -ne 0) { throw "The installer does not compile (exit code $LASTEXITCODE)." }
    $made = Get-Item -LiteralPath $Output
    Write-Host "Made $($made.Name) of Zeno $version, $([math]::Round($made.Length / 1MB, 1)) MB."
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
