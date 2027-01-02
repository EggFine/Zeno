// Dumb, hard-coded gates for irreversible / outward-facing actions.
// These are enforced mechanically, not left to model judgment: by the programs in front of a run's commands (gate.ts), and
// before that by what the CLI itself refuses (Claude Code --disallowedTools, Antigravity `permissions.deny`).
// To run a gated action, an agent must go through `needs_decision`; after owner approval the
// follow-up task is created with `gate_override: <decision id>` and the approvable gates (APPROVABLE_GATES) are
// relaxed until the task ends, including runs after it parks on "waiting" (D-0075); a new needs_decision or a
// finished run clears it. A decision card does not record which action it approves, so everything else stays denied.
import type { Cfg } from "./core";
import type { Rules } from "./gate-check";
import { GH_REST_GATES } from "./github";

const PROTECTED_PUSH_BRANCHES = ["main", "master"];
// --all and --mirror can include the protected branches.
const RESTRICTED_PUSH_FLAGS = ["--force", "-f", "--all", "--mirror"];

/** Explicit pushes to main/master: `origin main`, `-u origin main`,
 *  `HEAD:main`, `HEAD:refs/heads/main`, `+main`, `main --tags`, `git -C dir push ...` (T-J0438). A `*` inside a Claude Code
 *  rule is a wildcard over the whole command; rules that use it must not end in the legacy `:*` (it would read the `*`
 *  literally). Each Bash subcommand of `cd x && git push ...` is checked on its own. Branches that only contain the
 *  name (`agent/fix-main`, `main-docs`) still push; `zeno push` runs git itself, outside the agent's Bash tool. */
export function defaultBranchPushGates(branches = PROTECTED_PUSH_BRANCHES): string[] {
  const refs = (b: string) => [` ${b}`, ` +${b}`, `:${b}`, ` refs/heads/${b}`, ` +refs/heads/${b}`, `:refs/heads/${b}`];
  return ["git push *", "git -C * push *"].flatMap((push) =>
    branches.flatMap((b) => refs(b).flatMap((r) => [`Bash(${push}${r})`, `Bash(${push}${r} *)`])));
}

/** A push that rewrites history or takes every branch, with the flag anywhere: `git push origin x --force`,
 *  `git -C dir push -f`, `git push origin +x`. ` --force*` also covers --force-with-lease. A `+` names a refspec only
 *  after a space, so `git push origin feat+x` still goes. */
export function restrictedPushGates(flags = RESTRICTED_PUSH_FLAGS): string[] {
  return ["git push", "git -C * push"].flatMap((push) => [
    ...flags.flatMap((f) => f === "--force" ? [`Bash(${push} ${f}*)`, `Bash(${push} * ${f}*)`]
      : [`Bash(${push} ${f})`, `Bash(${push} ${f} *)`, `Bash(${push} * ${f})`, `Bash(${push} * ${f} *)`]),
    `Bash(${push} * +*)`,
  ]);
}

const OTHER_APPROVABLE_GATES = [
  "Bash(gh pr merge:*)",
  "Bash(gh pr review --approve:*)",
  "Bash(gh release create:*)",
  "Bash(gh repo edit:*)",
  "Bash(cargo publish:*)",
  "Bash(npm publish:*)",
  "Bash(bun publish:*)",
];

/** "Must ask" actions (policies/autonomy.md): an owner decision may approve these for one task. */
export const APPROVABLE_GATES = [
  ...OTHER_APPROVABLE_GATES,
  ...defaultBranchPushGates(),
  ...restrictedPushGates(),
];

/** What a run is told about its own gates before it starts. An approval opens them for one task only, so a followup that
 *  quotes it is still refused: agents took that refusal for a fault of the machine and passed an approved release on to
 *  two more machines (T-H0099, T-J0213), or left it half done (T-J1225).
 *  `gh pr review --approve` is left out: reviewers do submit their verdict as an Approve review (policies/autonomy.md). */
export function approvalPrompt(approval?: string): string {
  const commands = `${OTHER_APPROVABLE_GATES.filter((g) => !g.includes("--approve")).map((g) => `\`${g.slice("Bash(".length, -":*)".length)}\``).join(", ")}, a force push, and \`git push\` to main or master or of a tag`;
  if (!approval) return `# Owner approval
This task holds no owner approval, so these commands are refused before they run, on every machine: ${commands}. An approval the task text quotes from another task does not count: it stays with the task that asked. A refusal is this gate, not a fault of the machine or its login: do not retry it, work around it or hand the step to another task. When a step needs one of them and nothing above gives you another command for it, do everything else first, then return "needs_decision" with an option that says you run it ("A: I publish foo 1.2.0 to crates.io now"): the owner's answer opens the gate for this task. A pull request that only waits to be merged needs no card.`;
  return `# Owner approval
This task holds the owner's approval ${approval}. It covers what the chosen option says and nothing more; that may be none of the commands here. It stays with this task: a followup does not get it, and is refused ${commands}. So run an approved step that needs one of them yourself; everything else can go to followups as usual. If this machine lacks what a step needs (a registry login, a signing key), save what the next run needs (push the branch, notes under reports/), then return "waiting" with an extra field "move_to": "<host>", a name from fleet/hosts/: this task then continues on that machine, still approved. The approval ends when you return "delegated", "needs_decision" or "done"; while approved steps are left, return "waiting" (its followups are created too).`;
}

/** Never a legitimate outcome of a decision card: denied even under gate_override. */
export const ALWAYS_GATES = [
  "Bash(gh repo delete:*)",
  "Bash(gh secret:*)",
  "Bash(rm -rf /:*)",
  "Bash(rm -rf ~:*)",
  // Kill by pattern hits other tasks' processes on a shared machine. On macOS, pkill stops reading options at the
  // pattern, so `pkill -f "cargo build" -U jason` also matches "jason" and killed every running agent (T-J0030).
  // Agents kill their own processes by PID instead.
  "Bash(pkill:*)",
  "Bash(killall:*)",
];

export const DEFAULT_GATES = [...APPROVABLE_GATES, ...ALWAYS_GATES];

function denied(cfg: Cfg, override: boolean, defaults = DEFAULT_GATES): string[] {
  // `extra` is the owner's hard-block list and a card cannot say which entry it approved, so it stays denied.
  // REST-loop gates are quota etiquette and relax as before: an approved settings change may need one `gh api repos/...`.
  if (override) return [...ALWAYS_GATES, ...(cfg.gates?.extra ?? [])];
  return [...defaults, ...(cfg.gates?.github_rest === false ? [] : GH_REST_GATES), ...(cfg.gates?.extra ?? [])];
}

export function claudeDisallowed(cfg: Cfg, override = false): string[] {
  return denied(cfg, override);
}

/** The same list for the programs in front of every CLI's commands (gate.ts), which see more than the typed rules do. So two
 *  things stay out of it: GH_REST_GATES, etiquette that would stop a project's own scripts, and `gh pr review --approve`,
 *  as the review that the owner asks for in the app is told to end in one. */
export const gateRules = (cfg: Cfg, override = false): Rules => ({
  ask: override ? [] : OTHER_APPROVABLE_GATES.filter((g) => !g.includes("--approve")),
  never: [...ALWAYS_GATES, ...(cfg.gates?.extra ?? [])],
  branches: override ? [] : PROTECTED_PUSH_BRANCHES,
});

const AGY_ACTION = /^(?:command|write_file|read_file|read_url|execute_url|download_url|mcp|unsandboxed)\(/;
const escRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Translate a Claude Code shell deny rule into an Antigravity command rule. */
export function toAgyDenyRule(rule: string, platform = process.platform): string | null {
  if (AGY_ACTION.test(rule)) return rule;
  const m = rule.match(/^Bash\((.+?)(?::\*)?\)$/);
  if (!m) return null;
  const pattern = m[1].trim();
  if (!pattern) return null;
  // Claude's wildcard can span any number of arguments. Agy regexes on POSIX match one token at a
  // time, so only the fixed prefix before the wildcard can be translated without narrowing the deny.
  const wildcard = pattern.indexOf("*");
  const prefix = wildcard === -1 ? pattern : pattern.slice(0, wildcard);
  if (!prefix) return "command(*)";
  const fixed = prefix.trimEnd();
  const partialToken = prefix === fixed && (wildcard !== -1 || /[/~]$/.test(fixed)); // "~" is also "~/" and what is in it
  // Agy's Windows matcher checks the full command line, including any arguments.
  if (platform === "win32") {
    const command = escRegex(fixed).replace(/\s+/g, "\\s+");
    return `command(regex:${command}${partialToken ? ".*" : "(\\s+.*)?"})`;
  }
  return partialToken ? `command(regex:${escRegex(fixed)}.*)` : `command(${fixed})`;
}

/** defaultBranchPushGates and restrictedPushGates in Antigravity's rules: translated one by one they would all become
 *  `command(git push)`, which also stops an agent from pushing its own branch. */
function agyPushGates(platform: string): string[] {
  const branch = `(refs/heads/)?(${PROTECTED_PUSH_BRANCHES.map(escRegex).join("|")})`;
  // a `+` in front rewrites history on whatever branch it names; `:` and a wildcard on both sides take every branch
  const destination = `(\\+.*|${branch}|.*:${branch}|:|.*\\*.*:.*\\*.*)`;
  const flag = `(${RESTRICTED_PUSH_FLAGS.map((f) => f === "--force" ? `${f}.*` : f).join("|")}|--branches)`;

  if (platform === "win32") {
    // Quoted paths, remotes, and refspecs may contain spaces in the raw Windows command line.
    const word = String.raw`("[^"]*"|'[^']*'|[^\s"']+)`;
    const quoted = (pattern: string) => `(${pattern}|"${pattern}"|'${pattern}')`;
    const start = `git(\\s+-[^\\s"']*("[^"]*"|'[^']*')?(\\s+${word})?)*\\s+push`; // git's own options, some with a value
    const tail = `(\\s+${word})*`;
    return [
      `command(regex:${start}${tail}\\s+${quoted(flag)}${tail})`,
      `command(regex:${start}\\s+${word}${tail}\\s+${quoted(destination)}${tail})`,
    ];
  }

  // POSIX regex rules match a prefix one token at a time. Check each possible position;
  // deny pushes whose argument count exceeds the generated rules.
  const maxArgs = 12;
  const maxOptions = 4;
  const blockedArg = `(${flag}|${destination})`;
  // git's own options stand before "push", some with a value of their own ("-C dir", "-c a=b", "--no-pager")
  const starts = ["git push", ...Array.from({ length: maxOptions * 2 }, (_, i) => `git -.*${" .*".repeat(i)} push`)];
  return [
    ...starts.flatMap((start) => [
      `command(regex:${start} ${flag})`,
      ...Array.from({ length: maxArgs - 1 }, (_, i) =>
        `command(regex:${start}${" .*".repeat(i + 1)} ${blockedArg})`),
      `command(regex:${start}${" .*".repeat(maxArgs + 1)})`,
    ]),
    `command(regex:git${" -[Cc] .*".repeat(maxOptions)} -[Cc])`,
  ];
}

/** Hard-gate deny list for the Antigravity CLI (`--settings` `permissions.deny`). */
export function agyDenied(cfg: Cfg, override = false, platform = process.platform): string[] {
  const defaults = override ? [] : [...OTHER_APPROVABLE_GATES, ...agyPushGates(platform), ...ALWAYS_GATES];
  const rules = denied(cfg, override, defaults).map((rule) => toAgyDenyRule(rule, platform));
  return [...new Set(rules.filter((r): r is string => !!r))];
}
