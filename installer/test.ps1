# Installs, updates and removes Zeno with the installer that build.ps1 made, in the ways that people mix:
#   installer/test.ps1 -Setup zeno-windows-x86_64-setup.exe -Zip zeno-windows-x86_64.zip [-Shots <folder>]
# It replaces and then removes the Zeno of this user, so outside CI it wants -Force.
param(
    [Parameter(Mandatory)][string] $Setup,
    # The package that the installer was made from.
    [Parameter(Mandatory)][string] $Zip,
    # Where pictures of the first page go.
    [string] $Shots,
    [switch] $Force
)
$ErrorActionPreference = 'Stop'
if (-not $env:CI -and -not $Force) { throw 'This removes the Zeno of this user. Run it with -Force if that is fine.' }
$Setup = (Resolve-Path -LiteralPath $Setup).Path
$Zip = (Resolve-Path -LiteralPath $Zip).Path
$tools = & (Join-Path $PSScriptRoot 'nsh-setup.ps1')

$work = Join-Path ([IO.Path]::GetTempPath()) "zeno-setup-test-$PID"
New-Item -ItemType Directory -Path "$work\served" -Force | Out-Null
Expand-Archive -LiteralPath $Zip -DestinationPath $work
$package = Join-Path $work 'Zeno'
$version = (Get-Content -Raw -LiteralPath "$package\nsh\app.json" | ConvertFrom-Json).version

$installed = Join-Path $env:LOCALAPPDATA 'Programs\Zeno'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Zeno.lnk'
$entry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\com.eggfine.zeno_is1'
$log = Join-Path $work 'setup.log'

function Invoke-Silently([string] $Program) {
    $process = Start-Process -FilePath $Program -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"" -PassThru -Wait
    if ($process.ExitCode -ne 0) {
        Get-Content -LiteralPath $log -Tail 60 | Write-Host
        throw "$Program ended with exit code $($process.ExitCode)."
    }
}
# install-client.ps1, as people run it, with this package in place of the latest release.
function Invoke-InstallScript {
    $env:ZENO_CLIENT_BASE_URL = 'http://127.0.0.1:8766'
    powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot '..\install-client.ps1')
    if ($LASTEXITCODE -ne 0) { throw "install-client.ps1 ended with exit code $LASTEXITCODE." }
}
function Assert-Installed {
    foreach ($file in Get-ChildItem -LiteralPath $package -Recurse -File) {
        $copy = Join-Path $installed $file.FullName.Substring($package.Length + 1)
        if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash) { throw "$copy differs." }
    }
    $target = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath
    if ($target -ne "$installed\Zeno.exe") { throw "$shortcut starts `"$target`"." }
    $shown = Get-ItemProperty -LiteralPath $entry
    if ($shown.DisplayName -ne 'Zeno' -or $shown.DisplayVersion -ne $version) {
        throw "Settings > Apps shows $($shown.DisplayName) $($shown.DisplayVersion)."
    }
    if ($shown.InstallLocation.TrimEnd('\') -ne $installed) { throw "Zeno is in $($shown.InstallLocation)." }
    if (-not (Test-Path -LiteralPath "$installed\unins000.exe")) { throw 'The uninstaller is gone.' }
}
function Assert-Removed {
    foreach ($left in $installed, $shortcut, $entry, 'HKCU:\Software\Classes\AppUserModelId\com.eggfine.zeno',
        'HKCU:\Software\Classes\CLSID\{E9AC265F-4163-42D8-9652-4F82CC78CA0C}') {
        if (Test-Path -LiteralPath $left) {
            Get-ChildItem -LiteralPath $left -Recurse -Force -ErrorAction SilentlyContinue | Out-String | Write-Host
            throw "The uninstaller left $left."
        }
    }
}
# Opens the installed Zeno, and runs a program of the installer, which has to close it.
function Invoke-WithZenoOpen([string] $Program) {
    $app = Start-Process -FilePath "$installed\Zeno.exe" -PassThru
    Start-Sleep -Seconds 8
    if ($app.HasExited) { throw "Zeno does not stay open (exit code $($app.ExitCode))." }
    Invoke-Silently $Program
    if (-not $app.HasExited) { throw 'Zeno still runs.' }
}
# A picture of the whole screen with the first page of Setup, in the light or the dark mode of Windows.
function Save-Shot([string] $Name, [int] $Light, [string] $Language) {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' AppsUseLightTheme $Light -Type DWord
    Get-Process -Name "$([IO.Path]::GetFileNameWithoutExtension($Setup))*" -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Process -FilePath $Setup -ArgumentList "/LANG=$Language"
    for ($wait = 0; $wait -lt 60; $wait++) {
        Start-Sleep -Seconds 1
        $window = Get-Process | Where-Object { $_.MainWindowTitle -like '*Zeno*' } | Select-Object -First 1
        if ($window) { break }
    }
    if (-not $window) { throw 'Setup shows no window.' }
    Start-Sleep -Seconds 2
    $area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object Drawing.Bitmap $area.Width, $area.Height
    [Drawing.Graphics]::FromImage($picture).CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
    $picture.Save((Join-Path $Shots "$Name.png"))
    $window | Stop-Process -Force
}

$server = $null
try {
    if ($Shots) {
        $Shots = (New-Item -ItemType Directory -Path $Shots -Force).FullName
        Save-Shot 'setup-dark' 0 'chinesesimplified'
        Save-Shot 'setup-light' 1 'english'
    }

    Copy-Item -LiteralPath $Zip -Destination "$work\served\zeno-windows-x86_64.zip"
    "$((Get-FileHash -LiteralPath $Zip).Hash.ToLower())  zeno-windows-x86_64.zip" | Set-Content "$work\served\sha256sums"
    $server = Start-Process python -ArgumentList '-m', 'http.server', '8766', '--bind', '127.0.0.1', '--directory', "`"$work\served`"" -PassThru -WindowStyle Hidden
    Start-Sleep -Seconds 2

    Write-Host '== The installer, pressing its buttons, over what install-client.ps1 installed'
    Invoke-InstallScript
    Set-Content -LiteralPath "$installed\nsh\of-the-old-version.txt" 'old'
    & "$tools\Test-Setup.ps1" $Setup
    Assert-Installed
    if (Test-Path -LiteralPath "$installed\nsh\of-the-old-version.txt") { throw 'A file of the old version stayed.' }

    Write-Host '== install-client.ps1 over what the installer installed'
    Set-ItemProperty -LiteralPath $entry -Name DisplayVersion -Value '0.0.1'
    Invoke-InstallScript
    Assert-Installed

    Write-Host '== The installer over its own installation, with Zeno open'
    Invoke-WithZenoOpen $Setup
    Assert-Installed

    Write-Host '== The uninstaller, after an update of the app itself and with Zeno open'
    # nsh/updater renames what is in use, and brings files that the installer does not know.
    Move-Item -LiteralPath "$installed\Zeno.exe" -Destination "$installed\.nsh-updater-old-1-Zeno.exe"
    Copy-Item -LiteralPath "$package\Zeno.exe" -Destination "$installed\Zeno.exe"
    Set-Content -LiteralPath "$installed\nsh\of-the-new-version.txt" 'new'
    Invoke-WithZenoOpen "$installed\unins000.exe"
    Assert-Removed

    Write-Host '== A silent installation where there is no Zeno, and its removal'
    Invoke-Silently $Setup
    Assert-Installed
    Invoke-Silently "$installed\unins000.exe"
    Assert-Removed
    Write-Host "The installer of Zeno $version installs, updates and removes it."
} finally {
    if ($server) { $server | Stop-Process -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
