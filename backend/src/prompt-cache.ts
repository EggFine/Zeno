// What a run sends again and again is cheap only while the model provider has it cached, and a cache is matched from the
// first character on: one early difference and everything after it is paid in full. Measured on 2027-01-01, two tasks of
// the same member shared nothing but the CLI's own tool list, because
//   - the whole prompt was one message with the host, the journal and the clock in the middle of it, and
//   - Claude Code writes the run's folder into its system prompt, and every task has a folder of its own.
// So a run now has three parts (docs/architecture.md, "What a run sends"):
//   1. the fixed part, the same for every task and member: appended to Claude's system prompt, where it is cached,
//   2. the task message, with everything that changes,
//   3. the conversation: a task that goes on while its last one is still cached goes on in it (`--resume`).
// Codex and older Claude Code versions get 1 and 2 as one prompt, fixed part first.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_DIR, onPath, unshim } from "./core";

const RUN_DIR = () => { const dir = join(HOME_DIR, "run"); mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir; };
export const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** The first Claude Code that has every flag used here and resumes an interrupted conversation word for word:
 *  --exclude-dynamic-system-prompt-sections (2.1.98), --append-subagent-system-prompt-file (2.1.261), a killed tool call
 *  kept as it was (2.1.265), earlier turns no longer re-sent in a changed form (2.1.281). */
const SINCE = [2, 1, 281];
export function newEnough(version: string, since = SINCE): boolean {
  const v = version.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  if (!v) return false;
  const i = since.findIndex((n, k) => v[k] !== n);
  return i < 0 || v[i]! > since[i]!;
}

const answers = new Map<string, Promise<boolean>>(); // by file and its date: an update is a new answer
/** Whether the installed CLI says yes to a quick question; no while it gives no answer. */
async function asked(cli: string, args: string[], yes: (out: string, code: number) => boolean): Promise<boolean> {
  const bin = onPath(cli);
  if (!bin) return false;
  let key = bin;
  try { key = realpathSync(bin); key += `:${statSync(key).mtimeMs}`; } catch {}
  let known = answers.get(key);
  if (!known) {
    known = (async () => {
      // with the environment as it is now, like the run itself: without one, Bun looks on the PATH this process started with
      const proc = Bun.spawn(unshim([cli, ...args]), { stdin: "ignore", stdout: "pipe", stderr: "ignore", env: { ...process.env } });
      let late = false;
      const timer = setTimeout(() => { late = true; proc.kill(); }, 15_000);
      try {
        const out = await new Response(proc.stdout).text(), code = await proc.exited;
        if (late) throw new Error(`${cli} did not answer`); // a busy machine: ask again next time
        return yes(out, code);
      } finally { clearTimeout(timer); }
    })();
    answers.set(key, known);
  }
  return known.catch(() => { answers.delete(key); return false; });
}
/** Whether the installed `claude` takes the fixed part as part of its system prompt. */
export const takesFixedPart = () => asked("claude", ["--version"], (out) => newEnough(out));

const PLAN = ["-c", "tools.update_plan.enabled=true"];
/** The flags that give Codex its plan tool, which is off unless asked for; none where the installed one does not know the
 *  setting, because it refuses to start with a `-c` it does not know. */
export const codexPlanArgs = async () => await asked("codex", ["features", "list", ...PLAN], (_, code) => code === 0) ? PLAN : [];

/** Removes what runs left in run/ (a daemon that died, an older fixed part) once it is older than any run can last. */
export function sweepRun(dir = RUN_DIR(), now = Date.now()): void {
  for (const f of readdirSync(dir)) try { const p = join(dir, f); if (now - statSync(p).mtimeMs > 86_400_000) rmSync(p, { force: true }); } catch {}
}

/** The text as a private file the CLI reads at its start. Named after its content, so the file of a run that is starting is
 *  never rewritten; its date is renewed, or it would be swept while in use. */
export function textFile(name: string, text: string): string {
  const path = join(RUN_DIR(), `${name}-${fingerprint(text)}.md`);
  if (existsSync(path)) { const now = new Date(); try { utimesSync(path, now, now); return path; } catch {} }
  sweepRun();
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, path);
  return path;
}

// ---------------------------------------------------------------- what came from the cache

/** Input tokens of a run's own conversation (sub-agents apart). */
export type Usage = {
  total: number; cached: number;
  /** Of the first request: what the run shared with runs before it. */
  first?: { total: number; cached: number };
  /** The size of the conversation at the last request, when that was, and how long the provider keeps it. */
  context: number; at: number; keepMs: number;
  seen: Set<string>;
};
export const newUsage = (): Usage => ({ total: 0, cached: 0, context: 0, at: 0, keepMs: 5 * 60_000, seen: new Set() });

/** Adds what one line of Claude's or Codex's event stream says about tokens. */
export function addUsage(u: Usage, e: any, now = Date.now()): void {
  const count = (total: number, cached: number) => {
    u.total += total; u.cached += cached;
    u.first ??= { total, cached };
  };
  if (e?.type === "turn.completed" && e.usage) return count(Number(e.usage.input_tokens) || 0, Number(e.usage.cached_input_tokens) || 0); // Codex
  const use = e?.type === "assistant" && !e.parent_tool_use_id ? e.message?.usage : undefined;
  if (!use) return;
  const cached = Number(use.cache_read_input_tokens) || 0;
  const total = (Number(use.input_tokens) || 0) + cached + (Number(use.cache_creation_input_tokens) || 0);
  if (!total) return; // a line the CLI wrote itself (an error, a limit): no request stands behind it
  u.at = now;
  const id = String(e.message.id ?? ""); // one answer arrives as several lines, each with the same numbers
  if (id && u.seen.has(id)) return;
  u.seen.add(id);
  if (Number(use.cache_creation?.ephemeral_1h_input_tokens) > 0) u.keepMs = 60 * 60_000;
  u.context = total;
  count(total, cached);
}

const percent = (part: number, all: number) => (all ? Math.round((100 * part) / all) : 0);
/** One line for the run's log, "" when the CLI named no tokens. */
export const usageLine = (u: Usage) => (u.total
  ? `(input: ${u.total} tokens, ${percent(u.cached, u.total)}% from the cache; first request: ${percent(u.first!.cached, u.first!.total)}% of ${u.first!.total})` : "");

// ---------------------------------------------------------------- conversations still worth going on with

/** The last conversation of a task on this machine. Everything but the last three has to be the same for it to go on:
 *  another account, model or fixed part would read none of it from the cache, another folder would not find it. */
export type Session = { id: string; agent: string; account: string; model: string; effort: string; cwd: string; fixed: string; context: number; at: number; keepMs: number };
type Same = Omit<Session, "id" | "context" | "at" | "keepMs">;

/** A longer conversation starts afresh: every request reads all of it again, which costs more than the few steps it
 *  takes to look up where the work stands. */
export const RESUME_CONTEXT = 150_000;
const sessionFile = (task: string) => join(RUN_DIR(), `session-${task.replace(/[^\w-]/g, "_")}.json`);

export function saveSession(task: string, s: Session): void {
  const file = sessionFile(task), tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  renameSync(tmp, file);
}
export const dropSession = (task: string) => { try { rmSync(sessionFile(task), { force: true }); } catch {} };

/** The conversation `task` can go on in, null for a fresh start. A fifth of the time is left off: the clock of a cache
 *  starts with a request, and the answer that we see comes later. */
export function warmSession(task: string, now: Same, longest = RESUME_CONTEXT, at = Date.now()): string | null {
  let s: Session;
  try { s = JSON.parse(readFileSync(sessionFile(task), "utf8")); } catch { return null; }
  const same = (["agent", "account", "model", "effort", "cwd", "fixed"] as const).every((k) => s[k] === now[k]);
  return same && s.id && s.context > 0 && s.context <= longest && at - s.at < s.keepMs * 0.8 ? s.id : null;
}
