#!/usr/bin/env bash
# Zeno installer (Linux / macOS)
#   a machine (the default; joins your Zeno):  curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- [<zeno-url>]
#   the first machine, once (the primary):     curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --primary
#   a guest on a shared machine:               curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --guest <zeno-url> <code>
#                                              (the line `zeno guest invite <label>` prints; no login, no machine key)
set -euo pipefail

HOME_DIR="${ZENO_HOME:-$([ -d "$HOME/.agent-hub" ] && [ ! -d "$HOME/.zeno" ] && echo "$HOME/.agent-hub" || echo "$HOME/.zeno")}"
APP="$HOME_DIR/app"
REPO="https://github.com/EggFine/Zeno.git"
LOG="$HOME_DIR/install.log"
mkdir -p "$HOME_DIR" && : > "$LOG"

if [ -t 1 ]; then B=$'\e[1m'; D=$'\e[2m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; N=$'\e[0m'; else B= D= G= Y= R= N=; fi
step() { printf "  %s%-30s%s" "$D" "$1" "$N"; }
ok()   { printf "%s✓%s %s\n" "$G" "$N" "${1:-}"; }
warn() { printf "%s!%s %s\n" "$Y" "$N" "$1"; }
run()  { "$@" >>"$LOG" 2>&1; }  # details go to the log, not the screen

on_fail() {
  printf "%s✗%s\n\n  Something went wrong. Asking the AI medic to fix it (details: %s)\n\n" "$R" "$N" "$LOG"
  if command -v bun >/dev/null && [ -f "$APP/backend/src/cli.ts" ]; then
    bun "$APP/backend/src/cli.ts" fix "install.sh failed. Log: $LOG. Finish the installation by rerunning: $0 $*" || true
  elif command -v claude >/dev/null; then
    claude -p "Zeno install.sh failed on $(uname -a). Read $LOG, fix the cause, then rerun the installer." --permission-mode acceptEdits || true
  fi
}
trap on_fail ERR
# A refused link or code is no broken installation: no AI can fix it, a new one does
not_joined() {
  printf "\n  This computer has not joined yet. A link or code works once and for ten minutes: get a new one on your first\n  computer (%s), then run the installer again.\n\n" "$1"
  exit 1
}

printf "\n%sZeno%s — your own AI team\n\n" "$B" "$N"

# Run git, not just look it up: without the Command Line Tools, macOS has a /usr/bin/git that only fails.
step "git";  run git --version || {
  hint="install git first"; [ "$(uname -s)" != Darwin ] || hint="install git first: xcode-select --install"
  printf "%s✗%s %s\n" "$R" "$N" "$hint"; exit 1
}; ok
step "bun";  if ! command -v bun >/dev/null; then run bash -c "curl -fsSL https://bun.sh/install | bash"; export PATH="$HOME/.bun/bin:$PATH"; else run bun upgrade || true; fi; ok "$(bun --version)" # GitHub turns upgrades away for a while when many come from one address; one that is too old fails below
step "Zeno"
# Rerunning updates the checkout: local edits (a medic's hotfix) are stashed, not lost, and a global
# pull.rebase=true must not turn the fast-forward into a rebase that refuses a dirty tree.
if [ -d "$APP/.git" ]; then
  [ -z "$(git -C "$APP" status --porcelain --untracked-files=no)" ] || run git -C "$APP" stash push -q -m "install: local edits before update"
  run git -C "$APP" pull -q --ff-only --no-rebase || true
else run git clone -q "$REPO" "$APP"; fi
(cd "$APP" && run bun install --frozen-lockfile)
mkdir -p "$HOME/.local/bin"
ln -sf "$APP/bin/zeno" "$HOME/.local/bin/zeno"; ln -sf "$APP/bin/zeno" "$HOME/.local/bin/hub"
ok "$(git -C "$APP" rev-parse --short HEAD)"

if [ "${1:-}" = "--guest" ]; then
  # A guest gets its own revocable token and nothing else: no init, no owner login, no fleet data, no service.
  [ $# -eq 3 ] || { printf "%s✗%s usage: install.sh --guest <zeno-url> <code>\n" "$R" "$N"; exit 1; }
  have=(); for c in claude codex; do command -v "$c" >/dev/null && have+=("$c"); done
  step "AI tools"; if [ ${#have[@]} -gt 0 ]; then ok "${have[*]}"; else warn "install claude (or codex) and log in; the guest runs tasks with this account's own login"; fi
  step "guest"; run "$APP/bin/zeno" guest join "$2" "$3" || { code=$?; printf "%s✗%s %s\n" "$R" "$N" "$(tail -n 1 "$LOG")"; [ "$code" != 2 ] || not_joined "zeno guest invite <label>"; exit 1; }; ok
  step "background service"; run "$APP/bin/zeno" guest install; ok
  printf "\n  The guest now runs in the background and at every login (stop it with: zeno guest uninstall).\n\n"
  exit 0
fi

missing=()
for c in claude codex gh; do command -v "$c" >/dev/null || missing+=("$c"); done
step "AI tools"; if [ ${#missing[@]} -eq 0 ]; then ok "claude, codex, gh"; else warn "missing: ${missing[*]} (install and log in for full capability)"; fi
echo

export ZENO_HOME="$HOME_DIR"
# interactive: pairing link (joining) or Cloudflare login (--primary); the questions read the terminal, not the piped script
# opened to see whether it is there: without a terminal (ssh with a command, a server's setup script) it exists, looks readable, and fails
code=0
if { : </dev/tty; } 2>/dev/null; then "$APP/bin/zeno" init "$@" </dev/tty || code=$?; else "$APP/bin/zeno" init "$@" </dev/null || code=$?; fi # not the piped script, which a question would eat
[ "$code" != 2 ] || not_joined "zeno pair"
[ "$code" = 0 ] || { on_fail; exit "$code"; }
step "background service"; run "$APP/bin/zeno" install; ok
echo
"$APP/bin/zeno" status --brief || true
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) printf "\n  %sAdd ~/.local/bin to your PATH to use the zeno command.%s\n" "$D" "$N";; esac
echo
