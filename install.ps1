# Zeno installer (Windows)
#   a machine (joins your Zeno):  irm https://zeno.eggfine.com/install.ps1 | iex
#   a guest on a shared machine:  $env:ZENO_GUEST = "<zeno-url> <code>"; irm https://zeno.eggfine.com/install.ps1 | iex
#                                 (the line `zeno guest invite <label>` prints; no login, no machine key)
$ErrorActionPreference = "Stop"
$HomeDir = if ($env:ZENO_HOME) { $env:ZENO_HOME } elseif ((Test-Path "$HOME\.agent-hub") -and -not (Test-Path "$HOME\.zeno")) { "$HOME\.agent-hub" } else { "$HOME\.zeno" }
$App = "$HomeDir\app"
$Log = "$HomeDir\install.log"
New-Item -ItemType Directory -Force -Path $HomeDir | Out-Null
Set-Content -Path $Log -Value ""

function Step($name) { Write-Host ("  {0,-30}" -f $name) -NoNewline -ForegroundColor DarkGray }
function Ok($msg = "") { Write-Host "$([char]0x2713) $msg" -ForegroundColor Green }
# Windows PowerShell 5.1 turns each stderr line of a redirected native command into an error record, and under
# "Stop" the first one aborts the install, even when it is only curl, git or bun printing progress. Run logs
# everything and judges native commands by their exit code instead.
function Run {
  param([scriptblock]$b)
  $ErrorActionPreference = "Continue"
  $global:LASTEXITCODE = 0
  & $b *>> $Log
  if ($LASTEXITCODE) { throw "exit code $LASTEXITCODE (see $Log)" }
}

trap {
  Write-Host ([char]0x2717) -ForegroundColor Red
  Write-Host "`n  Something went wrong. Asking the AI medic to fix it (details: $Log)`n"
  if ((Get-Command bun -ErrorAction SilentlyContinue) -and (Test-Path "$App\backend\src\cli.ts")) { bun "$App\backend\src\cli.ts" fix "install.ps1 failed: $_ . Log: $Log" }
  elseif (Get-Command claude -ErrorAction SilentlyContinue) { claude -p "Zeno install.ps1 failed on Windows: $_ . Read $Log, fix the cause, then rerun the installer." }
  break
}

Write-Host "`nZeno - your own AI team`n"
Step "bun"
if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
  # bun's installer sets "Stop" itself, so it gets a PowerShell of its own where nothing redirects its curl.exe.
  Run { powershell -NoProfile -ExecutionPolicy Bypass -Command "irm bun.sh/install.ps1 | iex" }
  $env:Path += ";$HOME\.bun\bin"
  if (-not (Get-Command bun -ErrorAction SilentlyContinue)) { throw "bun did not install (see $Log)" }
} else { try { Run { bun upgrade } } catch {} }  # an old bun cannot read a newer bun.lock, and fails below; GitHub turns upgrades away for a while when many come from one address
Ok (bun --version)
Step "Zeno"
# Rerunning updates the checkout: local edits (a medic's hotfix) are stashed, not lost, and a global
# pull.rebase=true must not turn the fast-forward into a rebase that refuses a dirty tree.
if (Test-Path "$App\.git") {
  $dirty = & { $ErrorActionPreference = "Continue"; git -C $App status --porcelain --untracked-files=no 2>$null }
  if ($dirty) { Run { git -C $App stash push -q -m "install: local edits before update" } }
  Run { git -C $App pull -q --ff-only --no-rebase }
} else { Run { git clone -q https://github.com/EggFine/Zeno.git $App } }
Push-Location $App; Run { bun install --frozen-lockfile }; Pop-Location
# the zeno command: bin\zeno.cmd, on the user's PATH from the next terminal on and in this one now
$Bin = "$App\bin"
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not (($UserPath -split ";") -contains $Bin)) { [Environment]::SetEnvironmentVariable("Path", (@($UserPath, $Bin) | Where-Object { $_ }) -join ";", "User") }
if (-not (($env:Path -split ";") -contains $Bin)) { $env:Path += ";$Bin" }
Ok (git -C $App rev-parse --short HEAD)

if ($env:ZENO_GUEST) {
  # A guest gets its own revocable token and nothing else: no init, no owner login, no fleet data, no service.
  $Guest = $env:ZENO_GUEST -split "\s+" | Where-Object { $_ }
  Remove-Item Env:ZENO_GUEST
  if ($Guest.Count -ne 2) { throw "ZENO_GUEST must be `"<zeno-url> <code>`", as printed by zeno guest invite" }
  Step "AI tools"
  $have = @("claude", "codex") | Where-Object { Get-Command $_ -ErrorAction SilentlyContinue }
  if ($have) { Ok ($have -join ", ") } else { Write-Host "! install claude (or codex) and log in; the guest runs tasks with this account's own login" -ForegroundColor Yellow }
  Step "guest"
  try { Run { bun "$App\backend\src\cli.ts" guest join $Guest[0] $Guest[1] } } catch { if ($LASTEXITCODE -ne 2) { throw }; Write-Host "$([char]0x2717) not joined (see $Log). A code works once and for ten minutes: get a new one on your first computer (zeno guest invite), then run the installer again." -ForegroundColor Red; return }
  Ok
  Step "background service"; Run { bun "$App\backend\src\cli.ts" guest install }; Ok
  Write-Host "`n  The guest now runs in the background and at every login of this account (log: ~\.zeno-guest\guest.log).`n  Stop it with: zeno guest uninstall`n"
  return
}

Step "AI tools"
$missing = @("claude", "codex", "gh") | Where-Object { -not (Get-Command $_ -ErrorAction SilentlyContinue) }
if ($missing) { Write-Host "! missing: $($missing -join ', ') (install and log in for full capability)" -ForegroundColor Yellow } else { Ok "claude, codex, gh" }
Write-Host ""

$env:ZENO_HOME = $HomeDir
bun "$App\backend\src\cli.ts" init @args   # joins your Zeno; the first machine passes --primary
if ($LASTEXITCODE -eq 2) { Write-Host "`n  This computer has not joined yet. A pairing link works once and for ten minutes: get a new one on your first computer (zeno pair), then run the installer again.`n"; return }
if ($LASTEXITCODE) { throw "zeno init: exit code $LASTEXITCODE" }
Step "background service"; Run { bun "$App\backend\src\cli.ts" install }; Run { powercfg /change standby-timeout-ac 0 }; Ok
Write-Host ""
bun "$App\backend\src\cli.ts" status --brief
Write-Host ""
