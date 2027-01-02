// What stands in front of `gh`, `git` and the other commands of an agent's run (gate.ts puts it there): it looks at the
// arguments the command really gets, so quotes, `bash -c`, `-R owner/repo` and scripts make no difference.
// gate.ts copies this file into the gate's folder, so it imports nothing of Zeno: a run keeps the check it started with
// while Zeno updates itself.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";

/** `ask`: what an owner's approval opens, `never`: what nothing opens (both in Claude Code's rule form), `branches`: the
 *  branches nobody pushes to. An approved run has neither `ask` nor `branches`. */
export type Rules = { ask: string[]; never: string[]; branches: string[] };
/** Why a command does not run. `open`: an approval would change that. */
export type Refusal = { what: string; open: boolean };

// ---------------------------------------------------------------- a rule against a command

/** Whether `args` begin with `words`, the command's own options in between left out (`gh -R a/b pr merge`, `npm -w x
 *  publish`). An option may have a value of its own, so what follows one counts both ways. */
export function begins(args: string[], words: string[]): number[] {
  let at = [0];
  for (const word of words) {
    const seen = new Set(at);
    for (const p of seen) if (/^[-+]./.test(args[p] ?? "")) { seen.add(p + 1); if (!/=|^\+/.test(args[p]!)) seen.add(p + 2); }
    at = [...seen].filter((p) => args[p] === word).map((p) => p + 1);
  }
  return at;
}

/** Whether a rule such as `Bash(gh pr merge:*)` or `Bash(kubectl * --all)` is about this command. */
export function matches(rule: string, name: string, args: string[]): boolean {
  const m = rule.match(/^Bash\((.+?)(:\*)?\)$/s);
  if (!m) return false;
  if (m[1]!.includes("*")) {
    const re = m[1]!.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*").replace(/ \.\*$/, "( .*)?");
    return new RegExp(`^${re}$`, "s").test([name, ...args].join(" "));
  }
  const [program, ...words] = m[1]!.trim().split(/\s+/);
  return program === name && begins(args, words).some((p) => m[2] || p >= args.length);
}

// ---------------------------------------------------------------- gh

/** The values of an option, in each way gh takes them: `-f a`, `-fa`, `--field a`, `--field=a`. */
function values(args: string[], short: string, long: string): string[] {
  return args.flatMap((a, i) => a === short || a === long ? [args[i + 1] ?? ""]
    : a.startsWith(`${long}=`) ? [a.slice(long.length + 1)] : /^-[A-Za-z]./.test(a) && a.startsWith(short) ? [a.slice(2).replace(/^=/, "")] : []);
}
const API_VALUE = /^(-[XfFHqtp]|--(method|field|raw-field|header|jq|template|preview|input|cache|hostname))$/;

/** What a `gh api` call does, in the words of the command it replaces. `read`: the text of a file it sends. */
export function apiAction(args: string[], branches: string[], read: (file: string) => string): string | undefined {
  const fields = [...values(args, "-f", "--raw-field"), ...values(args, "-F", "--field")], input = values(args, "--input", "--input");
  const method = (values(args, "-X", "--method").pop() ?? (fields.length || input.length ? "POST" : "GET")).toUpperCase();
  const target = args.find((a, i) => i > 0 && !a.startsWith("-") && !API_VALUE.test(args[i - 1]!)) ?? "";
  const path = target.replace(/^https?:\/\/[^/]+\/(api\/v3\/)?/, "").replace(/^\//, "").replace(/[?#].*$/, "").replace(/\/$/, "");
  const sent = [...fields.map((f) => f.replace(/^([^=]*=)@(.+)$/s, (_, key, file) => key + read(file))), ...input.map(read)];
  const text = sent.join("\n");
  const onBranch = (names: string[]) => names.some((b) => new RegExp(`(^|["'\\s:=/])${b}(["'\\s]|$)`, "m").test(text));
  if (path === "graphql") {
    if (/\b(mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|mergeBranch)\b/.test(text)) return "gh pr merge";
    if (/\bdeleteRepository\b/.test(text)) return "gh repo delete";
    if (/\b(updateRepository|archiveRepository)\b/.test(text)) return "gh repo edit";
    if (/\b(createCommitOnBranch|updateRefs?)\b/.test(text) && onBranch(branches)) return "git push to a protected branch";
    return;
  }
  const repo = path.match(/^repos\/[^/]+\/[^/]+(?:\/(.*))?$/);
  if (!repo || method === "GET" || method === "HEAD") return;
  const at = repo[1] ?? "";
  if (/^pulls\/\d+\/merge$|^merges$/.test(at)) return "gh pr merge";
  if (at === "releases" || (at === "git/refs" && /refs\/tags\//.test(text))) return "gh release create";
  if (/^(actions|codespaces|dependabot)\/secrets\b|^environments\/[^/]+\/secrets\b/.test(at)) return "gh secret";
  if (!at) return method === "DELETE" ? "gh repo delete" : "gh repo edit";
  const ref = at.match(/^git\/refs\/heads\/(.+)$/)?.[1];
  // a file written over the API is a commit, on the default branch unless it names another
  if (ref ? branches.includes(ref) : at.startsWith("contents/") && (!/["']?\bbranch["']?\s*[=:]/.test(text) || onBranch(branches))) return "git push to a protected branch";
}

/** The arguments with one of gh's aliases written out (`gh alias set mm 'pr merge'`); what an alias hands to a shell comes
 *  back to the gate by itself. */
function unalias(args: string[], aliases: () => string): string[] {
  const i = args.findIndex((a, n) => !a.startsWith("-") && !/^(-R|--repo)$/.test(args[n - 1] ?? ""));
  if (i < 0 || /^(api|auth|browse|cache|codespace|completion|config|gist|help|issue|label|org|pr|project|release|repo|ruleset|run|search|secret|status|variable|workflow)$/.test(args[i]!)) return args;
  const line = aliases().split("\n").find((l) => l.startsWith(`${args[i]}:`));
  const words = line?.slice(args[i]!.length + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
  return !words || words.startsWith("!") ? args : [...args.slice(0, i), ...words.split(/\s+/), ...args.slice(i + 1)];
}

// ---------------------------------------------------------------- git

/** git's own options that stand before the command and take a value. */
const GIT_VALUE = /^(-C|-c|--git-dir|--work-tree|--namespace|--config-env|--attr-source)$/;
export function gitCommand(args: string[]): number {
  let i = 0;
  while (i < args.length && args[i]!.startsWith("-")) i += GIT_VALUE.test(args[i]!) ? 2 : 1;
  return i;
}

/** A push that rewrites history or takes every branch, as its arguments ask for it. The pre-push hook (gate.ts) sees the
 *  rest: where the push really goes, and a rewrite that the repository's own settings ask for. */
export const forced = (args: string[]) => args.some((a) => /^--(forc|mi|al|branches)/.test(a) || /^-[vqdnu46]*f/.test(a) || /^\+./.test(a));

// ---------------------------------------------------------------- the whole check

export type Ask = {
  /** Text of a file the command sends, "" when it cannot be read. */
  read?: (file: string) => string;
  /** Output of the real program, for its aliases. */
  run?: (args: string[]) => string;
};

/** Why this command may not run; for git also whether the pre-push hook has to watch it, and if it is a forced push. */
export function check(rules: Rules, name: string, args: string[], { read = () => "", run = () => "" }: Ask = {}): { refused?: Refusal; push?: "push" | "forced" } {
  const on = (command: string, open = rules.ask) => open.find((r) => r.startsWith(`Bash(${command}`));
  if (name === "gh") {
    const full = unalias(args, () => run(["alias", "list"]));
    args = full.map((a, i) => (a === "new" && full[i - 1] === "release" ? "create" : a));
    if (begins(args, ["api"]).length) {
      const does = apiAction(args, rules.branches, read);
      if (does && on(does, rules.never)) return { refused: { what: does, open: false } };
      if (does && (on(does) || (does.startsWith("git push") && rules.branches.length))) return { refused: { what: does, open: true } };
    }
  }
  if (name === "rm" && rules.never.some((r) => r.startsWith("Bash(rm -rf ")) && args.some((a) => /^-[^-]*[rR]|^--rec/.test(a))) {
    const target = args.find((a) => !a.startsWith("-") && [homedir(), resolve("/")].includes(resolve(a)));
    if (target) return { refused: { what: `rm -r ${target}`, open: false } };
  }
  for (const [list, open] of [[rules.never, false], [rules.ask, true]] as const) {
    const rule = list.find((r) => matches(r, name, args));
    if (rule) return { refused: { what: rule.replace(/^Bash\((.*?)(:\*)?\)$/s, "$1"), open } };
  }
  if (name !== "git" || !rules.branches.length) return {};
  let at = gitCommand(args), words = args.slice(at);
  for (let hop = 0; hop < 5 && words.length && !BUILTIN.test(words[0]!); hop++) {
    const alias = run([...args.slice(0, at), "config", "--get", `alias.${words[0]}`]).trim();
    if (!alias) break;
    if (alias.startsWith("!")) return /push/.test(`${alias} ${words.join(" ")}`) ? { push: "push" } : {};
    words = [...alias.split(/\s+/), ...words.slice(1)];
  }
  if (words[0] === "send-pack" || words[0] === "http-push") return { refused: { what: `git ${words[0]}`, open: true } };
  if (words[0] === "subtree" && words.includes("push")) return { push: "push" };
  return words[0] === "push" ? { push: forced(words.slice(1)) ? "forced" : "push" } : {};
}

/** git's commands an agent uses all day. None of them pushes by itself and git takes no alias of these names, so the gate lets them
 *  straight through; any other word is looked up as an alias first. */
export const GIT_PLAIN = "add am apply archive bisect blame branch bundle cat-file check-ignore checkout cherry cherry-pick clean clone commit config describe diff diff-tree fetch for-each-ref format-patch gc grep hash-object help init log ls-files ls-remote ls-tree merge merge-base mv notes pull range-diff read-tree rebase reflog remote reset restore rev-list rev-parse revert rm shortlog show show-ref sparse-checkout stash status submodule switch symbolic-ref tag update-index update-ref version worktree write-tree".split(" ");
const BUILTIN = new RegExp(`^(${[...GIT_PLAIN, "push", "send-pack", "http-push", "subtree"].join("|")})$`);

export const refusalText = (r: Refusal) => `Zeno's gate refused this command: ${r.open
  ? `\`${r.what}\` needs the owner's approval, and this task holds none. This is no fault of the machine or its login: do not retry it, do not look for another way to do the same, and do not hand it to another task. Do everything else first, then return "needs_decision" with an option that says you run it; the owner's answer opens the gate for this task.`
  : `\`${r.what}\` is never allowed here, and no approval opens it. Do not look for another way to do the same.`}`;

// ---------------------------------------------------------------- run as the program itself

/** The first `name` on the PATH that is not a gate's, told by this file in it: Windows has two names for one folder
 *  (`C:\Users\RUNNER~1`), and a gate that took itself for the real program would start itself for ever. */
function real(name: string): string | undefined {
  const path = (process.env.PATH ?? "").split(delimiter).filter((d) => d && !existsSync(join(d, "gate-check.ts"))).join(delimiter);
  return Bun.which(name, { PATH: path }) ?? undefined;
}

/** `gate-check.ts check|run <name> <real program> <args…>` from the gate's shell scripts. `check` says with its exit code
 *  whether the script may go on; `run` runs the program too. The Windows program (gate.ts) has its own name as the command
 *  and always runs it. */
async function main() {
  const compiled = /\$bunfs|~BUN/.test(import.meta.path), here = compiled ? dirname(process.execPath) : import.meta.dir;
  const [mode, name, program, args] = compiled
    ? ["run", basename(process.execPath).replace(/\.exe$/i, "").toLowerCase(), "", process.argv.slice(2)] as const
    : [process.argv[2]!, process.argv[3]!, process.argv[4]!, process.argv.slice(5)] as const;
  // the scripts start bun in the gate's folder: in a project it would load that project's bunfig.toml and .env
  const cwd = process.env.ZENO_CWD;
  if (cwd) { process.chdir(cwd); process.env.PWD = cwd; delete process.env.ZENO_CWD; }
  const bin = program || real(name);
  if (!bin) { console.error(`${name}: command not found`); process.exit(127); }
  const rules: Rules = JSON.parse(readFileSync(join(here, "rules.json"), "utf8"));
  let stdin: string | undefined;
  const read = (file: string) => { try { return file === "-" ? (mode === "run" ? stdin ??= readFileSync(0, "utf8") : "") : readFileSync(file, "utf8"); } catch { return ""; } };
  const run = (a: string[]) => { try { return Bun.spawnSync([bin, ...a], { stdin: "ignore", stdout: "pipe", stderr: "ignore", env: process.env, windowsHide: true }).stdout.toString(); } catch { return ""; } };
  const { refused, push } = check(rules, name, args, { read, run });
  if (refused) { console.error(refusalText(refused)); process.exit(1); }
  if (mode === "check") return;
  let argv = args;
  const env: Record<string, string | undefined> = { ...process.env };
  if (push) {
    // right before the command: the last `-c` wins, and a push without the hook is a push nobody looked at
    const at = gitCommand(args), skip = args.some((a) => /^--no-ver/.test(a));
    argv = [...args.slice(0, at), "-c", `core.hooksPath=${join(here, "hooks")}`, ...args.slice(at).filter((a) => !/^--no-ver/.test(a))];
    // the repository's own hooks: a relative core.hooksPath counts from where git runs a hook, which is where ours goes on to it
    const own = run([...args.slice(0, at), "config", "--type=path", "--get", "core.hooksPath"]).trim();
    env.ZENO_HOOKS = skip ? "" : own || resolve(cwdOf(args), run([...args.slice(0, at), "rev-parse", "--git-path", "hooks"]).trim());
    env.ZENO_FORCED = push === "forced" ? "1" : "";
  }
  const child = Bun.spawn([bin, ...argv], { stdin: stdin === undefined ? "inherit" : new Blob([stdin]), stdout: "inherit", stderr: "inherit", env, windowsHide: true });
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => child.kill(s));
  process.exit(await child.exited);
}
/** Where git's `-C` options lead: `rev-parse --git-path` answers from there. */
const cwdOf = (args: string[]) => args.slice(0, gitCommand(args)).reduce((dir, a, i, all) => (all[i - 1] === "-C" ? resolve(dir, a) : dir), ".");

if (import.meta.main) await main();
