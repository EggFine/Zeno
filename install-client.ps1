# Installs the Zeno client app, or updates it (Windows):
#   irm https://zeno.eggfine.com/install-client.ps1 | iex
# $env:ZENO_CLIENT_BASE_URL  where the release assets are (default: the latest GitHub release)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"  # the progress bar slows downloads down a lot

$Base = if ($env:ZENO_CLIENT_BASE_URL) { $env:ZENO_CLIENT_BASE_URL } else { "https://github.com/EggFine/Zeno/releases/latest/download" }
$Asset = "zeno-windows-x86_64.zip"
$Dir = Join-Path $env:LOCALAPPDATA "Programs\Zeno"
$Work = Join-Path ([IO.Path]::GetTempPath()) ("zeno-" + [IO.Path]::GetRandomFileName())
New-Item -ItemType Directory -Path $Work | Out-Null

try {
  Write-Host "Downloading $Asset"
  $Zip = Join-Path $Work $Asset
  Invoke-WebRequest -UseBasicParsing -Uri "$Base/$Asset" -OutFile $Zip
  $Sums = Join-Path $Work "sha256sums"
  Invoke-WebRequest -UseBasicParsing -Uri "$Base/sha256sums" -OutFile $Sums
  $Line = Get-Content $Sums | Where-Object { ($_ -split "\s+")[1] -replace "^\*", "" -eq $Asset } | Select-Object -First 1
  if (-not $Line -or ($Line -split "\s+")[0] -ne (Get-FileHash -Algorithm SHA256 -Path $Zip).Hash) { throw "the checksum of $Asset does not match" }

  $Unpacked = Join-Path $Work "unpacked"
  Expand-Archive -Path $Zip -DestinationPath $Unpacked
  $Exe = Get-ChildItem -Path $Unpacked -Recurse -Filter "Zeno.exe" | Select-Object -First 1
  if (-not $Exe) { throw "$Asset holds no Zeno.exe" }

  # A running app locks its files.
  Get-Process -Name Zeno -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Dir\*" } | Stop-Process -Force
  Start-Sleep -Milliseconds 500
  # The uninstaller of zeno-windows-x86_64-setup.exe stays, or Settings > Apps could not remove Zeno anymore.
  $Uninstaller = Get-ChildItem -Path $Dir -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^unins\d{3}\.(exe|dat|msg)$' }
  if ($Uninstaller) { $Uninstaller | Copy-Item -Destination $Exe.Directory.FullName }
  if (Test-Path $Dir) {
    try { Remove-Item -Recurse -Force $Dir } catch {
      # Something in the folder is in use: what is left of Zeno can still be removed there.
      if ($Uninstaller) { Copy-Item -Path (Join-Path $Exe.Directory.FullName "unins*") -Destination $Dir -ErrorAction SilentlyContinue }
      throw
    }
  }
  New-Item -ItemType Directory -Force -Path (Split-Path $Dir) | Out-Null
  Move-Item -Path $Exe.Directory.FullName -Destination $Dir

  $Shell = New-Object -ComObject WScript.Shell
  $Link = $Shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath("Programs")) "Zeno.lnk"))
  $Link.TargetPath = Join-Path $Dir "Zeno.exe"
  $Link.WorkingDirectory = $Dir
  $Link.Save()

  $Entry = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\com.eggfine.zeno_is1"
  if ($Uninstaller -and (Test-Path $Entry)) {
    $Version = (Get-Content -Raw (Join-Path $Dir "nsh\app.json") | ConvertFrom-Json).version
    Set-ItemProperty -Path $Entry -Name DisplayVersion -Value $Version
  }

  Write-Host "Installed $Dir"
  Write-Host ""
  Write-Host "Open Zeno from the Start menu."
} finally {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $Work
}
