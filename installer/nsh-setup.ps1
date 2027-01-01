# Downloads the one version of NSH Setup that makes Zeno's installer, checks it, and writes the folder it is in.
# For another version, change both lines: the release page gives the SHA-256 of nsh-setup-windows-x86_64.zip.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$version = '0.1.2'
$sha256 = 'd1a3927b307cf85121dd42e883489afc6df56aaabc709069f11e05694c745b4d'

$folder = Join-Path ([IO.Path]::GetTempPath()) "zeno-nsh-setup-$version"
$zip = "$folder.zip"
if (-not (Test-Path -LiteralPath $zip) -or (Get-FileHash -LiteralPath $zip).Hash -ne $sha256) {
    for ($try = 1; ; $try++) {
        try {
            Invoke-WebRequest -UseBasicParsing -OutFile $zip `
                -Uri "https://github.com/huacnlee/nsh-setup/releases/download/v$version/nsh-setup-windows-x86_64.zip"
            break
        } catch { if ($try -ge 4) { throw }; Start-Sleep -Seconds (5 * $try) } # a release waits for this
    }
}
if ((Get-FileHash -LiteralPath $zip).Hash -ne $sha256) { throw "The checksum of NSH Setup $version does not match." }
if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
Expand-Archive -LiteralPath $zip -DestinationPath $folder
Join-Path $folder 'nsh-setup'
