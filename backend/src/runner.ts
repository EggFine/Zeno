// Builds the prompt for an agent, runs Claude Code / Codex / Antigravity headless, parses the structured result.
import { leaseHeld, registerAgent, unregisterAgent } from "./bench";
import { prioritized } from "./priority";
import { scoped } from "./scope";
import { usesTaskTmp } from "./tasktmp";
import { accountSpent, quietLimitMinutes, stallCheck, suspendedMs } from "./stall";
import { FLAGS_PER_DAY } from "./briefing";
import type { WaitReason } from "./waits";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { AGY_ANSWER_ONLY, AGY_PROGRESS, AGY_STREAM, agyEffortInstead, agyError, agyInitModel, agyMessages, agyModelArgs, agyPlan, agyResult, agySettingsJson, agyTextDelta, agyToolStep, agyUserMessage } from "./agy-output";
import { codexMessage, codexStep, codexTodos, codexTurnError } from "./codex-output";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  type Cfg, type PlanItem, HOME_DIR, L, P, ROOT, agentActivity, agentName, atFollowupLimit, precedents, readPolicies, readMemory, readIf, unshim, readTail, recentJournal, signature,
  promptStdin, AGENT_CLIS, DEFAULT_CLAUDE_MODEL, cliOrder, teamClis,
} from "./core";
import { codexGateArgs, gateEnv } from "./gate";
import { agyDenied, approvalPrompt, claudeDisallowed } from "./gates";
import { mergePrompt } from "./merge";
import { channelPrompt } from "./channels";
import { agyMcpConfig, claudeMcpConfig, codexMcpLaunch, mcpServers, usableMcp, withOAuth } from "../../src/state/mcp-servers";
import { accountEnv, claudeAuthArgs, claudeAuthSettings, onAccounts } from "./accounts";
import { claudeModel } from "../cloud/src/models";
import { addUsage, dropSession, fingerprint, newUsage, RESUME_CONTEXT, saveSession, type Session, sweepRun, takesFixedPart, textFile, type Usage, usageLine, warmSession } from "./prompt-cache";
import { RULES_FILE, loadedRules, writeRules } from "./rules";
import { sharedSecrets } from "./secrets";
import { slackDir } from "./slack";
import { discordDir } from "./discord";

export type Result = {
  status: "done" | "needs_decision" | "failed" | "delegated" | "waiting";
  wait_minutes?: number;
  waiting_on?: string;
  wait_check?: string;
  wait_kind?: "human" | "ci" | "event";
  wait_reason?: WaitReason;
  wait_until?: string;
  /** An approved task that needs another machine continues there (backend/src/waits.ts `moveTarget`). */
  move_to?: string;
  summary: string;
  question?: string;
  options?: string[];
  recommendation?: string;
  /** What the card asks the owner to accept or to look at; backend/src/decisions.ts `cardLacks` checks the evidence. */
  about?: string[];
  lessons?: string[];
  attachments?: string[];
  /** Ask for a place in the owner's Briefing (backend/src/briefing.ts); rationed per agent. */
  attention?: { reason: "risk" | "milestone" | "blocker"; why: string };
  channels?: unknown[];
  /** The pull requests this run worked on; kept on the task as `prs` (addTaskPrs). */
  prs?: unknown[];
  followups?: { title: string; body?: string; agent?: string; priority?: string; repo?: string; requires?: string; host?: string }[];
};

export type RunLimits = {
  totalMinutes: number;
  workMinutes: number;
  checkpointMinutes: number;
  checkpointAt: string;
  hardAt: string;
};

export function runLimits(cfg: Cfg, started = Date.now()): RunLimits {
  const totalMinutes = Math.max(1, Number(cfg.clis?.timeout_minutes) || 60);
  const configured = Number(cfg.clis?.checkpoint_minutes);
  const requested = Number.isFinite(configured) ? Math.max(0, configured) : (totalMinutes >= 30 ? 10 : 0);
  const checkpointMinutes = Math.min(Math.max(0, totalMinutes - 5), requested);
  const workMinutes = totalMinutes - checkpointMinutes;
  return {
    totalMinutes, workMinutes, checkpointMinutes,
    checkpointAt: new Date(started + workMinutes * 60_000).toISOString(),
    hardAt: new Date(started + totalMinutes * 60_000).toISOString(),
  };
}

export function deadlinePrompt(limits: RunLimits): string {
  const reserve = limits.checkpointMinutes
    ? `The final ${limits.checkpointMinutes} minutes are reserved for emergency checkpoint recovery; the process is stopped at ${limits.hardAt}.`
    : `The process is stopped at ${limits.hardAt}.`;
  return `The task has a ${limits.totalMinutes}-minute hard limit. Finish normally or return a structured result before ${limits.checkpointAt}.
If work may outlive that checkpoint deadline, save durable progress first, then return \`waiting\` with a quick read-only \`wait_check\` whose exit code changes when the wait is over. ${reserve}`;
}

const RESULT_SPEC = () => `Finish the work, then end your final reply with EXACTLY one fenced \`\`\`json block:
{
  "status": "done" | "needs_decision" | "failed" | "delegated" | "waiting",   // delegated = you split the work into followups and want to be woken up to consolidate when they finish; waiting = see below
  "waiting_on": "waiting only: what you wait for and how to check it, e.g. CI run https://github.com/o/r/actions/runs/123 (gh run view 123)",
  "wait_kind": "waiting only: human when it waits on a person (the owner merging, publishing, answering) — then it wakes only on an event, never on a timer; ci for machines (CI, deploys); event for days-long external events (a stable release, someone else merging) — wakes when wait_check changes, else once a day or at wait_until",
  "wait_reason": "person" | "machine" | "ci" | "task" | "time",   // waiting only, required: what is missing. person = someone has to approve, answer, merge, review or release; machine = a host, device, simulator or bench slot that is off, locked or busy; ci = CI or a deploy; task = another Zeno task's result; time = nothing outside, your own time ran out or a set time has to pass. With time you go on in about 5 minutes whatever wait_kind says: leave wait_check out, unless something you started is still running (then the check watches that, not your notes or the PR) or a set time has to pass (then give wait_until). For the others wait_kind decides when you wake
  "wait_until": "optional, for wait_kind event or wait_reason time: ISO date the event is expected (e.g. the next release day) or the set time; the latest fallback wake-up",
  "wait_minutes": 15,   // waiting only: latest time to wake you to check again (5-120)
  "wait_check": "waiting only: a quick read-only shell command whose exit code changes when the wait is over, e.g. gh pr checks 123 -R o/r (exits 8 while pending); the daemon runs it every few minutes and wakes you as soon as it changes",
  "summary": "1-3 sentences: what you did / found (links to PRs, commits, files). For needs_decision this is all the owner reads before choosing: say what the PR / change does and what is at stake, the facts they need to choose (not why it needs them, they know)",
  "question": "needs_decision only: one short sentence (under 30 characters) naming what the PR or change does and what to decide, e.g. ${L("web-app #97 (faster scrolling): take the new API?", "web-app #97 滚动提速：收新接口吗？")}; the owner sees several cards in a row, so never a wording that would fit another card with only the number changed; name PRs/issues with their full URL in summary and options",
  "options": ["A: <name of the recommended one> — <exactly what you will do, and its consequence>", "B: <name> — ..."],   // the name is all a phone notification's button shows, and a press there answers: at most 7 Chinese characters or 14 letters, no two alike, and it says the act itself (each merge, release, deletion, closing, cancelling, push or payment the rest speaks of) or a clear no (${L('"Not yet", "Keep it"', "「先不合并」「保留」")}), or there are no buttons, e.g. ${L('"Merge, publish"', "「合并并发版」")}, never just ${L('"Yes"', "「同意」")}. After the dash everything the choice covers, in full
  "recommendation": "A",
  "about": ["slower", "visible"],   // needs_decision only, leave out what does not apply. "slower": the card asks to accept a case that is slower or uses more memory; the summary then gives the peak memory and what main against main varies. "visible": the owner would see the difference on screen; attach the same scene before and after. A card that lacks these comes back to you once
  "prs": ["https://github.com/o/r/pull/12"],   // every pull request this task opened, pushed to, reviewed, merged or closed, not ones only mentioned: the PR's page shows this task's conversation; [] when none
  "lessons": ["durable lesson for your own memory (optional): only if without it you would likely get it wrong next time, or it is needed often, or getting it wrong is costly; leave the field out otherwise"],
  "attachments": ["/abs/path/screenshot.png", "/abs/path/recording.mp4", "/abs/path/report.md"],   // optional: shown to the owner with the message; a long report goes as a .md file the owner opens in the chat, never as "see file"
  "attention": {"reason": "risk" | "milestone" | "blocker", "why": "one sentence"},   // optional, rare: see # Briefing below
  "channels": ["existing-slug", {"name": "New topic", "goal": "what it is for"}],   // see # Channels; [] when none fits
  "followups": [{"title": "...", "body": "...", "agent": "<agent id>", "priority": "normal", "difficulty": "hard if it needs deep engineering/design work", "requires": "a capability tag only when it cannot run elsewhere: os:macos (macOS), ios (iOS simulator), android (Android emulator), os:windows|windows-vm (Windows), bench (benchmarks). Use only these words, and one machine must have all of them; a need without a tag (a real phone) goes in the body; omit otherwise"}]
}
Write summary, question, options, and private internal notes (\`reviews/*.md\`, \`reports/*.md\`) in the owner's language (${L("English", "Simplified Chinese")} unless the owner writes otherwise), plain text, no emoji; keep identifiers, links and code as they are (public GitHub comments stay in the repo's language).
Only use needs_decision after doing all preparation that does not depend on the answer.
When what you did makes an open card pointless (yours or another agent's: you closed, merged or replaced the PR it asks about), withdraw it so the owner does not answer it for nothing: \`zeno withdraw D-0001 "<one-line reason in the owner's language>"\`. It approves nothing and wakes the task that asked.
A verification gap another machine can close (macOS real window, iOS/Android emulator, Windows): add that check as a followup with its \`requires\` tag and a definition of done, and name the open check in one short clause of the summary.
If this task is a followup of a task that is still open (source followup:<id>) and you find a code change is needed, do not open a parallel PR for the same change: check gh pr list --author @me for the parent's open PR, push to that branch or report the needed change in your summary; the parent may already be fixing it (T-13646: Zeno #567 and #568 were the same commit from parent and followup).
Never sit idle waiting on something slow (GitHub Actions/CI, a release, a review, a deploy): if the next step needs it, return "waiting" with waiting_on, wait_reason, wait_minutes and wait_check. If the PR's workflow runs are held for "Approve and run" (gh run list shows status waiting / action_required, gh pr checks shows nothing), CI will never start by itself: return wait_kind "human" with wait_reason "person" and say in waiting_on that the owner must approve the run, with the PR link. Once the PR this task exists for is merged, the task is done: never return waiting for extra verification and never add post-merge verification followups (screenshots, device checks, re-measurements of a merged PR); name any unverified part in the summary and return done.
The run ends as soon as your own turn ends with none of your own background tasks left: a sub-agent's background commands do not keep it alive and are killed then (T-14139 lost a whole review this way). Have sub-agents run builds and tests in the foreground and report only once they have the result, and never end a turn "waiting for" a sub-agent's background command without the json block.
Before returning "waiting", do every part of the task that does not depend on the condition (other platforms, docs, tests, screenshots, the next PR): implement and let CI verify rather than wait for a host. Waiting on another PR to merge is not a reason to stop: build on its branch or merge it locally, and note the dependency.
The machine then runs other work and wakes you later with your notes; check the condition first, then continue from where you left off.

# Briefing
The owner reads a short Briefing of conclusions in order. Tasks the owner started and decision cards enter it automatically; do not set "attention" for them. Set "attention" only when the owner must know this result even though nobody asked: "risk" (something is about to break, be lost or cost money), "milestone" (a goal the owner set is reached) or "blocker" (work is stuck on something only the owner can clear). Each agent gets ${FLAGS_PER_DAY} flags per 24 hours, routine tasks may only flag a blocker, and a flag over the allowance arrives as a normal message. The owner can mark a flag "not important", which takes one flag off your next day: flagging ordinary progress wastes the owner's attention and lowers the owner's trust in every flag you raise.`;

const fleetOf = (cfg: Cfg) => `a permanent member of ${cfg.owner?.name ?? "the owner"}'s AI agent fleet, running headless`;

/** policies/ and memory/ for a prompt. `rules` is the rules.md the run has: loaded by Claude itself, or with `inSystem`
 *  put here whole, because what Claude loads goes behind the run's folder and is paid in full by every task. */
export function rulesPart(rules = "", inSystem = false): string {
  const where = rules && inSystem ? "above, each under its path in brackets" : undefined;
  return `${where ? `${rules}\n\n` : ""}# Fleet-wide policy
${readPolicies(rules, where)}

# Owner profile & principles
${readMemory(rules, where)}`;
}

/** The part of a prompt that is the same for every task, member, machine and minute, so the model provider can keep it
 *  cached: nothing here may name the task, the member, the host, the folder or the time (prompt-cache.ts;
 *  backend/test/prompt-cache.spec.ts holds it to that). The notes that name files left out give the hub's path, which
 *  differs from machine to machine: it reads <hub> here. */
export function fixedPrompt(cfg: Cfg, rules = "", inSystem = false): string {
  return `You are ${fleetOf(cfg)}. The task says which member you are, on which machine, and what to do.
The fleet coordinates through the shared hub folder (tasks/, journal/, decisions/, agents/), written <hub> here; the task gives its path. Read it when you need context; you do not message other agents — you leave traces (commits in project repos, journal lines, follow-up tasks) that they pick up.
The hub folder is not a git repository: files you write there (reports/, memory) are synced to the cloud by the daemon after your run. Never git add/commit them, and never report a task as failed because the hub has no git metadata.

${rulesPart(rules, inSystem)}

# Fleet roster (for follow-up routing)
${rosterLine()}

# Progress
The owner's app shows your to-do list as the task's progress bar, and the item in progress as what you are doing now. If you have a tool for it (TodoWrite, update_plan), write the list before your first other step in every run, also when you go on with a task: 3 to 8 items that cover the work up to the result, or 2 for a tiny task. Mark an item as in progress when you start it and as completed as soon as it is done, and change the list when the plan changes. Mark the last one before your final reply: nothing comes after the result block. A checkpoint-only run keeps no list. Write the items in ${L("English", "Simplified Chinese")}, in a few plain words the owner understands, without commands, file names or internal ids.

# What leaves the hub
What the owner writes in Zeno (chat, task notes, review reasons, decision answers) is for the team only. Never quote, paste or translate it into GitHub text, commits or messages to others, and do not report that "the owner said" it: write what the reader needs, in your own words. A review tells the PR's author what has to change, where and why. Only wording the owner gave to be sent as it is goes out unchanged.

${mergePrompt(cfg)}${channelPrompt()}

# Result
${RESULT_SPEC()}`.replaceAll(ROOT, "<hub>");
}

/** Everything a run is told that is not in `fixedPrompt`, what changes least first.
 *  `skills`: names Codex would load from a `$name` in this text (see `unmentionSkills`); the task itself keeps its `$`.
 *  `again`: the run goes on in the conversation of its last one. */
export function taskPrompt(meta: Record<string, string>, body: string, cfg: Cfg, resourceNote = "", limits = runLimits(cfg),
  skills = new Set<string>(), again = false): string {
  const agent = meta.agent || "lead";
  const line = signature(agent, cfg, meta.model), plain = signature(agent, cfg, meta.model, false);
  const shared = `You are **${agentName(agent)}**, ${fleetOf(cfg)} on host \`${meta.claimed_by || "?"}\`. The hub folder is ${ROOT}.
${again ? `
You have worked on this task before, in this conversation. This message is the task as it stands now, with what was said and what happened since, and takes the place of the earlier one. What you did above still stands: go on from there, look again only at what others may have changed meanwhile (CI, reviews, commits, answers), and don't redo the rest.
` : ""}
# Your profile
${readTail(P("agents", agent, "profile.md"))}

# Your memory
${readTail(P("agents", agent, "memory.md"), 8000) || "(empty)"}

# External signature (MANDATORY)
Anything you post outside the hub — GitHub PR/issue/review comments, PR descriptions, Slack, Discord, email, OKR entries — must end with this exact line, after a blank line:
${line}${line === plain ? "" : `
Its picture shows on GitHub only. Everywhere else (Slack, Discord, email, OKR entries) the line is:
${plain}`}
Git commits you create must carry the trailer:  Agent: ${agent}
Outside the hub you are Zeno: never use your agent name (${agentName(agent)}) or any other agent's name in GitHub text, commits or messages.

# Owner decision precedents (follow them; never re-ask a decided question)
${precedents(25) || "(none yet)"}

# Recent fleet journal
${recentJournal() || "(empty)"}

# Resource budget
${resourceNote}

# Run deadline
${deadlinePrompt(limits)}

`;
  return `${unmentionSkills(shared, skills)}# Task ${meta.id}: ${meta.title}
Working directory: ${workspaceNote(meta, ROOT)}   Host capabilities: ${meta.host_caps ?? ""}
Priority: ${meta.priority}   Source: ${meta.source}

${body}

${approvalPrompt(meta.gate_override)}

# When you are done
End your final reply with EXACTLY one fenced \`\`\`json result block, as "# Result" in your instructions describes it: \`status\` and \`summary\` always, the other fields where they apply.${atFollowupLimit(meta, cfg) ? FOLLOWUP_LIMIT_NOTE : ""}`;
}

/** The whole prompt as one text, for Codex, Antigravity and for a Claude command that does not take the fixed part by itself. It comes
 *  first here too: Codex's provider caches what two prompts have in common at their start.
 *  `rules`: the rules.md this run loads by itself (loadedRules); what is in it is not repeated here. */
export function buildPrompt(meta: Record<string, string>, body: string, cfg: Cfg, resourceNote = "", limits = runLimits(cfg),
  skills = codexSkillNames(meta.workspace || ROOT), rules = ""): string {
  return `${unmentionSkills(fixedPrompt(cfg, rules), skills)}\n\n${taskPrompt(meta, body, cfg, resourceNote, limits, skills)}`;
}

/** What `runAgent` starts. `fresh`: the same run without the conversation it goes on in, should the CLI no longer have it. */
export type Launch = {
  prompt: string; args?: string[]; settings?: Record<string, unknown>; fresh?: Launch;
  /** The conversation to remember for the task's next run, and the numbers of this one once it ended. */
  session?: Omit<Session, "context" | "at" | "keepMs">; usage?: Usage;
  /** The run ended on the agent's own report: no step and no error came after it, so it is neither an example nor interim. */
  reported?: boolean;
};

/** The same start under another conversation id: Claude refuses one that it has used. */
function newConversation(l: Launch): Launch {
  const at = l.args?.indexOf("--session-id") ?? -1;
  if (!l.session || at < 0) return l;
  const id = crypto.randomUUID();
  return { ...l, args: l.args!.with(at + 1, id), session: { ...l.session, id } };
}

/** The flags that give Claude `fixed` as part of its system prompt and keep this task's folder out of it. Its own copy of
 *  rules.md is left out: `fixed` carries it, and sub-agents, which used to read it there too, get it by themselves. */
function fixedArgs(fixed: string, rules = ""): Pick<Launch, "args" | "settings"> {
  return {
    args: ["--append-system-prompt-file", textFile("fixed", fixed), "--exclude-dynamic-system-prompt-sections",
      ...(rules ? ["--append-subagent-system-prompt-file", textFile("rules", rules)] : [])],
    settings: rules ? { claudeMdExcludes: [RULES_FILE.replaceAll("\\", "/")] } : {},
  };
}

/** rules.md as this Claude run would load it. Rewritten first: a hub file that changed since the last sync would not be
 *  found in it, and be sent twice again. */
function ownRules(env: Record<string, string>): string {
  try { writeRules(); } catch (e) { console.error(`rules.md: ${e}`); }
  return loadedRules(env.CLAUDE_CONFIG_DIR ?? process.env.CLAUDE_CONFIG_DIR);
}

/** How a task's run starts, with as much of it as possible in the model provider's cache (see prompt-cache.ts).
 *  `env` is the account's; a custom command may not read rules.md nor know these flags, so it gets everything in the prompt.
 *  `closing`: the run only saves where the work stands, in a few steps, so it goes on in its conversation however long that is. */
export async function startTask(cli: string, meta: Record<string, string>, body: string, cfg: Cfg, resourceNote: string, limits: RunLimits,
  env: Record<string, string>, account: string, closing = false): Promise<Launch> {
  const own = cli === "claude" && !Array.isArray(cfg.clis?.claude?.command), rules = own ? ownRules(env) : "";
  if (cli === "agy" && !Array.isArray(cfg.clis?.agy?.command)) return { prompt: `${fixedPrompt(cfg)}\n\n${AGY_PROGRESS}\n\n${taskPrompt(meta, body, cfg, resourceNote, limits)}` };
  if (!own || !await takesFixedPart()) return { prompt: buildPrompt(meta, body, cfg, resourceNote, limits, undefined, rules) };
  const fixed = fixedPrompt(cfg, rules, true), flags = fixedArgs(fixed, rules);
  const same = { agent: meta.agent || "lead", account, model: cfg.clis?.claude?.model || DEFAULT_CLAUDE_MODEL, effort: cfg.clis?.claude?.effort ?? "",
    cwd: meta.workspace || ROOT, fixed: fingerprint(fixed) };
  const id = crypto.randomUUID(), last = warmSession(meta.id, same, closing ? Infinity : RESUME_CONTEXT);
  const fresh: Launch = { ...flags, prompt: taskPrompt(meta, body, cfg, resourceNote, limits), args: [...flags.args!, "--session-id", id], session: { ...same, id } };
  if (!last) return fresh;
  return { ...flags, prompt: taskPrompt(meta, body, cfg, resourceNote, limits, undefined, true), args: [...flags.args!, "--resume", last], session: { ...same, id: last }, fresh };
}

const FOLLOWUP_LIMIT_NOTE = `

# Follow-up limit
This task is at the fleet's follow-up depth limit: followups you return (verification checks included) are not created, and "delegated" has nothing to wait for. Finish the work in this run. Name anything left that needs its own task in the summary instead of returning it as a followup, and never tell anyone a follow-up task was created.`;

function rosterLine(): string {
  return readdirSync(P("agents"), { withFileTypes: true }).filter((d) => d.isDirectory())
    .map((d) => {
      const prof = readIf(P("agents", d.name, "profile.md"), 100000);
      const first = prof.split("\n").find((l) => l.startsWith("# ")) ?? d.name;
      return `- \`${d.name}\` ${agentName(d.name)}: ${first.replace(/^# /, "")}`;
    }).join("\n")
    + "\n- `medic` (system role, not routable): host self-repair — wakes when install, self-update or the daemon breaks, fixes it and opens a framework PR (backend/src/medic.ts)";
}

/** workspace-write only covers the cwd and /tmp; agents also need project checkouts, scratch, the hub, its feed
 *  (where `zeno notify` appends) and outbox (from where it goes up to the app), and cargo's caches.
 *  `workDirs` is the owner's `[resources].work_dirs`: wherever they keep their repos, not only the default `~/work`. */
export function codexWritableDirs(home = homedir(), workDirs: string[] = [], root = ROOT): string[] {
  const configured = workDirs.map((d) => d.replace(/^~/, home));
  // created here: a machine that never listened, or never said a word, has none of them, and a sandboxed run cannot create them itself
  for (const d of [slackDir(), discordDir(), join(root, "..", "feed"), join(root, "..", "outbox")]) try { mkdirSync(d, { recursive: true }); } catch {}
  const dirs = [join(home, "work"), join(home, ".zeno", "work"), join(home, ".agent-hub", "work"), root, join(root, "..", "feed"), join(root, "..", "outbox"), join(home, ".cargo"),
    slackDir(), discordDir(), // `zeno slack|discord reply` records what it sent there
    ...configured];
  const real = dirs.filter((d) => existsSync(d)).map((d) => realpathSync(d));
  return [...new Set(real)];
}

/** The owner's shared MCP servers (Settings → MCP) this machine can run: enabled, with every variable they name set
 *  (by the team's shared keys or this machine's environment). */
export function sharedMcp(cfg: Cfg, env: Record<string, string | undefined> = process.env) {
  return usableMcp(withOAuth(mcpServers((cfg as { mcp_servers?: unknown }).mcp_servers), env), env).use;
}

/** `mcpArgs`: the MCP flags of this run (see `mcpLaunch`), `settings`: more of Claude's settings; none when left out (status views, model lookups). */
export function cliCommand(cli: string, cfg: Cfg, gateOverride = false, mcpArgs: string[] = [], settings: Record<string, unknown> = {}): string[] {
  const c = cfg.clis?.[cli] ?? {};
  if (Array.isArray(c.command)) return c.command;
  if (cli === "claude") {
    const cmd = ["claude", "-p", "--output-format", "stream-json", "--verbose", "--permission-mode", c.permission_mode ?? "bypassPermissions"];
    cmd.push("--model", c.model || DEFAULT_CLAUDE_MODEL);
    if (c.effort) cmd.push("--effort", c.effort);
    // the agent signature is the only attribution; drop Claude Code's own "Generated with" / co-author lines
    cmd.push("--settings", JSON.stringify({ attribution: { commit: "", pr: "" }, includeCoAuthoredBy: false, ...settings }));
    const deny = claudeDisallowed(cfg, gateOverride);
    if (deny.length) cmd.push("--disallowedTools", ...deny);
    cmd.push(...mcpArgs);
    return cmd;
  }
  if (cli === "codex") {
    // non-interactive: workspace-write sandbox with network, never ask for approval
    const cmd = ["codex", "exec", "--json", "--skip-git-repo-check", "--sandbox", "workspace-write",
      "-c", 'approval_policy="never"', "-c", "sandbox_workspace_write.network_access=true"];
    for (const dir of codexWritableDirs(homedir(), [...(cfg.resources?.work_dirs ?? []), ...(cfg.resources?.workspace_dir ? [cfg.resources.workspace_dir] : [])])) cmd.push("--add-dir", dir);
    if (c.model) cmd.push("-m", c.model);
    if (c.effort) cmd.push("-c", `model_reasoning_effort="${c.effort}"`);
    cmd.push(...mcpArgs);
    return [...cmd, "-"];
  }
  if (cli === "agy") {
    // the prompt goes over stdin; the session-only --settings carry the hard gates and let it work outside the run's folder,
    // ~/.gemini stays as the owner left it
    return [...AGY_STREAM, ...agyModelArgs(c.model, c.effort), "--settings", agySettingsJson(agyDenied(cfg, gateOverride)), ...mcpArgs];
  }
  throw new Error(`unknown cli ${cli}`);
}

/** Codex loads every installed skill a `$name` token names, anywhere in its prompt and backticks or not
 *  (codex-rs/skills/src/mentions.rs). Hub text goes into every run, so one note quoting `$some-skill` would load that
 *  skill into every Codex task: drop the `$` before installed skill names there. Other `$` tokens (shell variables) stay. */
export function unmentionSkills(text: string, skills: Set<string>): string {
  // again until stable: dropping one `$` can join two tokens into a new name ("$a:$b" → "$a:b")
  for (let prev = ""; prev !== text;) [prev, text] = [text, text.replace(/\$+([A-Za-z0-9_:-]+)/g, (m, name) => (skills.has(name) ? name : m))];
  return text;
}

/** The skill names Codex can load for a run in `cwd`: user, system, admin and repo skills (`.agents/skills` and
 *  `.codex/skills` from the cwd up), and plugin skills, which are named `<plugin>:<skill>`.
 *  shortcut: reads the daemon's CODEX_HOME, not a rotated account's; pass that home here if their skills ever differ. */
export function codexSkillNames(cwd: string, codexHome = process.env.CODEX_HOME ?? join(homedir(), ".codex"), home = homedir()): Set<string> {
  const names = new Set<string>();
  const ls = (dir: string) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
  const walk = (dir: string, depth: number, prefix = "") => {
    for (const e of ls(dir)) {
      const p = join(dir, e.name);
      if (e.name === "SKILL.md") {
        let md = ""; try { md = readFileSync(p, "utf8"); } catch {} // one unreadable skill must not stop every prompt
        const front = md.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
        names.add(prefix + (front.match(/^name:[ \t]*["']?([A-Za-z0-9_:-]+)["']?[ \t]*$/m)?.[1] ?? basename(dir)));
      }
      else if (depth > 0 && (e.isDirectory() || e.isSymbolicLink())) walk(p, depth - 1, prefix);
    }
  };
  const roots = [join(codexHome, "skills"), join(home, ".agents", "skills"), "/etc/codex/skills"];
  for (let d = resolve(cwd); ; d = dirname(d)) {
    roots.push(join(d, ".agents", "skills"), join(d, ".codex", "skills"));
    if (d === dirname(d)) break;
  }
  for (const r of roots) walk(r, 3);
  const cache = join(codexHome, "plugins", "cache"); // <marketplace>/<plugin>/<version>/skills/…/SKILL.md
  for (const m of ls(cache)) for (const p of ls(join(cache, m.name))) walk(join(cache, m.name, p.name), 5, `${p.name}:`);
  return names;
}

/** The model a CLI is started with: an explicit `--model`/`-m`, else Codex's or Antigravity's own config default. */
export function startModel(cli: string, cmd: string[], codexHome?: string): string | undefined {
  codexHome ??= process.env.CODEX_HOME ?? join(homedir(), ".codex");
  const i = cmd.findIndex((c) => c === "--model" || c === "-m");
  if (i >= 0 && cmd[i + 1]) return cmd[i + 1];
  if (cli === "codex") return readIf(join(codexHome, "config.toml"), 100000).match(/^\s*model\s*=\s*"([^"]+)"/m)?.[1];
  if (cli === "agy") try { const m = JSON.parse(readIf(join(homedir(), ".gemini", "antigravity-cli", "settings.json"), 100000))?.model; if (typeof m === "string" && m) return m; } catch {}
  return undefined;
}

/** Where the task runs and where scratch goes. Every Zeno working copy lives under ~/.zeno/work so the owner can
 *  delete them all at once; the owner's own checkouts (and the folders around them) are never written to. */
export function workspaceNote(meta: Record<string, string | undefined>, root = ROOT, platform: string = process.platform): string {
  const ws = meta.workspace || root;
  const repoLine = !meta.repo || !meta.workspace ? ws
    : !statSync(join(ws, ".git"), { throwIfNoEntry: false })?.isFile() // a linked worktree has a .git file, a clone a folder
    ? `${ws} — a folder for this task; Zeno made no git worktree of ${meta.repo} in it. If you need the code and it is not there yet, clone it into this folder.`
    : `${ws} — your own git worktree of ${meta.repo}, made by Zeno for this task (detached at the remote's default branch: fetch and create your branch here). The owner has their own checkout of it: never switch its branch, write files in it, or create worktrees or folders inside it or next to it (no \`../<repo>-x\`).`;
  return `${repoLine}   Scratch space (more checkouts, worktrees, logs, build targets): ~/.zeno/work only — never the owner's source folders, never inside the hub folder ${root}, which syncs to the cloud. Name anything you add there after the task (e.g. ~/.zeno/work/<repo>-${meta.id}, ~/.zeno/work/${meta.id}-logs); if you need a second worktree, \`git worktree add ~/.zeno/work/<repo>-${meta.id}-2\`. Remove extra worktrees (\`git worktree remove\`) once their branch is pushed and you return done; Zeno removes the task's own workspace after the task closes.`
    + (usesTaskTmp(platform) ? ` Temporary files go in $TMPDIR (this task's own folder, removed after the task closes; \`mktemp\` uses it), never in /tmp: it is a small memory disk shared by every agent here, and once it is full their commands lose all output. Tell subagents the same.` : "");
}

/** Running agent processes by task id (so the owner can cancel one). */
export const agentProcs = new Map<string, { kill: (sig?: number | NodeJS.Signals) => void }>();
/** Runs of this machine stopped on purpose; what comes next stands in the task file's `stop` (TaskStop). */
export const stopped = new Set<string>();
export type TaskStop = "steer" | "pause" | "move" | "cancel" | "finish";
export function stopRun(id: string) { stopped.add(id); agentProcs.get(id)?.kill("SIGTERM"); }

/** The to-do list of a run, which the app shows as the task's progress bar (`planOf`), has to be asked for. Claude Code
 *  leaves it out for every model after Opus 4.7, Sonnet 4.6 and Haiku 4.5; its second variable picks TodoWrite, which sends
 *  the whole list in each call, over the Task tools, which change one item at a time. For Codex see `codexPlanArgs`. */
const TODO_ENV = { CLAUDE_CODE_ENABLE_TODO_TOOLS: "1", CLAUDE_CODE_ENABLE_TASKS: "0" };

/** The flags that give Codex its plan tool, which is off unless asked for. Codex refuses to start with a `-c` it does not
 *  know, so the installed one is asked first, each time (some 50 ms): it can be updated or replaced between two runs. */
async function codexPlanArgs(env: Record<string, string>): Promise<string[]> {
  const flags = ["-c", "tools.update_plan.enabled=true"];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const proc = Bun.spawn(unshim(["codex", "features", "list", ...flags]), { stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { ...process.env, ...env } });
    const code = await Promise.race([proc.exited, new Promise<null>((done) => { timer = setTimeout(() => { proc.kill(); done(null); }, 15_000); })]);
    return code === 0 ? flags : [];
  } catch { return []; } finally { clearTimeout(timer); }
}

/** A to-do list (a TodoWrite call's input, `codexTodos`) as the run's plan; null when it carries none. Long items are cut
 *  so the heartbeat stays small. */
export function planOf(input: any): PlanItem[] | null {
  const todos = Array.isArray(input?.todos) ? input.todos : null;
  if (!todos?.length) return null;
  return todos.slice(0, 20).flatMap((t: any) => {
    const text = String(t?.status === "in_progress" && t?.activeForm ? t.activeForm : t?.content ?? "").trim();
    if (!text) return [];
    const state = t.status === "completed" ? "done" : t.status === "in_progress" ? "active" : "todo";
    return [{ text: text.length > 120 ? text.slice(0, 119) + "…" : text, state } as PlanItem];
  });
}

/** One line saying what a tool call does ("gh pr checks 814 -R longbridge/nsh", "读 src/cli.ts"), for "最近在做". */
function toolStep(name: string, input: any): string {
  const i = input ?? {};
  const v = i.description || i.command || i.CommandLine || i.file_path || i.path || i.Path || i.TargetFile || i.pattern || i.Pattern || i.url || i.Url || i.query || i.Query || i.prompt || i.Prompt || "";
  return `${name}${v ? `: ${String(v).split("\n")[0].slice(0, 120)}` : ""}`;
}

/** One stream-json line as it goes into the run log: base64 images (a Read of a screenshot carries each one twice,
 * in `source.data` and `tool_use_result.file.base64`) become a short placeholder. Any other line is returned as is. */
export function stripImages(line: string): string {
  if (!line.includes('"base64"')) return line;
  let e: any;
  try { e = JSON.parse(line); } catch { return line; }
  let hit = false;
  const note = (b64: string, type: unknown) => { hit = true; return `[${type ?? "image"}, ${Math.floor(b64.length * 3 / 4)} bytes omitted]`; };
  const walk = (o: any) => {
    if (!o || typeof o !== "object") return;
    if (o.type === "base64" && typeof o.data === "string") o.data = note(o.data, o.media_type);
    if (typeof o.base64 === "string") o.base64 = note(o.base64, o.type);
    for (const v of Object.values(o)) walk(v);
  };
  walk(e);
  return hit ? JSON.stringify(e) : line;
}

const CLAUDE_PROMPT_BLOCKED = "Claude’s prompt hook blocked the request before it reached the model";

/** A run that died before reaching the provider — no tokens spent, no tool ran, so it is safe to spawn again. */
const UNREACHABLE = /Can't reach the API server|workspace routing discovery (?:failed|timed out)|connection_failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|getaddrinfo/i;

/** Marker for a quiet process that should use the bounded stall-retry path. */
export const STALLED = "\n[stalled]";
/** Marker for a process stopped at its work deadline so the caller can run checkpoint recovery. */
export const RUN_LIMIT = "\n[run-limit]";
/** Marks a run ended by SIGKILL, which never comes from us: the machine ran out of memory (backend/src/scope.ts). */
export const KILLED = "\n[killed]";

/** The MCP flags and environment of one run. Keys (shared ones from the team, or this machine's own variables) never
 *  go on the command line: Claude reads a private 0600 file that is removed when the run ends, Antigravity the same in a
 *  folder of its workspace, Codex gets them in its environment through its env indirections. */
export async function mcpLaunch(cli: string, cfg: Cfg, secrets?: Record<string, string>): Promise<{ args: string[]; env: Record<string, string>; file?: string }> {
  if (Array.isArray(cfg.clis?.[cli]?.command)) return { args: [], env: {} };
  const env = { ...process.env, ...(secrets ?? await sharedSecrets(cfg)) };
  const list = sharedMcp(cfg, env);
  if (!list.length) return { args: [], env: {} };
  if (cli === "codex") {
    const { clash, ...launch } = codexMcpLaunch(list, env, process.platform !== "win32");
    if (clash.length) console.warn(`[mcp] not started for Codex: ${clash.join(", ")}. Another server has a different key under the same variable name.`);
    return launch;
  }
  const dir = join(HOME_DIR, "run");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  sweepRun(dir);
  if (cli === "agy") { // it has no flag for them: it reads `.agents/mcp_config.json` of every workspace folder
    const ws = join(dir, `agy-mcp-${crypto.randomUUID()}`);
    mkdirSync(join(ws, ".agents"), { recursive: true, mode: 0o700 });
    writeFileSync(join(ws, ".agents", "mcp_config.json"), agyMcpConfig(list, env), { mode: 0o600 });
    return { args: ["--add-dir", ws], env: {}, file: ws };
  }
  const file = join(dir, `mcp-${crypto.randomUUID()}.json`);
  writeFileSync(file, claudeMcpConfig(list, env), { mode: 0o600 });
  return { args: ["--mcp-config", file], env: {}, file };
}

/** `retryEmpty` is internal: an empty completion gets exactly one rerun (see the end of the function). */
export async function runAgent(cli: string, start: string | Launch, cwd: string, cfg: Cfg, logFile: string, gateOverride = false,
  extraEnv: Record<string, string> = {}, retryEmpty = true): Promise<string> {
  const launch: Launch = typeof start === "string" ? { prompt: start } : start;
  const mcp = await mcpLaunch(cli, cfg).catch(() => ({ args: [] as string[], env: {} as Record<string, string>, file: undefined }));
  const gate = gateEnv(cfg, gateOverride, { ...process.env, ...extraEnv });
  const plan = cli === "codex" && !Array.isArray(cfg.clis?.codex?.command) ? [...codexGateArgs(gate), ...await codexPlanArgs({ ...mcp.env, ...extraEnv })] : [];
  const cmd = cliCommand(cli, cfg, gateOverride, [...mcp.args, ...plan, ...(launch.args ?? [])],
    { ...launch.settings, ...(cli === "claude" ? claudeAuthSettings(extraEnv) : {}) });
  const timeoutMs = (cfg.clis?.timeout_minutes ?? 60) * 60_000;
  const dir = cwd.replace(/^~/, homedir());
  // before the spawn: a throw after it would leave the agent running with no timeout, stall watch or drained pipes
  mkdirSync(P("logs", "runs"), { recursive: true });
  // a measurement holds this host (backend/src/bench.ts): a new agent would run unpaused through it, so start after it
  while (leaseHeld()) await Bun.sleep(2000);
  const agyJson = cli === "agy" && cmd.includes("stream-json");
  const input = promptStdin(agyJson ? agyUserMessage(launch.prompt) : launch.prompt);
  const proc = Bun.spawn(scoped(prioritized(unshim(cmd), cfg), `${basename(logFile, ".log")}-${Date.now()}`), {
    cwd: existsSync(dir) ? dir : ROOT, stdin: input.stdin, stdout: "pipe", stderr: "pipe",
    // Claude -p stops background subagents 10 min after the last turn; our own run limit bounds the run instead
    // ZENO_MODEL: the run's model, for signatures the agent's commands add (`zeno slack reply`)
    env: { ...process.env, CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "0", ZENO_MODEL: startModel(cli, cmd, extraEnv.CODEX_HOME) ?? "", ...(cli === "claude" ? TODO_ENV : {}), ...mcp.env, ...extraEnv, ...gate, HUB_DATA: ROOT },
  });
  input.done();
  if (mcp.file) void proc.exited.finally(() => { try { rmSync(mcp.file!, { force: true, recursive: true }); } catch {} });
  // basename, not split("/"): on Windows no run was ever found by its task, so Cancel stopped none and no activity showed
  const tid = basename(logFile).match(/^([A-Z]-[\w]*?\d{4})-\d{10,}/)?.[1];
  if (tid) { agentProcs.set(tid, proc); try { registerAgent(tid, proc.pid); } catch {} }
  void proc.exited.then(() => {
    if (tid && agentProcs.get(tid) === proc) agentProcs.delete(tid);
    if (tid) try { unregisterAgent(tid, proc.pid); } catch {}
  });

  // what the agent is doing: every chunk of output is a sign of life; Claude and Antigravity streams also name each step
  const codexJson = cli === "codex" && cmd.includes("--json");
  const json = cmd.includes("stream-json") || codexJson;
  const act = { at: Date.now(), step: undefined as string | undefined, steps: 0, model: startModel(cli, cmd, extraEnv.CODEX_HOME), plan: undefined as PlanItem[] | undefined };
  const inFlight = new Map<string, string>(); // tool_use id → tool name, until its result comes back
  let background = 0; // commands and sub-agents Claude left running in the background: each event carries the full list
  let spent = false; // stopped here because the account hit its limit while a background command kept Claude open
  let resultText: string | undefined, assistantText = "", turnErrors = "", seenTurnError = "";
  let promptBlocked = false;
  // what the agent said since its last step (ticks of the to-do list are none) or error: a result block in it is its report
  let said = "";
  let worked = false; // it took a step, or ended a turn: a block before that only shows what one looks like
  const stepped = () => { said = ""; worked = true; };
  /** A turn is over. Without a report in it an earlier turn's still stands: "that notification changes nothing". */
  const turnEnds = (text: string) => {
    resultText = resultText === undefined ? text : `${resultText}\n\n${text}`;
    if (resultIn(text) || !resultIn(said)) said = resultText;
    worked = true;
  };
  const usage = launch.usage = newUsage();
  const touch = () => {
    act.at = Date.now();
    if (tid) agentActivity.set(tid, { at: new Date(act.at).toISOString(), step: act.step, steps: act.steps, model: act.model, plan: act.plan });
  };
  touch();
  const readers: { cancel(): Promise<unknown> }[] = [];
  /** End the run. On Windows a kill reaches one process only, and what it started keeps running and holds the pipes, so
   *  the run would wait for it: end the whole tree, then stop reading (Git Bash's children are not all in that tree). */
  const stop = () => {
    if (process.platform !== "win32") { proc.kill(); return; }
    setTimeout(() => { proc.kill(); for (const r of readers) void r.cancel().catch(() => {}); }, 2000);
    try {
      if (proc.exitCode === null) Bun.spawn(["taskkill", "/PID", String(proc.pid), "/T", "/F"], { stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true });
    } catch { proc.kill(); }
  };
  const onLine = (line: string) => {
    let e: any;
    try { e = JSON.parse(line); } catch { return line; }
    addUsage(usage, e);
    if (cli === "claude") {
      const field = e.type === "result" && e.num_turns === 0 ? "result"
        : e.type === "system" && e.subtype === "informational" && e.level === "warning" ? "content" : undefined;
      if (field && typeof e[field] === "string" && e[field].startsWith("UserPromptSubmit operation blocked by hook:")) {
        // Claude can include the submitted prompt in both events. Keep it out of result parsing and the log.
        e[field] = CLAUDE_PROMPT_BLOCKED;
        line = JSON.stringify(e);
        if (field === "result") {
          promptBlocked = true;
          return line;
        }
      }
    }
    if (codexJson) {
      const text = codexMessage(e);
      if (text !== undefined) { assistantText += text + "\n\n"; said += text + "\n\n"; }
      act.plan = planOf(codexTodos(e)) ?? act.plan;
      // quota/auth walls arrive here, not as assistant text. Keep them out of assistantText so an
      // empty run can still be retried, but put them in the text classify reads.
      const failure = codexTurnError(e);
      if (failure || codexStep(e)) stepped();
      if (e.type === "turn.completed") worked = true;
      if (failure && failure !== seenTurnError) { seenTurnError = failure; turnErrors += `ERROR: ${failure}\n`; }
      return line;
    }
    if (agyJson) {
      act.model = agyInitModel(e) ?? act.model;
      const step = agyToolStep(e);
      if (step) {
        if (!inFlight.has(step.id) && !agyPlan(step)) stepped();
        if (step.state === "ACTIVE") {
          if (!inFlight.has(step.id)) act.steps++;
          inFlight.set(step.id, step.isSubagent ? "Agent" : step.name);
          act.step = toolStep(step.name, step.input);
        } else {
          if (!inFlight.has(step.id)) { act.step = toolStep(step.name, step.input); act.steps++; } // it began and ended between two events
          inFlight.delete(step.id);
        }
        act.plan = agyPlan(step) ?? act.plan;
        return line;
      }
      const delta = agyTextDelta(e) ?? "";
      assistantText += delta;
      said += delta;
      const text = agyResult(e);
      if (text) turnEnds(text);
      const failure = agyError(e); // kept apart from the text for the same reasons as Codex's
      if (failure) said = "";
      if (failure && failure !== seenTurnError) { seenTurnError = failure; turnErrors += `ERROR: ${failure}\n`; }
      return line;
    }
    if (e.type === "system" && e.subtype === "init" && e.model) act.model = String(e.model);
    if (e.type === "system" && e.subtype === "background_tasks_changed" && Array.isArray(e.tasks)) background = e.tasks.length;
    if (e.type === "assistant") {
      if (e.message?.model && !e.parent_tool_use_id) act.model = String(e.message.model);
      for (const c of e.message?.content ?? []) {
        if (c.type === "tool_use") {
          inFlight.set(c.id, c.name); act.step = toolStep(c.name, c.input); act.steps++;
          if (c.name === "TodoWrite" && !e.parent_tool_use_id) act.plan = planOf(c.input) ?? act.plan;
          else if (!e.parent_tool_use_id) stepped();
        }
        else if (c.type === "text" && !e.parent_tool_use_id) {
          assistantText += c.text;
          said += c.text + "\n\n";
        }
      }
    } else if (e.type === "user") {
      for (const c of e.message?.content ?? []) if (c.type === "tool_result") inFlight.delete(c.tool_use_id);
    } else if (e.type === "result") {
      // a background task finishing starts another turn with its own result, so every turn's text is kept
      turnEnds(typeof e.result === "string" ? e.result : "");
      if (e.is_error) said = "";
      // do not sit out the background command: the caller moves the task to the next account
      if (background > 0 && accountSpent(e)) { spent = true; stop(); }
    }
    return line;
  };
  // the log exists from the start and grows with stdout, so a long or killed run still leaves its transcript;
  // a failed write only loses that early copy, the full log is written again at exit
  const logPart = (s: string, append = true) => {
    try { (append ? appendFileSync : writeFileSync)(logFile, s); } catch {}
  };
  logPart(`$ ${cmd.join(" ")}\n\n`, false);
  const read = async (stream: ReadableStream<Uint8Array>, lines: boolean, log = false) => {
    const dec = new TextDecoder();
    const reader = stream.getReader();
    readers.push(reader);
    let all = "", buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const t = dec.decode(value, { stream: true });
      if (lines) {
        buf += t;
        const parts = buf.split("\n");
        buf = parts.pop()!;
        if (parts.length) {
          const records = parts.map((line) => stripImages(onLine(line))).join("\n") + "\n";
          all += records;
          if (log) logPart(records);
        }
      } else {
        all += t;
        if (log) logPart(t);
      }
      touch();
    }
    if (lines && buf) all += stripImages(onLine(buf));
    return all;
  };

  let stalled = 0, timedOut = false; // stalled: the quiet minutes it was stopped after
  // A work deadline is a checkpoint signal, not a quiet-process stall: the caller gets the reserved recovery window.
  // time spent paused by a measurement, or asleep with the host, is not the agent's: the deadline moves out by it
  const startedAt = Date.now();
  let pausedMs = 0, timer: ReturnType<typeof setTimeout>;
  const expire = () => {
    discountSleep(); // on wake this timer can fire before the watch below notices the sleep
    const left = startedAt + timeoutMs + pausedMs - Date.now(), held = leaseHeld()?.paused.includes(proc.pid);
    if (held || left > 1000) { timer = setTimeout(expire, held ? Math.max(left, 30_000) : left); return; }
    timedOut = true; stop();
  };
  timer = setTimeout(expire, timeoutMs);
  // a run that has gone quiet: no output at all, and nothing slow in flight (a sub-agent may work quietly for long)
  const sleepState = { lastActivity: act.at, lastTick: Date.now() };
  const discountSleep = () => {
    const slept = suspendedMs(sleepState.lastTick, Date.now(), 30_000);
    if (!slept) return;
    pausedMs += slept + 30_000; // the tick it went to sleep in counts as slept: a deadline must not fall right on the wake
    // output since the last tick counts too, or a run that printed just before the sleep looks quiet for longer than it was
    sleepState.lastActivity = Math.min(Date.now(), Math.max(sleepState.lastActivity, act.at) + slept);
    sleepState.lastTick = Date.now();
  };
  const watch = setInterval(() => {
    discountSleep();
    const slow = [...inFlight.values()].some((n) => /^(Task|Agent)$/.test(n));
    if (act.at > sleepState.lastActivity) sleepState.lastActivity = act.at;
    const lease = leaseHeld();
    if (lease) sleepState.lastActivity = Date.now(); // a measurement holds the host (backend/src/bench.ts): quiet is expected
    if (lease?.paused.includes(proc.pid)) pausedMs += 30_000; // only time this agent was actually stopped moves its deadline
    const limit = quietLimitMinutes(cfg.clis, background);
    const quiet = stallCheck(sleepState, Date.now(), 30_000, limit * 60_000);
    act.at = sleepState.lastActivity;
    if (!slow && quiet) { stalled = limit; stop(); }
  }, 30_000);
  const [raw, err] = await Promise.all([read(proc.stdout, json, true), read(proc.stderr, false)]);
  const code = await proc.exited;
  clearTimeout(timer);
  clearInterval(watch);
  if (tid) agentActivity.delete(tid);
  const tokens = usageLine(usage);
  writeFileSync(logFile, `$ ${cmd.join(" ")}\n(exit ${code})${tokens ? `\n${tokens}` : ""}\n\n${raw}\n\n[stderr]\n${err}`);
  // the task may go on in this conversation: not after a stall or an error, which it would only walk into again
  const ended = !code || timedOut || !!(tid && stopped.has(tid));
  if (launch.session && tid) {
    if (ended && !stalled && !promptBlocked && usage.at) saveSession(tid, { ...launch.session, context: usage.context, at: usage.at, keepMs: usage.keepMs });
    else dropSession(tid);
  }
  // a custom command names no steps: its report is what its output ends on
  if (!json && /\}\s*(```\s*)?$/.test(raw)) said = raw;
  const report = !!resultIn(said);
  // one that broke off by itself may say why on stderr only, and one that was stopped before it did anything has only shown an example
  launch.reported = report && (!code || ((timedOut || stalled > 0) && (worked || !json)));
  // Claude's result is its last message alone, which leaves out a report that only a tick of the list followed: finished
  // work would count as failed and run again. Of a run refused in the middle of its work an example is no result either.
  const response = report ? said : resultText ?? (turnErrors && code ? said : assistantText);
  const blockedResult: Result = { status: "failed", summary: CLAUDE_PROMPT_BLOCKED };
  const text = promptBlocked && !response.trim()
    ? `\`\`\`json\n${JSON.stringify(blockedResult)}\n\`\`\``
    : response;
  const out = json ? text + turnErrors : raw;
  if (timedOut) return `${out}${RUN_LIMIT} hit the ${Math.round(timeoutMs / 60_000)}-minute work limit${act.step ? `; last step: ${act.step}` : ""}`;
  if (stalled) return `${out}${STALLED} no output for ${Math.round(stalled)} minutes${act.step ? `; last step: ${act.step}` : ""}`;
  // A provider occasionally answers with an empty completion (no text, no tool call, exit 0) and Claude Code's own
  // "no visible output" retry gets nothing either. That is a flake of the tool chain, not the task failing: rerun the
  // same prompt once, and never hand the empty run back to the caller as the task's result.
  // Do not retry when the run already used a tool or printed visible assistant text: an empty final result can still
  // sit on top of side effects (a posted comment, a commit), and replaying the prompt would repeat them. `out` is only
  // the final/assistant text, so also require act.steps === 0 and no accumulated assistantText.
  // The same holds for a run that never reached the provider: a DNS or connection failure kills every task running at
  // that moment, and the CLI exits non-zero having burnt no tokens and touched nothing, so replaying is free of side
  // effects. The second spawn re-resolves DNS and walks the CLI's own connect retries again.
  const nothingRan = !act.steps && !assistantText.trim();
  if (launch.fresh && nothingRan && code && !usage.at && !(tid && stopped.has(tid))) { // the CLI no longer has the conversation
    const first = readFileSync(logFile, "utf8");
    const again = await runAgent(cli, launch.fresh, cwd, cfg, logFile, gateOverride, extraEnv, retryEmpty);
    launch.usage = launch.fresh.usage;
    launch.reported = launch.fresh.reported;
    writeFileSync(logFile, `${first}\n\n[started afresh: the earlier conversation could not be opened]\n${readFileSync(logFile, "utf8")}`);
    return again;
  }
  const instead = agyJson && nothingRan && code ? agyEffortInstead(out) : undefined;
  if (instead !== undefined && cfg.clis?.agy?.effort) { // the model has not the thinking level chosen: with the nearest it has
    const first = readFileSync(logFile, "utf8"), clis = { ...cfg.clis, agy: { ...cfg.clis.agy, effort: instead } };
    const again = await runAgent(cli, launch, cwd, { ...cfg, clis }, logFile, gateOverride, extraEnv, retryEmpty);
    writeFileSync(logFile, `${first}\n\n[started again with thinking level ${instead || "unset"}]\n${readFileSync(logFile, "utf8")}`);
    return again;
  }
  const unreachable = nothingRan && !!code && UNREACHABLE.test(`${out}\n${err}`);
  if (retryEmpty && nothingRan && !(tid && stopped.has(tid)) && (unreachable || (!out.trim() && !code))) {
    const first = readFileSync(logFile, "utf8");
    const retry = launch.fresh ? launch : newConversation(launch);
    const again = await runAgent(cli, retry, cwd, cfg, logFile, gateOverride, extraEnv, false);
    launch.reported = retry.reported;
    const why = unreachable ? "an unreachable API" : "an empty response";
    writeFileSync(logFile, `${first}\n\n[retried after ${why}]\n${readFileSync(logFile, "utf8")}`); // keep both attempts
    return again;
  }
  if (spent) return out; // our own stop: the limit message is the whole story
  return out + (code === 137 ? KILLED : "") + (code ? `\n[exit ${code}] ${err.slice(-2000)}` : "");
}

/** The last result in a text; undefined when it has none. */
function resultIn(out: string): Result | undefined {
  if (!HAS_RESULT.test(out)) return undefined;
  const blocks = [...out.matchAll(/```json\s*(\{[\s\S]*?\})\s*```/g)].map((m) => m[1]!).reverse();
  for (const b of blocks) {
    const r = parsed(b) ?? parsed(repairJson(b));
    if (r) return r;
  }
  return bareResult(out);
}
const HAS_RESULT = /"status"\s*:\s*"(?:done|needs_decision|failed|delegated|waiting)"/;

/** codex (and others) sometimes end the reply with a bare JSON object instead of a fenced block. It begins a line of its own, or
 *  stands on one between marks alone (a list, a quote, "Result:"), or the whole reply ends on it. Inside of a sentence that goes on
 *  it is another tool's, which the agent quotes. */
function bareResult(out: string): Result | undefined {
  let best: Result | undefined, rank = -1, past = 0;
  const take = (r: Result, value: number) => { if (value >= rank) { best = r; rank = value; } }; // of two alike the later one
  for (const m of [...out.matchAll(/^([ \t]*(?:(?:[-+>`*_"'(]|\d+[.)]|(?:result|结果)[ \t]*[:：])[ \t]*)*)\{(?=\s*")/gim)].slice(-200)) { // the last ones, as each may be read to the end
    const at = m.index! + m[1]!.length, own = m[1]!.trim() ? 0 : 1;
    if (at < past) continue;
    const alone = (to: number) => own || new RegExp(`^${CLOSING}*(?:\\n|$)`).test(out.slice(to, to + 200));
    const end = objectEnd(out, at);
    let value: any;
    try { value = JSON.parse(out.slice(at, end)); } catch {}
    if (end > 0 && value) {
      past = end;
      const r = alone(end) && parsed(out.slice(at, end));
      if (r) take(r, own + (typeof value.summary === "string" && value.summary.trim() ? 2 : 0)); // the JSON of some service has no summary
      continue;
    }
    const to = out.lastIndexOf("}") + 1, r = alone(to) && parsed(repairJson(out.slice(at, to)));
    if (r) { take(r, own + 2); break; }
    if (end < 0 && /^\{\s*"status"/.test(out.slice(at, at + 200))) break; // cut off: a result that it quotes is not its own
  }
  if (best) return best;
  const tail = new RegExp(`\\}${CLOSING}*$`).test(out.slice(-200)) ? out.slice(out.search(/\{\s*"/), out.lastIndexOf("}") + 1) : "";
  return parsed(tail) ?? parsed(repairJson(tail)) ?? undefined;
}
/** What may follow an object that ends a line or the reply. */
const CLOSING = "[\\s`*_.\"')。”’）]";

/** The end of the JSON object that begins at `at`; -1 when it does not close. */
function objectEnd(text: string, at: number): number {
  let depth = 0, inString = false;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (inString) { if (c === "\\") i++; else if (c === '"') inString = false; }
    else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && !--depth) return i + 1;
  }
  return -1;
}

export const parseResult = (out: string): Result =>
  resultIn(out) ?? { status: "failed", summary: `agent returned no result block. tail: ${out.slice(-300)}` };

const RESULT_STATUSES = new Set<string>(["done", "needs_decision", "failed", "delegated", "waiting"]);

function parsed(text: string): Result | null {
  try {
    const r = JSON.parse(text);
    // Reject non-result JSON payloads (e.g. stderr `AGY_ERROR: {"status":"RESOURCE_EXHAUSTED",...}`) so
    // callers see status="failed" and run classify() for quota cooldown and account failover.
    if (typeof r?.status !== "string" || !RESULT_STATUSES.has(r.status)) return null;
    // a model may omit the summary (e.g. a menu run that only dispatches followups); never show "undefined" to the owner
    if (typeof r.summary !== "string" || !r.summary.trim()) {
      const titles = Array.isArray(r.followups) ? r.followups.map((f: { title?: string }) => f?.title).filter(Boolean) : [];
      r.summary = titles.length ? `Dispatched ${titles.length}: ${titles.join("; ")}` : `(${r.status}, no summary)`;
    }
    return r;
  } catch { return null; }
}

/** Models occasionally put a literal line break, a bare `"` or a lone backslash inside a JSON string, or a stray word between members. Keep the text, make the block parseable.
 * A `"` inside a string is a stray quote unless the next non-space character can follow a value (`:`, `,`, `}`, `]`, end). */
function repairJson(json: string): string {
  let out = "", inString = false, escaped = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (escaped) { out += c; escaped = false; continue; }
    if (c === "\\") {
      // a lone backslash, e.g. a Windows path like `D:\`, is not a JSON escape: keep it as a literal backslash
      if (inString && !/["\\/bfnrtu]/.test(json[i + 1] ?? "")) { out += "\\\\"; continue; }
      out += c; escaped = true; continue;
    }
    if (c === '"') {
      if (!inString) { inString = true; out += c; continue; }
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) j++;
      const next = json[j] ?? "";
      if (next === "" || next === "," || next === ":" || next === "}" || next === "]") { inString = false; out += c; }
      else out += '\\"';
      continue;
    }
    if (!inString && /[A-Za-z_]/.test(c)) {
      // a stray bare word between members (codex wrote `"…",\n tml "channels"` in T-2208) is noise: drop it,
      // keeping the JSON literals and a number's exponent
      const word = /^[A-Za-z_]+/.exec(json.slice(i))![0];
      if (/^(true|false|null)$/.test(word) || /[\d.]$/.test(out)) out += word;
      i += word.length - 1;
      continue;
    }
    if (inString && c === "\n") out += "\\n";
    else if (inString && c === "\r") out += "\\r";
    else if (inString && c === "\t") out += "\\t";
    else out += c;
  }
  return out;
}

/** What a one-shot call answered: its last ```json block, else from the first brace that a name follows (`{ id }` in its words is
 *  none) to the last one. Throws when that is no JSON. */
const answerIn = (out: string): any => JSON.parse(([...out.matchAll(/```json\s*(\{[\s\S]*?\})\s*```/g)].pop() ?? out.match(/(\{\s*"[\s\S]*\})/))![1]!);

/** The models that route each owner message: a choice made within seconds, not a judgement. They are tried in the order
 * for every member; `[router] cli/model` in config.toml puts one first, unless that order leaves it out. */
const ROUTERS: Record<string, string> = { claude: "claude-haiku-5-5", codex: "gpt-6-luna" };
/** Whether the owner's order for every member, where there is one, has this CLI on it. */
const onTeam = (cfg: Cfg, cli: string) => !cliOrder(cfg.clis?.preference).length || teamClis(cfg).includes(cli);

/** A question to Antigravity with no tools but its answer: the command, and what goes to its stdin. */
const agyAsk = (prompt: string, model: string): { cmd: string[]; input: string } => ({ cmd: [...AGY_STREAM, ...agyModelArgs(model), "--settings", AGY_ANSWER_ONLY], input: agyUserMessage(prompt) });

/** One quick structured call for routing (the fastest model available); null when none answered.
 * Uses `onAccounts` so shared keys (Settings → Claude) and account failover apply here just as in chat and judge.
 * `onFail` sees each failed attempt's output: the planner runs every tick, often while no task can start, so a network
 *  the model API refuses has to be reported from here too or a whole outage passes without a word (2026-12-27: 30 hours). */
export async function quickAsk(prompt: string, cfg: Cfg, logFile: string, onFail?: (output: string) => void): Promise<any> {
  const own = AGENT_CLIS.includes(cfg.router?.cli) && onTeam(cfg, cfg.router.cli) ? [{ cli: String(cfg.router.cli), model: String(cfg.router.model ?? "") }] : [];
  let log = "";
  let result: any = null;
  for (const r of [...own, ...teamClis(cfg).filter((cli) => cli !== own[0]?.cli).map((cli) => ({ cli, model: "" }))]) {
    if (!Bun.which(r.cli)) continue;
    const model = r.model || (ROUTERS[r.cli] ?? "");
    result = await onAccounts(cfg, r.cli, async (a) => {
      const env = accountEnv(a);
      const agy = r.cli === "agy" ? agyAsk(prompt, model) : undefined;
      const cmd = agy ? agy.cmd : r.cli === "claude"
        ? ["claude", "-p", "--output-format", "text", "--tools", "", "--strict-mcp-config", ...(model ? ["--model", model] : []), ...claudeAuthArgs(env)]
        : ["codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only", ...(model ? ["-m", model] : []), "-c", 'model_reasoning_effort="low"', "-"];
      const input = promptStdin(agy?.input ?? prompt);
      const proc = Bun.spawn(unshim(cmd), { cwd: ROOT, stdin: input.stdin, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
      input.done();
      const timer = setTimeout(() => proc.kill("SIGKILL"), (cfg.router?.timeout_seconds ?? 45) * 1000);
      const [raw, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
      const out = agy ? agyMessages(raw) : raw;
      await proc.exited;
      clearTimeout(timer);
      log += `${r.cli}/${a.name} ${model}\n${out}${err ? `\n[stderr] ${err.slice(-1000)}` : ""}\n`;
      try { return { result: answerIn(out), output: out }; } catch { onFail?.(`${out}\n${err}`); return { result: null, output: `${out}\n${err}` }; }
    }, { tryParked: false }); // The inbox retries every tick. Leave parked accounts alone until they recover.
    if (result) break;
  }
  if (!log) return null;
  mkdirSync(P("logs", "runs"), { recursive: true });
  writeFileSync(logFile, log);
  return result;
}

/** One-shot structured call (used by the judge). It runs on the CLI's usable accounts in order, like a task: the bare
 * default login stayed on a cooldown that tasks failed over from (claude/default → claude/api), so every judge call
 * returned nothing and each card reached the owner as a judge "error" (D-J0079 onward, 2026-11-27). When every account
 * of the configured CLI fails or hits quota, it falls back to another installed CLI rather than dropping the ruling.
 * The owner's order for every member, where there is one, decides instead who is asked and in which order.
 * `fixed` is the part that every call repeats, given the rules.md to put in it (see `rulesPart`); it is kept in the
 * provider's cache where the CLI can do that (prompt-cache.ts), and stands in front of `prompt` otherwise. */
export async function ask(prompt: string, cfg: Cfg, logFile: string, fixed?: (rules: string) => string): Promise<any> {
  const set = AGENT_CLIS.includes(cfg.judge?.cli) ? String(cfg.judge.cli) : "claude";
  const clis = [...new Set([...(cliOrder(cfg.clis?.preference).length ? [] : [set]), ...teamClis(cfg)])].filter((c) => Bun.which(c)); // none: no ruling, and the card goes to the owner
  let log = "";
  let result: any = null;
  for (const cli of clis) {
    result = await onAccounts(cfg, cli, async (a) => {
      const env = accountEnv(a);
      const model = cli === set && cfg.judge?.model ? cfg.judge.model : DEFAULT_CLAUDE_MODEL;
      const rules = fixed && cli === "claude" && await takesFixedPart() ? ownRules(env) : undefined;
      const flags = rules === undefined ? undefined : fixedArgs(fixed!(rules), rules);
      const settings = { ...flags?.settings, ...claudeAuthSettings(env) };
      const text = flags || !fixed ? prompt : `${unmentionSkills(fixed(""), codexSkillNames(P()))}\n\n${prompt}`;
      const agy = cli === "agy" ? agyAsk(text, cli === set ? String(cfg.judge?.model ?? "") : "") : undefined;
      const cmd = agy ? agy.cmd : cli === "claude"
        ? ["claude", "-p", "--output-format", "text", "--model", model, "--tools", "", ...(flags?.args ?? []), ...(Object.keys(settings).length ? ["--settings", JSON.stringify(settings)] : [])]
        : ["codex", "exec", "--skip-git-repo-check", ...(cli === set && cfg.judge?.model && !claudeModel(String(cfg.judge.model)) ? ["-m", String(cfg.judge.model)] : []), "-"]; // a Claude model stayed there from before
      const input = promptStdin(agy?.input ?? text);
      const proc = Bun.spawn(unshim(cmd), { cwd: ROOT, stdin: input.stdin, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
      input.done();
      const timer = setTimeout(() => proc.kill("SIGKILL"), (cfg.judge?.timeout_minutes ?? 10) * 60_000);
      const [raw, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
      const out = agy ? agyMessages(raw) : raw;
      await proc.exited;
      clearTimeout(timer);
      log += `${cli}/${a.name}\n${out}${err ? `\n[stderr] ${err.slice(-1000)}` : ""}\n`;
      try { return { result: answerIn(out), output: out }; } catch { return { result: null, output: `${out}\n${err}` }; }
    });
    if (result) break;
  }
  mkdirSync(P("logs", "runs"), { recursive: true });
  writeFileSync(logFile, log);
  return result;
}
