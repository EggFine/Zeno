// The gate in front of an agent's commands. Claude Code's --disallowedTools reads the command line as it was typed and
// Codex has no such list, so `bash -c "gh pr merge 3"` and `gh -R a/b pr merge 3` ran on both (2027-01-01). A run now has
// a folder first on its PATH with a small program named like each command on the list (gates.ts): it checks the
// arguments (gate-check.ts), then runs the real one or says why not. It costs the model nothing.
// It stops mistakes and detours, not an agent that sets out to get round it: that one can run a program by a path the gate
// does not know, or call GitHub with the login's token.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve, sep } from "node:path";
import { type Cfg, HOME_DIR } from "./core";
import { GIT_PLAIN, type Rules } from "./gate-check";
import { gateRules } from "./gates";
import { sweepRun } from "./prompt-cache";

type Env = Record<string, string | undefined>;
const ROOT = () => join(HOME_DIR, "gate");
const pathKey = (env: Env) => Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH"; // "Path" on Windows
const inGate = (dir: string, root = ROOT()) => resolve(dir || ".").toLowerCase().startsWith(root.toLowerCase() + sep);

/** The environment without the gate: for Zeno's own `gh` and `git`, which `zeno pr merge` and `zeno push` call after
 *  checks of their own, and for a daemon that an agent's run started. */
export function outsideGate(env: Env = process.env): Env {
  const { ZENO_GATE, ZENO_BASH_ENV, ZENO_ZDOTDIR, ZENO_CLAUDE_ENV_FILE, ...rest } = env;
  if (!ZENO_GATE) return { ...env };
  const key = pathKey(rest);
  rest[key] = (rest[key] ?? "").split(delimiter).filter((d) => !d || !inGate(d, dirname(ZENO_GATE))).join(delimiter);
  for (const [name, was] of [["BASH_ENV", ZENO_BASH_ENV], ["ZDOTDIR", ZENO_ZDOTDIR], ["CLAUDE_ENV_FILE", ZENO_CLAUDE_ENV_FILE]] as const)
    if (was) rest[name] = was; else delete rest[name];
  return rest;
}

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
/** A Windows folder as Git Bash writes it on its PATH. */
const unixPath = (p: string) => p.replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`).replaceAll("\\", "/");

/** The gate's program for one command: it finds the real one behind itself and lets what cannot matter straight through,
 *  as builds call git thousands of times. */
function script(name: string, gate: string, rules: Rules, bun: string): string {
  const own = [...rules.ask, ...rules.never].filter((r) => r.startsWith(`Bash(${name} `) || r === `Bash(${name}:*)`);
  const last = own.map((r) => r.match(/^Bash\([^*]* ([^\s*]+):\*\)$/)?.[1]);
  const check = (how: string) => `cd "$gate" && export ZENO_CWD="$here" && exec "$bun" ./gate-check.ts ${how} ${quote(name)} "$real" "$@"`;
  const quick = name === "gh" ? "" : name === "rm" && own.every((r) => /^Bash\(rm -rf [~/]:\*\)$/.test(r))
    ? `for a do case $a in /|//|/.|"$HOME"|"$HOME"/|"$HOME"/.) hit=1 ;; esac; done\n[ -n "$hit" ] || exec "$real" "$@"\n`
    : name === "git" ? own.length ? "" : `skip=
for a do
  if [ -n "$skip" ]; then skip=; continue; fi
  case $a in
    -C|-c|--git-dir|--work-tree|--namespace|--config-env|--attr-source) skip=1 ;;
    -*) ;;
    ${GIT_PLAIN.join("|")}) exec "$real" "$@" ;;
    *) hit=1; break ;;
  esac
done
[ -n "$hit" ] || exec "$real" "$@"\n`
    : last.every(Boolean) ? `for a do case $a in ${[...new Set(last)].map((w) => quote(w!)).join("|")}) hit=1 ;; esac; done\n[ -n "$hit" ] || exec "$real" "$@"\n` : "";
  return `#!/bin/sh
# Zeno's gate in front of \`${name}\`: what needs the owner's approval is refused here, everything else goes on to the real one.
gate=${quote(gate)} bun=${quote(bun)} here=$PWD real=\${ZENO_REAL-} hit=
unset ZENO_REAL
set -f; IFS=:
[ -n "$real" ] || for d in $PATH; do
  if [ -f "\${d:-.}/${name}" ] && [ -x "\${d:-.}/${name}" ] && [ ! -f "\${d:-.}/gate-check.ts" ]; then real=\${d:-.}/${name}; break; fi
done
set +f; unset IFS
[ -n "$real" ] || { echo ${quote(`${name}: command not found`)} >&2; exit 127; }
case $real in /*) ;; *) real=$here/$real ;; esac
${quick}[ -x "$bun" ] || bun=bun
${name === "git" ? check("run") : `${name === "gh" ? `[ "$1" != api ] || { ${check("run")}; } # the check may read what the call sends from a pipe
` : ""}(${check("check")}) || exit $?
exec "$real" "$@"`}
`;
}

/** git runs this with what a push is about to change and where: `git push` without a branch, settings and aliases all end
 *  up here. A remote on this disk is somebody's test. */
const prePush = (branches: string[]) => `#!/bin/sh
# Zeno's gate: nothing is pushed to ${branches.join(" or ")}, no tag is pushed and no history is rewritten without the owner's approval.
refuse() {
  echo "Zeno's gate refused this push: $1 needs the owner's approval, and this task holds none. This is no fault of the machine or its login: do not retry it, do not look for another way to do the same, and do not hand it to another task. Push your own branch and open a pull request; when that cannot do, return \\"needs_decision\\" with an option that says you run it." >&2
  exit 1
}
none=0000000000000000000000000000000000000000
refs=$(cat)
case $2 in /*|./*|../*|file://*|[A-Za-z]:[\\\\/]*) here=1 ;; *:*) here= ;; *) here=1 ;; esac
[ -n "$here" ] || [ -z "$refs" ] || while read -r from new to old; do
  case $to in ${branches.map((b) => `refs/heads/${b}`).join("|")}) refuse "a push to \${to#refs/heads/}" ;; refs/tags/*) refuse "pushing a tag, which is how many projects release," ;; esac
  [ -z "$ZENO_FORCED" ] || refuse "a force push"
  case $new$old in $none*|*$none) ;; *) git merge-base --is-ancestor "$old" "$new" 2>/dev/null || refuse "a force push" ;; esac
done <<END
$refs
END
[ -n "$ZENO_HOOKS" ] && [ -x "$ZENO_HOOKS/pre-push" ] || exit 0
if [ -n "$refs" ]; then printf '%s\\n' "$refs" | "$ZENO_HOOKS/pre-push" "$@"; else "$ZENO_HOOKS/pre-push" "$@" </dev/null; fi
`;
const passHook = (name: string) => `#!/bin/sh\n[ -n "$ZENO_HOOKS" ] && [ -x "$ZENO_HOOKS/${name}" ] || exit 0\nexec "$ZENO_HOOKS/${name}" "$@"\n`;

/** The commands that get a program of the gate, of those this machine has. `pkill` and `killall` get none: scripts use
 *  them for their own children, Claude is refused them as typed, and Codex's sandbox reaches no other task's processes. */
const NO_PROGRAM = ["pkill", "killall", ...(process.platform === "win32" ? ["rm"] : [])];
function gatedCommands(rules: Rules, dirs: string[], exe: string): { name: string; at: string[] }[] {
  const names = [...rules.ask, ...rules.never].map((r) => r.match(/^Bash\(([\w.+-]+)(?: .*|:\*)?\)$/s)?.[1]).filter((n): n is string => !!n && !NO_PROGRAM.includes(n));
  if (rules.branches.length) names.push("git");
  return [...new Set(names)].map((name) => ({ name, at: dirs.map((d) => join(d, name + exe)).filter((f) => { try { return statSync(f).isFile(); } catch { return false; } }) })).filter((c) => c.at.length);
}

/** Writes the gate for these rules, and returns its folder. Named after what is in it: an update or another setting is
 *  another folder, so a run that is under way keeps its own. */
function build(rules: Rules, path: string): string {
  const windows = process.platform === "win32", exe = windows ? ".exe" : "";
  const dirs = [...new Set([...path.split(delimiter), ...(windows ? [] : ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"])])].filter((d) => d && !inGate(d));
  const commands = gatedCommands(rules, dirs, exe);
  const source = readFileSync(join(import.meta.dir, "gate-check.ts"), "utf8");
  const files = (gate: string): Record<string, string> => {
    const first = quote(windows ? unixPath(gate) : gate);
    // a login shell puts the folders of the system and of the user's profile in front again; so does Claude's snapshot of the user's shell
    const front = `case $PATH in ${first}:*) ;; *) export PATH=${first}:"$PATH" ;; esac`;
    // gh and git by their full path: a shell looks for a function of that name first, slashes or not. It runs that very one,
    // or a script of the user's that calls it would come back to itself. Not for what runs servers (bun, npm): `$!` of a
    // function in the background is a shell's
    const named = windows ? "" : commands.filter((c) => c.name === "gh" || c.name === "git").flatMap((c) => c.at.filter((f) => /^[\w./+-]+$/.test(f)).map((f) => `function ${f} { ZENO_REAL=${f} ${quote(join(gate, c.name))} "$@"; }\n`)).join("");
    const zsh = (file: string) => `ZDOTDIR=\${ZENO_ZDOTDIR:-$HOME}\n[[ ! -r $ZDOTDIR/${file} ]] || . "$ZDOTDIR/${file}"\n`;
    const back = `export ZDOTDIR=${quote(join(gate, "zsh"))}\n`;
    return {
      "gate-check.ts": source,
      "rules.json": JSON.stringify(rules),
      "shell": named,
      "bash_env": `[ -z "\${ZENO_BASH_ENV-}" ] || . "$ZENO_BASH_ENV"\nif shopt -q login_shell || [[ ":$PATH:" != *:${first}:* ]]; then ${front}; fi\n${named}`,
      "claude_env": `[ -z "\${ZENO_CLAUDE_ENV_FILE-}" ] || . "$ZENO_CLAUDE_ENV_FILE"; export PATH=${first}:"$PATH"; . ${quote(unixPath(join(gate, "shell")))}\n`,
      // the user's own files still count, wherever they keep them
      "zsh/.zshenv": `zeno_path=$PATH\n${zsh(".zshenv")}export ZENO_ZDOTDIR=$ZDOTDIR\n${back}[[ $PATH == $zeno_path && ":$PATH:" == *:${first}:* ]] || { ${front}; }\nunset zeno_path\n${named}`,
      ...Object.fromEntries([".zprofile", ".zshrc", ".zlogin"].map((f) => [`zsh/${f}`, `${zsh(f)}${back}${front}\n`])),
      ...(rules.branches.length ? { "hooks/pre-push": prePush(rules.branches), "hooks/reference-transaction": passHook("reference-transaction") } : {}),
      ...(windows ? {} : Object.fromEntries(commands.map((c) => [c.name, script(c.name, gate, rules, process.execPath)]))),
    };
  };
  const gate = join(ROOT(), createHash("sha256").update(JSON.stringify([files("<gate>"), commands.map((c) => c.name)])).digest("hex").slice(0, 16));
  mkdirSync(join(gate, "zsh"), { recursive: true, mode: 0o700 });
  mkdirSync(join(gate, "hooks"), { recursive: true });
  for (const [name, text] of Object.entries(files(gate))) { // again on every run, should something have changed them
    const file = join(gate, name);
    try { if (readFileSync(file, "utf8") === text) continue; } catch {}
    writeFileSync(`${file}.${process.pid}.tmp`, text, { mode: 0o755 });
    renameSync(`${file}.${process.pid}.tmp`, file);
  }
  if (windows) compile(gate, commands.map((c) => c.name));
  const now = new Date();
  utimesSync(gate, now, now);
  sweepRun(ROOT());
  return gate;
}

/** Windows starts no script by the name `gh`, and a .cmd file would cut a pull request's text at its first line break: the
 *  check becomes a program there, one file under the name of each command. */
function compile(gate: string, names: string[]): void {
  const missing = names.filter((n) => !existsSync(join(gate, `${n}.exe`)));
  if (!missing.length) return;
  const first = join(gate, `${names[0]}.exe`);
  if (!existsSync(first)) {
    const tmp = join(gate, `zeno-gate-${process.pid}.exe`);
    const r = Bun.spawnSync([process.execPath, "build", "--compile", "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", "./gate-check.ts", "--outfile", tmp],
      { cwd: gate, stdin: "ignore", stdout: "ignore", stderr: "pipe", windowsHide: true });
    if (r.exitCode !== 0) throw new Error(`bun build: ${r.stderr.toString().trim().slice(-500)}`);
    renameSync(tmp, first);
  }
  for (const n of missing.filter((m) => m !== names[0])) {
    const file = join(gate, `${n}.exe`);
    try { linkSync(first, file); } catch { if (!existsSync(file)) copyFileSync(first, file); }
  }
}

/** The variables that put a run behind the gate; `env` is what the run gets otherwise. Without a gate the run still goes
 *  on, as it has its instructions and Claude its own list, and the daemon's log says why. */
export function gateEnv(cfg: Cfg, approved = false, env: Env = process.env): Record<string, string> {
  try {
    const plain = outsideGate(env), key = pathKey(plain), gate = build(gateRules(cfg, approved), plain[key] ?? "");
    const at = (f: string) => join(gate, f).replaceAll("\\", "/");
    return {
      [key]: `${gate}${delimiter}${plain[key] ?? ""}`, ZENO_GATE: gate,
      BASH_ENV: at("bash_env"), ZENO_BASH_ENV: plain.BASH_ENV ?? "",
      ZDOTDIR: at("zsh"), ZENO_ZDOTDIR: plain.ZDOTDIR ?? "",
      CLAUDE_ENV_FILE: at("claude_env"), ZENO_CLAUDE_ENV_FILE: plain.CLAUDE_ENV_FILE ?? "",
    };
  } catch (e) {
    console.error(`gate: this run goes without it (${e})`);
    return {};
  }
}

/** Codex's flags for the same variables: the user's `shell_environment_policy` may keep them from its commands. PATH is
 *  left out, as Codex would put this one in place of what the login shell made of it; `bash_env` sees to that. */
export const codexGateArgs = (gate: Record<string, string>): string[] =>
  Object.entries(gate).filter(([k]) => k.toUpperCase() !== "PATH").flatMap(([k, v]) => ["-c", `shell_environment_policy.set.${k}=${JSON.stringify(v)}`]);
