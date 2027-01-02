// Hub server: runs inside the primary daemon. Chat API (for the NSH client), built-in web chat (PWA), media.
// Reach it from phone / Mac over Tailscale (`tailscale serve --bg 8787` gives HTTPS on your tailnet). No cloud.
//
// API (Bearer token = [server].token in config.local.toml):
//   GET  /api/feed?since=<iso>            → { events: Event[] }        chat timeline (newest last)
//   GET  /api/stream                      → WebSocket, pushes Event JSON as it happens
//   POST /api/messages {text, reply_to?, attachments?}  → owner message: answers D-/P-/L- ids, otherwise becomes a task for `lead`
//   POST /api/uploads (multipart file)    → { url }   (the owner's files for a message: any type, ≤ 25 MB)
//   POST /api/uploads/part?n=&of= (bytes) → { url }   (the same in parts: &name=&type= with the first, &id= with the others)
//   GET  /api/status                      → queue, decisions, hosts, accounts
//   POST /api/slack/check                → Settings → Slack → Check: tokens, scopes and channels, asked of Slack
//   POST /api/fleet/update               → every machine updates to the latest code; the designated host redeploys the cloud
//   POST /api/media (multipart file)      → { url }   (workers upload screenshots/recordings here)
//   GET  /media/<file>                    → attachment
//   GET  /api/files/list?prefix=  · GET /api/files/read?path=   → read-only rules & memory (same shape as the Worker)
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { ServerWebSocket } from "bun";
import { type AccountInfo, type AuthMode, AUTH_FILE, accountsInfo, validMode } from "./accounts";
import { cliCommand, startModel } from "./runner";
import { AGENT_CLIS, DEFAULT_ASSISTANT_MODEL, DEFAULT_CLAUDE_MODEL, modelLabel, type Cfg, CODE, DATA, JOURNAL_DAY, L, P, memberNames, _commitPush, _pull, track, turnsByKey, hm, isEnglish, allowedClis, hostName, hostPriority, ownerLogin, ownerTags, TAG_GLOSSARY, locked, list, loadConfig, onlineHosts, readDoc, UPDATE_REQUEST, watchClis } from "./core";
import { type Ask, CLAUDE_MODELS, EFFORTS, assistantPatch, cliOrder, runWithPatch } from "../cloud/src/models";
import { assistantView } from "./assistant";
import { mediaResponse, ownerAttachments, safeName, sniffImage, UPLOAD_PART, uploadId, uploadPart, uploadProblem } from "../cloud/src/uploads";
import { timingSafeEqual } from "node:crypto";
import { memberFiles, ownerWrite, readable, validPath } from "../cloud/src/files";
import { describeMember } from "../../src/state/roles";
import { cleanSignature } from "../../src/state/signature";
import { utcOffset, validEvery } from "../../src/state/schedule";
import { routineState, routineTimes } from "./routine-times";
import { searchStep } from "../../src/state/chat-search";
import { channelDigest, channelsView, parseTaskBody, runTexts, TASK_ACTS, taskHistory, taskInfo, taskPrs } from "../cloud/src/tools";
import { channels, updateChannel } from "./channels";
import { isPick, loginReply, maybeCode } from "../../src/state/answers";
import { pageAsked } from "../../src/state/task-pages";
import { localStore } from "./brain";
import { type Brief, briefFeedback } from "./briefing";
import { ensureWebClient } from "./webclient";
import { localSecretList, localSecretPut, localSecretReveal } from "./secrets";
import { serverNow } from "./sync";
import { checkSlack, OLD_MARK, SLACK_MANIFEST, slackOn, slackStatus } from "./slack";
import { DISCORD_PERMISSIONS, discordRules, discordStatus } from "./discord";
import { type McpServer, mcpProblem, mcpServers } from "../../src/state/mcp-servers";
import {
  configuredPrRepos,
  defaultMergeMethodOf,
  dispatchPrAction,
  getPrSnapshot,
  githubSettingsPatch,
  hydratePrDetail,
  onPrsChanged,
  ownerEditPrTitle,
  ownerMergePr,
  ownerOverridePr,
  refreshPrSnapshot,
  syncPrReposWithConfig,
} from "./prs";

export type Event = {
  id: string; ts: string; from: string; kind: "notice" | "decision" | "menu" | "proposals" | "login" | "owner" | "system";
  text: string; ref?: string; client_id?: string; options?: string[]; attachments?: string[];
  /** Said inside a task's own conversation: shown on the task page, not in the main channel. */
  thread?: boolean;
  /** Said in a channel (its slug): shown in that channel only, never in the main chat. */
  channel?: string;
  /** In the owner's Briefing (backend/src/briefing.ts): why this conclusion is worth reading. */
  brief?: Brief;
  /** Why the card `ref` was withdrawn: nothing is left to answer. */
  withdrawn?: string;
  /** A Slack or Discord reply card: the draft is on the card only, so a notification cannot answer it. */
  read_first?: true;
  /** Said by the chat assistant to the owner: a message like any other, not one of the hub's own grey lines. */
  assistant?: true;
  /** The task the assistant just made from the owner's message: the app draws it as a card that opens the task. */
  task?: { id: string; title: string; agent: string };
  /** The owner's message: who should do it and how (chosen beside the box), and, to a running task, whether it stops to hear it. */
  ask?: Ask; now?: boolean;
  /** The owner's message this answers (its id). */
  re?: string;
  /** On what the chat assistant says or makes in the main chat (or a channel): the owner's message it comes from, so that the app
   *  stops waiting. Not `re`, which ends a discussion's "thinking" mark (src/state/discuss.ts). */
  answers?: string;
  /** With an answer in a discussion: what the team could do about it, in the owner's words. Sent back with `act`, it is done. */
  proposal?: string;
  /** The owner's message is an order, already agreed: it starts work without being discussed again. */
  act?: boolean;
  /** An answer is being prepared; the event with the same `re` replaces it. */
  thinking?: boolean;
  /** The message `re` could not be handled: the app offers to send it again. */
  failed?: boolean;
};

export const MEDIA = join(DATA, "..", "media");
const NSH_WEB = join(import.meta.dir, "../..", "dist", "web", "zeno"); // built NSH web client
export const FEED_DIR = join(DATA, "..", "feed"); // machine-local (next to the data repo), append-only JSONL per day
/** `status`: the client asked for dashboard frames (?v=2), as the web client always does. */
type Sock = ServerWebSocket<{ status?: boolean }>;
const sockets = new Set<Sock>();
/** Owner clients that asked for status frames get the dashboard pushed, as the Cloudflare hub does; without it their
 * badge and "waiting for you" list would only change on reconnect. Change-detected, so a quiet hub sends nothing. */
const STATUS_PUSH_MS = 5_000;
let statusPushed = "";
let statusTimer: ReturnType<typeof setInterval> | null = null;
function pushPrs() {
  const watching = [...sockets].filter((ws) => ws.data?.status);
  if (!watching.length) return;
  const s = JSON.stringify({ $prs: getPrSnapshot() });
  for (const ws of watching) try { ws.send(s); } catch {}
}
onPrsChanged(() => pushPrs());
function pushStatus(force = false) {
  const watching = [...sockets].filter((ws) => ws.data?.status);
  if (!watching.length) {
    if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
    statusPushed = "";
    return;
  }
  const s = JSON.stringify({ $status: status() });
  // A client that just connected has never seen statusPushed (the last change any client saw), so its first frame
  // must be unconditional: otherwise a second phone or a test that opens right after another watcher waits forever
  // for a change that is not coming.
  if (!force && s === statusPushed) return;
  statusPushed = s;
  for (const ws of watching) try { ws.send(s); } catch { /* the socket is going away */ }
}
/** `message`, `channel`: given in the owner's own words in the chat (that event, and where), not with the card: what comes of it is
 *  said there, as the answer to that message. */
type Inbound = { id: string; answer: string; source: string; message?: string; channel?: string };
/** Answers the daemon has yet to handle live on disk (primary-local, next to the feed): kept in memory, an answer
 * that came in just before a restart (self-update) was lost with no receipt, and its card stayed open. */
const INBOUND = join(DATA, "..", "inbound.json");
const queue = (items: Inbound[]) => items.length ? writeFileSync(INBOUND, JSON.stringify(items)) : rmSync(INBOUND, { force: true });
let answerCame: (() => void) | null = null;
/** Called after every queued answer, so the daemon can handle it now instead of at its next tick. */
export const onAnswer = (fn: () => void) => { answerCame = fn; };
const enqueue = (r: Inbound) => { queue([...pendingInbound(), r]); answerCame?.(); };
/** A chat message goes to the chat brain (backend/src/brain.ts), which replies and acts through zeno's tools. `reply`: the task
 * whose message the owner replied to ("T-0125"), or whose page they wrote on; `answered`: the decision the owner answered
 * moments ago (the message may change that answer); `sentAt`: when the owner sent it (for latency). */
type OwnerTask = (text: string, o: { reply?: string; answered?: string; sentAt?: string; thread?: boolean; channel?: string; ask?: Ask; now?: boolean; act?: boolean; files?: boolean; id?: string; own?: string; settled?: readonly string[] }) => Promise<void>;
let ownerTask: OwnerTask | null = null;

const today = () => new Date().toLocaleDateString("sv-SE");

let mirror: ((e: Event) => void) | null = null; // this machine's outbox (cloud.ts): every event goes up to the owner's hub
export const setMirror = (fn: (e: Event) => void) => { mirror = fn; };

export function appendEvent(e: Omit<Event, "id" | "ts"> & Partial<Pick<Event, "id" | "ts">>, opts: { mirror?: boolean } = {}): Event {
  const ev: Event = { id: crypto.randomUUID(), ts: new Date().toISOString(), ...e };
  // results and cards of work started in a channel are not tagged with it: they show in the main chat, and the
  // channel's digest picks them up through its task refs (the owner reads conclusions in the main chat, 2026-11-26)
  const up = opts.mirror !== false && !!mirror;
  if (up) mirror!(ev);
  try {
    mkdirSync(FEED_DIR, { recursive: true });
    appendFileSync(join(FEED_DIR, `${today()}.jsonl`), JSON.stringify(ev) + "\n");
  } catch (err) {
    if (!up) throw err;
    console.error(`feed: ${err}`); // the disk is full, or a sandbox from before this folder was: the owner gets it all the same
  }
  for (const ws of sockets) ws.send(JSON.stringify(ev));
  return ev;
}

/** The feed's days, oldest first. Only its own files: a codex run may write here (`zeno notify`), and as long as it works its
 *  sandbox keeps empty `.git`, `.agents`, `.codex` and `.aws` folders in every folder it may write to. Read as a day, one of
 *  them failed every message the owner sent meanwhile (2027-01-01). */
const feedDays = (): string[] => (existsSync(FEED_DIR) ? readdirSync(FEED_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort() : []);
/** One day's events. A line cut short (a crash, a full disk) is one event lost, not a feed nobody can read. */
const eventsOf = (day: string): Event[] => readFileSync(join(FEED_DIR, day), "utf8").split("\n").flatMap((l) => { try { return l ? [JSON.parse(l) as Event] : []; } catch { return []; } });

export function feed(since?: string, limit = 300): Event[] {
  return feedDays().slice(-7).flatMap(eventsOf).filter((e) => !since || e.ts > since).slice(-limit);
}

/** Every message the local feed still has, newest first. */
function* said(before = ""): Generator<{ at: string; event: Event }> {
  for (const f of feedDays().reverse()) {
    if (before && f.slice(0, 10) > before.slice(0, 10) && f > `${before.slice(0, 10)}~`) continue;
    for (const event of eventsOf(f).reverse()) if (!before || event.ts < before) yield { at: event.ts, event };
  }
}

/** The newest of `lines` (oldest first) that fit into `max` characters; at least the last one. */
export function newestLines(lines: string[], max: number): string[] {
  let from = lines.length, size = 0;
  while (from > 0 && (from === lines.length || size + lines[from - 1]!.length <= max)) size += lines[--from]!.length;
  return lines.slice(from);
}

/** What the owner and Zeno said to each other is remembered for a day, up to `chars` in all. */
const TALK = { hours: 24, chars: 16_000, line: 4000 };
/** The team's own messages in between: a few, and short but for the newest, which "this" mostly means. The hub's lines
 *  ("Got D-0001", the usage report) take none of their places. */
const REPORTS = { hours: 6, count: 10, hub: 4, whole: 3, line: 700, short: 200 };
const fileName = (path: string) => basename(path).replace(/^\d+-(?:[0-9a-f]{8}-)?/, ""); // stored with the time and a key before it
/** The owner's files by their names: "this picture" means one of them. */
const filesOf = (e: Event) => (e.from === "owner" && e.attachments?.length ? L(`[attached: ${e.attachments.map(fileName).join(", ")}]`, `[附件：${e.attachments.map(fileName).join("、")}]`) : "");

/** The owner pasted the code of a sign-in, or something that may be one: no AI sees it. */
function pastedCode(e: Event): boolean {
  const id = e.text?.match(/^\s*L-[A-Z]?\d{4,}\b[\s:：,，-]*/)?.[0], said = (e.text ?? "").slice(id?.length ?? 0);
  return e.from === "owner" && (!!id || !!e.ref?.startsWith("L-")) && (typeof loginReply(said) === "object" || maybeCode(said));
}

/** The conversation before an owner message as plain lines, oldest first: what "no", "that one", "as I said" in it refer to.
 *  The message itself is left out, and so are those the owner wrote after it (`id`: its event; each has a turn of its own). */
export function recentChat(text = "", opts: { channel?: string; task?: string; id?: string } = {}): string[] {
  const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString(), talk = (e: Event) => e.from === "owner" || !!e.assistant || !!e.re || !!e.answers;
  let evs = feed(ago(TALK.hours), 5000).filter((e) => e.kind !== "login" && !pastedCode(e) && (e.text?.trim() || filesOf(e)) && !e.thinking && (!e.thread || !opts.task || e.ref === opts.task) && (e.channel ?? "") === (opts.channel ?? ""));
  const at = opts.id ? evs.findIndex((e) => e.id === opts.id) : -1, last = evs.at(-1);
  if (at >= 0) evs = evs.filter((e, i) => i < at || e.from !== "owner");
  else if (last?.from === "owner" && last.text.trim() === text.trim()) evs = evs.slice(0, -1);
  const rest = evs.filter((e) => !talk(e) && e.ts > ago(REPORTS.hours)), ofHub = (e: Event) => /^hub\b/.test(e.from);
  const team = rest.filter((e) => !ofHub(e)).slice(-REPORTS.count), whole = new Set(team.slice(-REPORTS.whole));
  const line = (e: Event) => {
    const most = talk(e) ? TALK.line : whole.has(e) || ofHub(e) ? REPORTS.line : REPORTS.short, text = e.text ?? "", t = text.length > most ? `${text.slice(0, most)}…` : text;
    return `[${hm(e.ts)}] ${e.from}${e.ref ? ` (${e.ref})` : ""}: ${[t.trim().replace(/\n+/g, " ⏎ "), filesOf(e)].filter(Boolean).join(" ")}`;
  };
  const said = evs.filter(talk), kept = new Set([...said.slice(said.length - newestLines(said.map(line), TALK.chars).length), ...team, ...rest.filter(ofHub).slice(-REPORTS.hub)]);
  return evs.filter((e) => kept.has(e)).map(line);
}


/** Replies the daemon should process (same shape as Slack/Discord replies), oldest first; they stay queued until
 * `ackInbound(n)` drops the first n once handled, so a restart in between hands them to the next daemon. */
export function pendingInbound(): Inbound[] {
  try { return JSON.parse(readFileSync(INBOUND, "utf8")); } catch { return []; }
}
export const ackInbound = (n: number) => queue(pendingInbound().slice(n));
/** A decision answer from the chat brain: an open card is answered; one answered minutes ago is amended. */
export function answerFromChat(id: string, answer: string, amend: boolean, said: Pick<Inbound, "message" | "channel"> = {}) {
  enqueue({ id, answer, source: amend ? "chat-amend" : "chat", ...said });
  if (!amend) lastAnswer = { id, at: Date.now() };
}

/** Store a local file as media; returns a server-relative URL. */
export function storeMedia(path: string): string {
  mkdirSync(MEDIA, { recursive: true });
  const name = `${Date.now()}-${safeName(basename(path)) || "file"}`;
  writeFileSync(join(MEDIA, name), readFileSync(path));
  return `/media/${name}`;
}

/** The last journal lines, for each task's timeline. */
function journalLines(): string[] {
  const dir = P("journal");
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => JOURNAL_DAY.test(f)).sort().slice(-2);
  return files.flatMap((f) => readFileSync(`${dir}/${f}`, "utf8").split("\n").filter((l) => l.startsWith("- ")).map((l) => `${f.slice(0, 10)} ${l.slice(2)}`));
}

/** Journal lines' leading marks → a step kind the app draws with its own icon. */
const STEP_KINDS: [string[], string][] = [
  [["💬"], "chat"], [["▶"], "start"], [["✅", "✔"], "done"], [["❌", "💥"], "fail"], [["⏸", "📨"], "decision"],
  [["↻", "♻️", "🔁", "↩️"], "retry"], [["↳"], "followup"], [["🧩"], "delegated"], [["⚖️", "👤"], "judge"], [["✏️"], "edit"],
];

/** What the app shows for a task: its request, state, timeline and results. */
export function taskView(path: string, state: string, log: string[]) {
  const { meta: m, body } = readDoc(path);
  const { request: words, runs } = parseTaskBody(m.title, body);
  const request = m.discussion ? "" : words; // a discussion opens with a note to the team, not with something the owner said
  const steps = log.filter((l) => l.includes(` ${m.id} `) || l.endsWith(` ${m.id}`)).slice(-12)
    .map((l) => {
      const x = l.match(/^(\S+) (\d\d:\d\d) `([^`]+)` (.*)$/);
      if (!x) return { text: l };
      const raw = x[4].trim();
      const lead = raw.match(/^[^\p{L}\p{N}\[(`]+/u)?.[0]?.trim() ?? "";
      const kind = STEP_KINDS.find(([marks]) => marks.some((m) => lead.startsWith(m)))?.[1] ?? "note";
      const text = raw.slice(lead.length).replace(new RegExp(`^${m.id}\\b[:：]?\\s*`), "").trim();
      return { day: x[1], time: x[2], host: x[3], kind, text };
    });
  if (state === "waiting" && m.paused) state = "paused"; // by the owner: nothing else wakes it
  if (state === "done" && m.discussion) state = "discussion"; // talk only: nothing ran
  if (state === "waiting" && (m.wake_at || m.wait_kind)) state = "parked"; // waiting on something slow (CI, a release), not on sub-tasks
  // queued, but no online machine can run it (a task that needs Windows while none is up): it waits for one, not for a turn
  const needs = state === "inbox" && m.parked && m.requires ? String(m.requires) : undefined;
  if (needs) state = "nohost";
  return { id: m.id, title: m.title, agent: m.agent, host: m.claimed_by, state, priority: m.priority, ...(m.effort ? { effort: m.effort } : {}), needs, waiting_on: m.waiting_on, wake_at: m.wake_at, started: m.started, created: m.created, cli: m.cli_used, model: m.model,
    finished: m.finished, updated: m.finished ?? m.started ?? m.created, attempt: m.attempt, decision: m.decision, request, runs, steps, prs: taskPrs(m, ...runTexts(body)) };
}

type TaskView = ReturnType<typeof taskView>;

const taskStore = () => localStore({ acts: {}, status: () => ({}), feed: () => [] });

/** Per host: what it runs now, what it finished lately, and (for this machine) its AI accounts. */
/** The fleet's primary: the one [fleet] primary names, else this machine (only the primary serves the API). */
const primaryHost = (cfg: Cfg | null) => String(cfg?.fleet?.primary ?? "") || (cfg ? hostName(cfg) : "");

function hostViews(active: TaskView[], finished: TaskView[]) {
  let cfg: Cfg | null = null;
  try { cfg = loadConfig(); } catch {}
  const me = cfg ? hostName(cfg) : "";
  const primary = primaryHost(cfg);
  const ran = (t: TaskView, h: string) => t.host === h || t.runs.some((r) => r.host === h);
  return onlineHosts(cfg ?? {}).map((h) => ({
    ...h,
    primary: h.host === primary,
    os: h.caps.find((c) => c.startsWith("os:"))?.slice(3),
    arch: h.caps.find((c) => c.startsWith("arch:"))?.slice(5),
    clis: h.caps.filter((c) => c.startsWith("cli:")).map((c) => c.slice(4)),
    // every machine reports its own accounts in its heartbeat; this machine's are read live
    accounts: (() => { try {
      const list = (cfg && h.host === me ? accountsInfo(cfg) : (h.accounts ?? [])) as AccountInfo[];
      return cfg ? list.map((a) => ({ ...a, model: startModel(a.cli, cliCommand(a.cli, cfg!)) })) : list;
    } catch { return undefined; } })(),
    running: active.filter((t) => t.host === h.host).map((t) => ({ id: t.id, title: t.title, agent: t.agent, started: t.started, activity: h.activity?.[t.id] })),
    recent: finished.filter((t) => ran(t, h.host)).slice(0, 8).map((t) => ({ id: t.id, title: t.title, state: t.state, finished: t.finished ?? t.updated })),
  }));
}

export function status() {
  const log = journalLines();
  const count = (f: string) => list(P("tasks", f), /^T-.*\.md$/).length;
  // a running task carries its agent's latest sign of life (from the heartbeat of the machine running it)
  const beats = (() => { try { return onlineHosts(loadConfig()); } catch { return []; } })();
  const active = list(P("tasks", "active"), /^T-.*\.md$/).map((p) => taskView(p, "active", log))
    .map((t) => ({ ...t, activity: beats.find((h) => h.host === t.host)?.activity?.[t.id] }));
  const others = ["done", "failed", "blocked", "waiting", "inbox"].flatMap((f) => list(P("tasks", f), /^T-.*\.md$/).map((p) => taskView(p, f, log)))
    .sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
  return {
    tasks: Object.fromEntries(["proposed", "inbox", "active", "waiting", "blocked", "failed", "done"].map((f) => [f, count(f)])),
    active,
    // every open task (queued, waiting on sub-tasks or something slow, blocked) and the newest finished ones; a task copied in two folders mid-sync shows once, as running
    recent: (() => {
      const rest = others.filter((t) => !active.some((a) => a.id === t.id));
      const open = rest.filter((t) => ["inbox", "nohost", "waiting", "parked", "paused", "blocked"].includes(t.state));
      return [...open, ...rest.filter((t) => !open.includes(t)).slice(0, 12)].sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
    })(),
    decisions: list(P("decisions", "open")).map((p) => { const m = readDoc(p).meta; return { id: m.id, kind: m.kind ?? "decision", question: m.question, held: !!m.held, task: m.task }; }),
    names: memberNames(),
    channels_revision: JSON.stringify(channels()),
    hosts: hostViews(active, others.filter((t) => t.state === "done" || t.state === "failed")),
    /** The owner's latest "update every machine" (each host reports its progress on it in `hosts[].update`). */
    update: (() => { try { return { at: String(JSON.parse(readFileSync(UPDATE_REQUEST(), "utf8")).at ?? "") }; } catch { return undefined; } })(),
  };
}

// ---------------------------------------------------------------- settings (UI-adjustable, shared via data repo)
const SETTABLE = ["clis", "assistant", "autonomy", "routines", "host", "idle", "judge", "resources", "notify_prefs", "commands", "media_days", "mcp_servers", "fleet", "slack", "discord", "claude_accounts", "github", "owner", "gates", "update", "medic"]; // claude_accounts: { <account>: { label, priority, enabled } }; whitelisted (fleet: only host_priority and host_tags; slack: only its rules, never a token; github: repos & default_merge_method) top-level keys

/** What a member is called and does, from its profile (src/state/roles.ts). */
export function agentRole(agent: string): { name: string; custom?: string; title: string; about?: string } {
  const p = P("agents", agent, "profile.md"), m = describeMember(agent, existsSync(p) ? readFileSync(p, "utf8") : "", !isEnglish());
  return { ...m, title: m.name }; // `title`: what clients from before members had names read
}
/** Ready-made members (backend/presets/agents) this team does not have yet: the app adds one by writing its file. */
export function memberPresets(): { id: string; name: string; about?: string; text: string }[] {
  const dir = join(CODE, "backend", "presets", "agents");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => existsSync(join(dir, id, "profile.md")) && !existsSync(P("agents", id)))
    .map((id) => { const text = readFileSync(join(dir, id, "profile.md"), "utf8"); const { name, about } = describeMember(id, text, !isEnglish()); return { id, name, about, text }; });
}

/** The routines Zeno ships, for people: a name and what it does (one's own `title` / `desc` win). */
const ROUTINE_INFO: Record<string, [en: string, zh: string, descEn: string, descZh: string]> = {
  "workflow-coach": ["Help me set up the team", "帮我把团队配起来", "Suggests one routine or member at a time that would save you time, from what you actually ask for", "看你平时让它做什么，每次建议一个能帮你省事的例行任务或成员"],
  "daily-report": ["Daily report", "日报", "Writes the day's report from the journal and finished tasks", "根据日志和完成的任务写当天的日报"],
  "weekly-report": ["Weekly report", "周报", "Drafts the week's report; asks before submitting it anywhere", "起草本周周报，正式提交前先问你"],
  "focus-check": ["Check what I focus on", "核对关注点", "Once a week: what to keep, what looks finished, what to add", "每周核对一次你的关注点：哪些继续、哪些已完成、哪些该新增"],
  "learn-ceo": ["Learn how I work", "学习我的做事方式", "Reads your own messages in this machine's Claude Code and Codex history and notes how you decide", "读你在 Claude Code 和 Codex 里说过的话，记下你怎么判断、喜欢什么"],
  evolve: ["Improve the team daily", "每天改进团队", "Looks back at the last 7 days and rewrites the team's rules, prompts and memory", "回顾最近 7 天，改写团队的规则、提示词和记忆"],
  "evolve-deep": ["Improve the team weekly", "每周深度改进", "Looks back at the last 30 days, rewrites the members' instructions and proposes new members", "回顾最近 30 天，重写各成员的工作说明，提议新成员"],
  "security-check": ["Security check", "安全检查", "Checks every computer and your Zeno's own settings, and reports; changes nothing", "检查每台电脑和 Zeno 自己的安全设置，只报告，不改动"],
  "usage-report": ["Usage report", "使用情况周报", "Last week's tasks, pull requests, agent time and decisions against the week before", "汇总上周的任务、PR、运行时长和决策，和前一周对比"],
  "discord-digest": ["Discord digest", "Discord 摘要", "What people discussed on the servers you watch, once a day", "每天汇总你关注的 Discord 服务器里大家在聊什么"],
  "triage-inbound": ["Sort what comes in", "分拣新消息", "Turns GitHub notifications, reviews, issues and CI failures into tasks for the right member", "扫描 GitHub 通知、待你审的 PR、指派给你的 issue 和 CI 失败，拆成任务交给对应成员"],
  "uptime-watch": ["Watch uptime", "盯线上可用性", "Reads the uptime alerts and follows your escalation rules", "查看线上可用性告警，按升级规则处理"],
  "pr-review": ["Review pull requests", "审查 PR", "Reviews pull requests nobody has reviewed yet, three at a time", "审查 Core 仓库里还没审过的 PR，每次最多 3 个"],
  "own-prs-ci": ["Keep my PRs mergeable", "让我的 PR 保持可合并", "Resolves conflicts, fixes CI and makes the obvious requested changes", "解冲突、修 CI、改掉明显的评审意见"],
  "nightly-health": ["Nightly build check", "每晚构建检查", "Builds and tests the latest main and files a task for each regression", "在最新 main 上构建和测试，发现回归就建任务"],
  "macos-check": ["Build on macOS", "macOS 构建检查", "Builds and tests the core repositories on macOS", "在 macOS 上构建并测试 Core 仓库，报告平台相关的失败"],
};
/** A routine as the app lists and edits it. `prompt` only where there is one to edit (the usage report is code, learning is fixed).
 *  Never without `agent` or `every`: the 1.0.0 apps show an error instead of the list. A task without a member goes to the lead
 *  (core.ts newTask); learning and the usage report have none to pick, which "" says. */
function routineView(r: any, times: ReturnType<typeof routineTimes>) {
  const info = ROUTINE_INFO[r.name], en = isEnglish();
  const desc = r.desc || (info ? info[en ? 2 : 3] : String(r.prompt ?? "").split(/(?<=[.。])\s/)[0].slice(0, 120));
  return { name: r.name, title: r.title || info?.[en ? 0 : 1] || r.name, desc: String(desc ?? "").trim() || undefined, every: String(r.every ?? ""), agent: r.agent || (r.kind ? "" : "lead"), enabled: r.enabled !== false, ...times,
    ...(r.kind ? { kind: r.kind } : {}), ...(r.custom ? { custom: true } : {}), ...(!r.kind && r.prompt ? { prompt: String(r.prompt) } : {}) };
}
/** The changes to routines the app may save (core.ts ROUTINE_FIELDS), and new ones (`custom`), each cleaned. "" gives a field back
 *  to the routine's own. */
export function routinesPatch(v: unknown): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}, text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : undefined);
  for (const [name, t] of Object.entries((v && typeof v === "object" ? v : {}) as Record<string, any>).slice(0, 100)) {
    if (!/^[\w-]{1,60}$/.test(name) || !t || typeof t !== "object") continue;
    const o: Record<string, unknown> = {};
    for (const k of ["enabled", "custom", "deleted"]) if (typeof t[k] === "boolean") o[k] = t[k];
    if (typeof t.every === "string" && (t.every === "" || validEvery(t.every))) o.every = t.every.trim();
    if (typeof t.agent === "string" && (t.agent === "" || existsSync(P("agents", t.agent.replace(/[^\w-]/g, ""), "profile.md")))) o.agent = t.agent;
    for (const [k, max] of [["title", 60], ["desc", 200], ["prompt", 12_000]] as const) if (text(t[k], max) !== undefined) o[k] = text(t[k], max);
    out[name] = o;
  }
  return out;
}
/** How the team works, the parts of config.toml the app may set. */
const minutes = (v: unknown, min: number, max: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(min, Math.min(max, Math.round(Number(v)))) : undefined);
export const workDirs = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map((d) => String(d).trim()).filter((d) => /^(~|\/|[A-Za-z]:[\\/])/.test(d) && d.length <= 200 && !/[\0\n]/.test(d)))].slice(0, 20) : []);
/** A command to block, as typed ("kubectl delete") or already in Claude Code's own form. */
export const blockedCommands = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map((c) => String(c).trim()).filter((c) => c && c.length <= 200 && !/[\n()]/.test(c.replace(/^\w+\((.*)\)$/, "$1"))).map((c) => (/^\w+\(.*\)$/.test(c) ? c : `Bash(${c}:*)`)))].slice(0, 50) : []);

/** The Slack rules the app may set: tokens are shared keys (Settings → Slack), never settings that sync. `full` fills
 *  in the defaults for the view. */
function slackRules(v: any, full = false) {
  const o: Record<string, unknown> = {};
  if (full) o.enabled = slackOn(v);
  else if (typeof v?.enabled === "boolean") o.enabled = v.enabled;
  if (Array.isArray(v?.channels)) o.channels = v.channels.map(String).filter((c: string) => /^[A-Z0-9]{6,15}$/.test(c)).slice(0, 50);
  else if (full) o.channels = [];
  if (Number.isFinite(Number(v?.daily_limit)) && v?.daily_limit !== undefined) o.daily_limit = Math.max(0, Math.min(50, Math.round(Number(v.daily_limit))));
  else if (full) o.daily_limit = 10;
  // empty = Zeno's own signature (backend/src/slack.ts `signature`); the old default mark reads as empty
  if (typeof v?.signature === "string") o.signature = v.signature === OLD_MARK ? "" : cleanSignature(v.signature);
  else if (full) o.signature = "";
  if (v?.cli !== undefined || full) o.cli = watchClis(v?.cli);
  return o;
}

export function settingsView() {
  const cfg = loadConfig();
  const current = existsSync(P("settings.json")) ? JSON.parse(readFileSync(P("settings.json"), "utf8")) : {};
  // a member back on the order for all keeps an empty list of its own: an app from before that order would show no AI at all
  if (current.clis?.agents) current.clis.agents = Object.fromEntries(Object.entries(current.clis.agents).filter(([, v]) => !Array.isArray(v) || v.length));
  const me = hostName(cfg), turns = (() => { try { return routineState(); } catch { return {}; } })(); // half written: the next push has it
  const agents = readdirSync(P("agents"), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(P("agents", d.name, "profile.md"))).map((d) => d.name);
  return {
    current,
    effective: {
      agents: agents.map((a) => ({ id: a, ...agentRole(a), clis: allowedClis({ agent: a }, cfg), ...(cfg.clis?.agents?.[a]?.length ? {} : { follows: true }), autonomy: cfg.autonomy?.agents?.[a] ?? cfg.autonomy?.level ?? "onboarding",
        use: Object.fromEntries(AGENT_CLIS.map((c) => [c, runWithPatch(c, cfg.clis?.members?.[a]?.[c])])) })),
      // the AI, model and thinking level of members with no choice of their own (`follows`), and of the chat assistant.
      // `clis_auto`: nobody set that order, so the planner may take the one of them that suits a task;
      // `clis_usual`: what it is then
      clis: allowedClis({ agent: "*" }, cfg), ...(cliOrder(cfg.clis?.preference).length ? {} : { clis_auto: true }), clis_usual: allowedClis({ agent: "*" }, { ...cfg, clis: { ...cfg.clis, preference: [] } }),
      use: Object.fromEntries(AGENT_CLIS.map((c) => [c, runWithPatch(c, cfg.clis?.[c])])),
      assistant: assistantView(cfg),
      autonomy: cfg.autonomy?.level ?? "onboarding",
      // `every` is by this computer's clock, which another device may not share
      routines: (cfg.routine ?? []).map((r: any) => routineView(r, routineTimes(cfg, me, r, turns))), utc_offset: utcOffset(),
      language: isEnglish() ? "en" : "zh",
      // the owner's own text under what Zeno posts ("" = Zeno's), and the name it stands for there
      signature: { text: cleanSignature(cfg.owner?.signature), owner: ownerLogin(cfg) },
      work: { timeout_minutes: Number(cfg.clis?.timeout_minutes) || 60, work_dirs: cfg.resources?.work_dirs ?? ["~/work"], judge: cfg.judge?.enabled !== false,
        idle: { enabled: cfg.idle?.enabled === true, after_minutes: cfg.idle?.after_minutes ?? 20 }, blocked: cfg.gates?.extra ?? [],
        update: { auto: cfg.update?.auto !== false }, medic: { enabled: cfg.medic?.enabled !== false, push: cfg.medic?.push === true } },
      max_parallel: cfg.host?.max_parallel ?? null,
      media_days: mediaDays(cfg),
      slack: { ...slackStatus(), rules: slackRules(cfg.slack ?? {}, true), manifest: SLACK_MANIFEST },
      discord: { ...discordStatus(), rules: discordRules(cfg.discord ?? {}, true), permissions: DISCORD_PERMISSIONS },
      hosts: knownHosts().map((host) => ({ host, priority: hostPriority(cfg, host), primary: host === primaryHost(cfg), tags: ownerTags(cfg, host), caps: beatCaps(host) })),
      tag_glossary: TAG_GLOSSARY,
      github: { repos: configuredPrRepos(cfg), default_merge_method: defaultMergeMethodOf(cfg) },
    },
    // `clis`: the menu of an app from before the list. What can be put on the list are the CLIs in `efforts`
    options: { clis: [["claude"], ["codex", "claude"], ["claude", "codex"], ["codex"]], autonomy: ["onboarding", "assisted", "autonomous"],
      models: { claude: CLAUDE_MODELS, efforts: EFFORTS, default: modelLabel(DEFAULT_CLAUDE_MODEL), assistant: modelLabel(DEFAULT_ASSISTANT_MODEL) }, members: memberPresets() },
  };
}

let settingsHook: ((summary: string) => Promise<void>) | null = null;
export const onSettingsSaved = (fn: (summary: string) => Promise<void>) => { settingsHook = fn; };

/** The caps a machine last reported in its heartbeat (detected and owner tags included). */
const beatCaps = (host: string): string[] => { try { return JSON.parse(readFileSync(P("fleet", "hosts", `${host}.json`), "utf8")).caps ?? []; } catch { return []; } };
/** Every machine that has ever sent a heartbeat (fleet/hosts/<host>.json), online or not. */
const knownHosts = () => (existsSync(P("fleet", "hosts")) ? readdirSync(P("fleet", "hosts")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort() : []);

/** Only a short label, a bounded integer priority and an on/off switch per account name; null clears that field (or the whole entry). */
export function accountPrefsPatch(v: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [n, p] of Object.entries(v && typeof v === "object" && !Array.isArray(v) ? v : {})) {
    if (!/^[a-z0-9_.-]{1,40}$/.test(n)) continue;
    const e: Record<string, unknown> = {};
    const x = (p ?? {}) as Record<string, unknown>;
    if (typeof x.label === "string") e.label = x.label.trim().slice(0, 40);
    if (x.priority === null) e.priority = 0;
    else if (x.priority !== undefined && Number.isFinite(Number(x.priority))) e.priority = Math.max(-99, Math.min(99, Math.round(Number(x.priority))));
    if (typeof x.enabled === "boolean") e.enabled = x.enabled;
    out[n] = e;
  }
  return out;
}

/** What the app may set about the CLIs: each member's order, and the model and thinking level of a member or of everyone. The
 *  rest of [clis] (its command, permissions, timeouts) stays in config.toml: these values end up on a command line. */
export function clisPatch(v: unknown): Record<string, unknown> {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, any>, out: Record<string, unknown> = {};
  // [] = the member has no order of its own any more and follows the one for all
  if (x.agents && typeof x.agents === "object") out.agents = Object.fromEntries(Object.entries(x.agents).filter(([id, v]) => /^[\w-]{1,40}$/.test(id) && Array.isArray(v)).map(([id, v]) => [id, cliOrder(v)]));
  if (Array.isArray(x.preference)) out.preference = cliOrder(x.preference);
  if (minutes(x.timeout_minutes, 10, 600)) out.timeout_minutes = minutes(x.timeout_minutes, 10, 600);
  for (const cli of AGENT_CLIS) if (x[cli] !== undefined) out[cli] = runWithPatch(cli, x[cli]);
  if (x.members && typeof x.members === "object") out.members = Object.fromEntries(Object.entries(x.members as Record<string, any>).filter(([id]) => /^[\w-]{1,40}$/.test(id))
    .map(([id, m]) => [id, Object.fromEntries(AGENT_CLIS.filter((cli) => m?.[cli] !== undefined).map((cli) => [cli, runWithPatch(cli, m[cli])]))]));
  return out;
}

/** Stamp the accounts this save switches back on, so every machine forgets the limit each hit before (accounts.ts, dropOldLimits). */
export function stampSwitchedOn(cur: unknown, patch: Record<string, any>, now = serverNow()): Record<string, any> {
  const was = (cur ?? {}) as Record<string, any>;
  return Object.fromEntries(Object.entries(patch).map(([n, p]) => [n, p.enabled === true && was[n]?.enabled === false ? { ...p, on_at: now.toISOString() } : p]));
}

export async function saveSettings(patch: Record<string, unknown>) {
  const cur = existsSync(P("settings.json")) ? JSON.parse(readFileSync(P("settings.json"), "utf8")) : {};
  const deep = (a: any, b: any): any => {
    const o = { ...a };
    for (const [k, v] of Object.entries(b ?? {})) o[k] = v && typeof v === "object" && !Array.isArray(v) ? deep(o[k] ?? {}, v) : v;
    return o;
  };
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => SETTABLE.includes(k)));
  if ("fleet" in clean) {
    // only the machine priority and tags are set from the app; other [fleet] keys (primary, …) stay in config.toml
    const table = (clean.fleet as any)?.host_priority, tagTable = (clean.fleet as any)?.host_tags;
    const prio: Record<string, number> = {}, tags: Record<string, string[]> = {};
    for (const [h, v] of Object.entries(table && typeof table === "object" ? table : {})) if (/^[\w.-]+$/.test(h) && Number.isFinite(Number(v))) prio[h] = Math.max(-99, Math.min(99, Math.round(Number(v))));
    // a tag list replaces that machine's list; host:/os:/arch:/cli: are facts, not tags
    for (const [h, v] of Object.entries(tagTable && typeof tagTable === "object" ? tagTable : {})) if (/^[\w.-]+$/.test(h)) tags[h] = ownerTags({ fleet: { host_tags: { [h]: v } } }, h).filter((t) => !/^-?(host|os|arch|cli):/.test(t)).slice(0, 20);
    const fleet: Record<string, unknown> = {};
    if (Object.keys(prio).length) fleet.host_priority = prio;
    if (Object.keys(tags).length) fleet.host_tags = tags;
    if (Object.keys(fleet).length) clean.fleet = fleet; else delete clean.fleet;
  }
  if ("clis" in clean) clean.clis = clisPatch(clean.clis);
  if ("routines" in clean) clean.routines = routinesPatch(clean.routines);
  const sub = (k: string) => (clean[k] && typeof clean[k] === "object" ? clean[k] : {}) as Record<string, unknown>;
  if ("owner" in clean) clean.owner = { ...(sub("owner").language === "en" || sub("owner").language === "zh" ? { language: sub("owner").language } : {}), ...(typeof sub("owner").signature === "string" ? { signature: cleanSignature(sub("owner").signature) } : {}) };
  if ("judge" in clean) clean.judge = typeof sub("judge").enabled === "boolean" ? { enabled: sub("judge").enabled } : {};
  if ("resources" in clean) clean.resources = Array.isArray(sub("resources").work_dirs) ? { work_dirs: workDirs(sub("resources").work_dirs) } : {};
  const switches = (k: string, ...names: string[]) => Object.fromEntries(names.filter((n) => typeof sub(k)[n] === "boolean").map((n) => [n, sub(k)[n]]));
  if ("update" in clean) clean.update = switches("update", "auto"); // how often it looks stays in config.toml
  if ("medic" in clean) clean.medic = switches("medic", "enabled", "push");
  if ("gates" in clean) clean.gates = Array.isArray(sub("gates").extra) ? { extra: blockedCommands(sub("gates").extra) } : {};
  if ("idle" in clean) clean.idle = { ...(typeof sub("idle").enabled === "boolean" ? { enabled: sub("idle").enabled } : {}), ...(minutes(sub("idle").after_minutes, 5, 1440) ? { after_minutes: minutes(sub("idle").after_minutes, 5, 1440) } : {}) };
  if ("assistant" in clean) clean.assistant = assistantPatch(clean.assistant);
  if ("slack" in clean) clean.slack = slackRules(clean.slack);
  if ("discord" in clean) clean.discord = discordRules(clean.discord); // rules only; the bot token is a shared key
  if ("claude_accounts" in clean) clean.claude_accounts = stampSwitchedOn(cur.claude_accounts, accountPrefsPatch(clean.claude_accounts));
  if ("github" in clean) clean.github = githubSettingsPatch(clean.github);
  if ("mcp_servers" in clean) {
    // the whole list replaces the saved one. The app checks each entry first; here an entry that still fails
    // (a literal secret above all: the data repo syncs through the cloud) is left out rather than failing the save,
    // which arrives through the cloud inbox and would otherwise be retried forever.
    const list: McpServer[] = [];
    for (const s of mcpServers(clean.mcp_servers)) if (!mcpProblem(s, list)) list.push(s);
    clean.mcp_servers = list;
  }
  const next = deep(cur, clean);
  writeFileSync(P("settings.json"), JSON.stringify(next, null, 2) + "\n");
  if ("github" in clean) syncPrReposWithConfig(loadConfig());
  await settingsHook?.(JSON.stringify(clean));
  return settingsView();
}

const ID = /^\s*([DLP]-[A-Z]?\d{4})\b[\s:：,，\-]*([\s\S]*)$/;

/** Owner said something (local chat or via the cloud inbox): answer an open D-/P-/L- item, or hand it to lead. */
let lastAnswer: { id: string; at: number } | null = null;
let cancelHook: ((tid: string, done?: boolean) => Promise<string>) | null = null;
export const setCancelTask = (fn: (tid: string, done?: boolean) => Promise<string>) => { cancelHook = fn; };
/** The owner cancels a task (queued, waiting, blocked, proposed or running). */
/** done: the owner finished it himself (merged by hand, …): it ends as done, not cancelled. */
export const cancelTask = async (tid: string, done = false) => (cancelHook ? cancelHook(tid, done) : "not available");
let opHook: ((op: any) => Promise<unknown>) | null = null;
export const setApplyOp = (fn: (op: any) => Promise<unknown>) => { opHook = fn; };
/** A write the cloud MCP server handed over (create/amend/cancel a task, remember, …): performed here, where the data lives. */
export const applyOp = async (op: any) => {
  const { tool, id, action } = op ?? {};
  if (typeof id === "string") {
    if (tool === "cancel_task") ownerPressed(...closedWith(id));
    else if (tool === "answer_decision" || action === "pause") ownerPressed(id);
    else if (TASK_ACTS.includes(tool)) ownerPressed(`${tool} ${id}`);
  }
  return opHook ? opHook(op) : null;
};
/** The owner cancels a task, or marks it done, in the app. */
export const ownerCancels = (id: string, done = false) => { ownerPressed(...closedWith(id)); return cancelTask(id, done); };
/** The file of a task that is not over. */
export const openTaskFile = (id: string) => ["inbox", "waiting", "blocked", "proposed", "active"].map((d) => P("tasks", d, `${id}.md`)).find(existsSync);
/** A task with the parts it was split into, and theirs. */
export function withParts(id: string, all: string[] = []): string[] {
  if (all.includes(id)) return all;
  all.push(id);
  const file = openTaskFile(id);
  for (const part of file ? String(readDoc(file).meta.children ?? "").split(",").filter(Boolean) : []) withParts(part, all);
  return all;
}
/** What is closed with a task (cli.ts `closeTask`): itself, its sub-tasks, and the open cards of them all. */
function closedWith(id: string): string[] {
  const tasks = withParts(id);
  return [...tasks, ...list(P("decisions", "open")).map((f) => readDoc(f).meta).filter((m) => tasks.includes(String(m.task))).map((m) => String(m.id))];
}
let updateHook: (() => Promise<number>) | null = null;
export const setUpdateFleet = (fn: () => Promise<number>) => { updateHook = fn; };
/** The owner asks every machine to update to the latest code (the designated cloud host also redeploys the Worker and the web app). */
export async function updateFleet(): Promise<string> {
  if (!updateHook) return "not available";
  const n = await updateHook();
  appendEvent({ from: "hub", kind: "system", text: L(`Told ${n} machine(s) to update to the latest code: idle ones update now, busy ones restart after their tasks finish; the designated cloud host also redeploys.`, `已通知 ${n} 台机器更新到最新代码：空闲的马上更新，有任务在跑的等跑完再重启；指定的云端发布机器同时重新发布线上。`) });
  return "ok";
}
/** The owner pins how a machine signs in to a CLI (machine page): written to fleet/auth.json, which every machine
 *  reads before picking an account, so the switch reaches it with its next pull. */
export async function setHostAuth(host: unknown, cli: unknown, mode: unknown): Promise<string> {
  if (typeof host !== "string" || !/^[\w.-]{1,64}$/.test(host)) return "host required";
  if (typeof cli !== "string" || !AGENT_CLIS.includes(cli)) return `cli must be one of ${AGENT_CLIS.join(", ")}`;
  if (!validMode(mode)) return "mode must be auto, oauth, api or an account name";
  await locked(async () => {
    await _pull().catch(() => {});
    let all: Record<string, Record<string, string>> = {};
    try { all = JSON.parse(readFileSync(AUTH_FILE(), "utf8")) ?? {}; } catch {}
    all[host] = { ...(all[host] ?? {}), [cli]: mode as string };
    if (mode === "auto") delete all[host][cli];
    if (!Object.keys(all[host]).length) delete all[host];
    mkdirSync(dirname(AUTH_FILE()), { recursive: true });
    writeFileSync(AUTH_FILE(), JSON.stringify(all, null, 2));
    await _commitPush(`fleet: ${host} ${cli} signs in with ${mode}`, { force: true });
  });
  return "ok";
}
const AMEND_MS = 5 * 60_000;

/** A picture as the model takes it, or null for anything else: 5 MB once encoded is the most it reads. */
function pictureAt(f: string): { type: string; data: string } | null {
  try {
    if (statSync(f).size > 3_750_000) return null;
    const bytes = readFileSync(f), type = sniffImage(bytes);
    return /^image\/(png|jpeg|gif|webp)$/.test(type) ? { type, data: bytes.toString("base64") } : null;
  } catch { return null; } // gone, or a folder
}
/** A picture from the last day's conversation by the name its line has there (`filesOf`), the newest of that name. */
export function recentPicture(name: string, root = ATTACH_DIR): { type: string; data: string } | null {
  const since = new Date(Date.now() - TALK.hours * 3600_000).toISOString();
  const sent = feed(since, 5000).filter((e) => e.from === "owner").flatMap((e) => e.attachments ?? []).filter((p) => fileName(p) === name.trim()).at(-1);
  if (!sent) return null;
  const file = basename(sent), dirs = existsSync(root) ? readdirSync(root).map((d) => join(root, d)) : [];
  for (const f of [...dirs, MEDIA].map((d) => join(d, file))) { const p = existsSync(f) ? pictureAt(f) : null; if (p) return p; }
  return null;
}

/** The pictures of a message for the chat assistant to look at: files it came with (never another path someone wrote in it),
 *  at most four, and of the types and the size the model takes. */
export function picturesIn(text: string, root = ATTACH_DIR): { type: string; data: string }[] {
  const out: { type: string; data: string }[] = [];
  for (const [, path] of (text.match(/\nAttached files from the owner [^\n]*\n([\s\S]*)$/)?.[1] ?? "").matchAll(/^- (.+)$/gm)) {
    if (out.length >= 4) break;
    const f = resolve(path!.trim());
    if (!f.startsWith(resolve(root) + sep)) continue;
    const p = pictureAt(f);
    if (p) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- the owner's images (attachments of a chat message)
// Downloaded next to the data repo (not into it: the repo syncs through git / the Worker's files API, which is no place
// for screenshots), one directory per message, and named by absolute path in the task so Claude / Codex can open them.
export const ATTACH_DIR = join(DATA, "..", "attachments");
export type FetchAttachment = (path: string) => Promise<Uint8Array | null>;
/** The local server's own media ("/media/<file>" in MEDIA). */
export const localMedia: FetchAttachment = async (p) => {
  const f = join(MEDIA, basename(p));
  return existsSync(f) && statSync(f).isFile() ? new Uint8Array(readFileSync(f)) : null;
};

/** How long images and other media are kept: one of MEDIA_DAYS (settings `media_days`), 7 by default. */
export const MEDIA_DAYS = [7, 14, 30, 90];
export const mediaDays = (cfg: Cfg) => (MEDIA_DAYS.includes(Number(cfg.media_days)) ? Number(cfg.media_days) : 7);

/** Delete media and downloaded attachments older than `days` (by modification time); returns how many entries went. */
export function pruneMedia(days: number, dirs = [MEDIA, ATTACH_DIR], now = Date.now()): number {
  const cutoff = now - days * 86_400_000;
  let n = 0;
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const f = join(dir, name);
      try { if (statSync(f).mtimeMs < cutoff) { rmSync(f, { recursive: true, force: true }); n++; } } catch {}
    }
  }
  return n;
}

/** Download a message's attachments into ATTACH_DIR/<key>/; returns the absolute paths saved (failures are skipped). */
export async function saveAttachments(key: string, paths: string[], fetchOne: FetchAttachment = localMedia, root = ATTACH_DIR): Promise<string[]> {
  const dir = join(root, key.replace(/[^\w.\-]/g, "_"));
  const out: string[] = [];
  for (const p of paths) {
    const bytes = await fetchOne(p).catch(() => null);
    if (!bytes) { console.error(`attachment ${p}: download failed`); continue; }
    mkdirSync(dir, { recursive: true });
    const f = join(dir, safeName(basename(p)) || `file-${out.length + 1}`);
    writeFileSync(f, bytes);
    out.push(f);
  }
  return out;
}

/** The owner's text with the saved files listed for the agent (a message of files only gets a placeholder text). */
export function withAttachments(text: string, files: string[], missing = 0): string {
  if (!files.length && !missing) return text;
  const lines = files.map((f) => `- ${f}`);
  if (missing) lines.push(`- (${missing} more file(s) could not be downloaded)`);
  // pasted long text (.md/.txt) goes inline: the chat brain may have no file access on this host, and the text is the message
  const long = (f: string) => /\.(md|txt)$/i.test(f);
  const pasted = files.filter(long).map((f) => {
    let body = "";
    try { body = readFileSync(f, "utf8"); } catch { return ""; }
    if (body.length > PASTED_MAX) body = `${body.slice(0, PASTED_MAX)}\n…(truncated, full text in ${f})`;
    return `\n\n--- pasted text (${basename(f)}) ---\n${body.trim()}\n--- end of pasted text ---`;
  }).join("");
  // of any other text file (a table, a log, code) the first lines, enough to tell what it is
  const starts = files.filter((f) => !long(f)).map((f) => {
    const start = textStart(f);
    return start ? `\n\n--- start of ${basename(f)} ---\n${start}\n--- the rest is in the file ---` : "";
  }).join("");
  return `${text.trim() || (pasted ? "(the owner pasted a long text, below)" : "(see the attached files)")}${pasted}\n\nAttached files from the owner (absolute paths; open them to see what is in them; a .md or .txt is a long text, already included above):\n${lines.join("\n")}${starts}`;
}
const PASTED_MAX = 60_000;
/** The first 1,500 characters of a text file; "" for anything else (an image, a PDF, an archive). */
function textStart(f: string): string {
  try {
    const head = readFileSync(f).subarray(0, 6000);
    if (!head.length || head.includes(0)) return "";
    // cut inside a character, the last one is dropped; any other broken byte means it is no text
    const s = new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
    return /[\x01-\x08\x0e-\x1f]/.test(s) ? "" : s.slice(0, 1500).trim();
  } catch { return ""; }
}

/** A saved attachment as any machine's text names it: <home>/.zeno/attachments/<message>/<media id>, or with a drive and
 *  "\" as Windows writes it (where a folder of the home may have spaces). The name ends at its extension, so words written
 *  right after it ("…报价.pdf里的") are no part of it. */
const ATTACHMENT = /(?<![\p{L}\p{N}_.\-\/\\~])(?:~|(?:\/[\p{L}\p{M}\p{N}_.\-]+)+|[A-Za-z]:(?:[\\/][^\\/:*?"<>|\n]+)+?)[\\/]\.(?:zeno|agent-hub)[\\/]attachments[\\/]([\w\-][\w.\-]*)[\\/]([\p{L}\p{N}_][\p{L}\p{M}\p{N}_.\-]*\.[A-Za-z0-9]+|\w(?:[\w\-]*\w)?)(?![\w.\-]*[\\/])/gu;

/** A task's text for the agent on this machine. The owner's attachments are saved on the primary, so the ones missing here
 *  are downloaded, and their paths become this machine's. One that cannot be had is said in the text; it never stops the task.
 *  Only for the prompt: the task file keeps the paths as written, since another machine may run it next. */
export async function localAttachments(text: string, fetchOne: FetchAttachment, root = ATTACH_DIR): Promise<string> {
  const files = new Map<string, Promise<boolean>>(); // by local path: is it here now?
  const local = (key: string, name: string) => join(root, key, name);
  for (const [, key, name] of text.matchAll(ATTACHMENT)) {
    const f = local(key, name), media = `/media/${name}`;
    if (files.has(f) || !ownerAttachments([media])) continue;
    files.set(f, existsSync(f) ? Promise.resolve(true) : saveAttachments(key, [media], fetchOne, root).then((saved) => saved.length > 0, () => false));
  }
  const here = new Map(await Promise.all([...files].map(async ([f, saved]) => [f, await saved] as const)));
  return text.replace(ATTACHMENT, (path, key, name) => {
    const f = local(key, name);
    if (!here.has(f)) return path;
    return here.get(f) ? f : `${path} (could not be downloaded to this machine: say so, never guess what it shows)`;
  });
}

/** Messages of one page (or of the chat) keep their order: what is written after one with files waits until those are saved. */
const arriving = turnsByKey();

/** What a message says to a card, named in it or replied to. `answers`: it is that card's answer, and not words for the chat.
 *  `typed`: the owner's words without the paths of their files, which a sign-in goes by. */
function toCard(text: string, reply_to?: string, typed = text) {
  const m = text.match(ID);
  const id = m?.[1] ?? (reply_to && /^[DLP]-[A-Z]?\d{4}$/.test(reply_to) ? reply_to : null);
  const said = (typed.match(ID)?.[2] ?? typed).trim(), toLogin = !!id?.startsWith("L-") && (!ownerTask || !!loginReply(said) || maybeCode(said));
  const answer = toLogin ? said : (m ? m[2]! : text).trim();
  // a proposals card takes the numbers of its items, all or none; words ("just the docs one", "all but 2") go to the brain, which sees the items
  const batch = id?.startsWith("P-") ? P("decisions", "open", `${id}.md`) : "";
  // a sign-in takes the code, "done" or "cancel"; a question about it is for the chat, and the sign-in goes on. What may be a code goes to
  // no AI: the sign-in says what it waits for
  const words = !!ownerTask && (id?.startsWith("L-") ? !toLogin : !!batch && !isPick(answer, existsSync(batch) ? (readDoc(batch).meta.items ?? "").split(",").length : undefined));
  return { id, answer, words, answers: id && !words && !wordsToAnsweredCard(id, answer) ? id : null };
}

/** Whether the owner typed a message in the app: the main chat gives it a `client_id`, a task's or a PR's page says `thread`. An MCP
 *  client can give neither: `send_message` takes a text and what it replies to (cloud/src/mcp.ts `act`). */
export const typedInApp = (e: { client_id?: string; thread?: boolean }): boolean => !!e.client_id || e.thread === true;

/** `typed`: the owner wrote it in the app. An outside program says things in their name too (MCP `send_message`), and its words fetch
 *  nothing (public-code.ts). */
export async function handleOwnerMessage(
  text: string, reply_to?: string, noAmend = false,
  att: { settled?: string[]; paths?: string[]; key?: string; fetch?: FetchAttachment; sentAt?: string; thread?: boolean; channel?: string; ask?: Ask; now?: boolean; act?: boolean; typed?: boolean; added?: string } = {},
) {
  const typed = text, own = att.typed ? { own: text } : {}; // before a file or a pasted text joins it
  const paths = att.paths ?? [], page = reply_to ?? "";
  if (paths.length || arriving.busy(page)) {
    const files = await arriving(page, async () => (paths.length ? saveAttachments(att.key ?? crypto.randomUUID(), paths, att.fetch) : []));
    if (paths.length) text = withAttachments(text, files, paths.length - files.length);
  }
  const { id, answer, words, answers } = toCard(text, reply_to, typed);
  // a reply to an agent's message about a task (or a message on its page): it goes to that task, whatever came just before
  const replyTask = !id && reply_to && /^T-[A-Z]?\d{4,}$/.test(reply_to) ? reply_to : undefined;
  const settled = att.settled ? { settled: att.settled } : {};
  if (answers) {
    enqueue({ id: answers, answer, source: "chat" });
    if (answers.startsWith("D-")) lastAnswer = { id: answers, at: Date.now() };
  } else if (ownerTask && id?.startsWith("D-") && !words) {
    // words to a card that is already answered (a reply on an old card, or "D-0001 <sentence>"): not an answer, a new
    // message about that card's work. As an answer it was dropped ("already answered"), and the owner's request with it.
    await ownerTask(answer, { reply: id, sentAt: att.sentAt, ...settled, ...(att.channel ? { channel: att.channel } : {}), ...(att.key ? { id: att.key } : {}) });
  } else if (ownerTask) {
    // everything else goes to the chat brain: it answers, looks things up, and creates or adjusts work through the tools
    const answered = !words && !noAmend && !replyTask && lastAnswer && Date.now() - lastAnswer.at < AMEND_MS ? lastAnswer.id : undefined;
    await ownerTask(words ? `${id} ${answer}` : text, { reply: replyTask, answered, sentAt: att.sentAt, ...settled, thread: !!(att.thread && replyTask), ...(att.channel ? { channel: att.channel } : {}), ...(att.ask && !id && !replyTask ? { ask: att.ask } : {}), ...(att.now && replyTask ? { now: true } : {}),
      ...(att.act && replyTask ? { act: true } : {}), ...(att.paths?.length ? { files: true } : {}), ...(att.key ? { id: att.key } : {}), ...(att.added ? { added: att.added } : {}), ...own });
  }
}

/** Nothing came of an owner's message: they are told where they wrote it, and its wait ends there (`re`, its event). */
export function sayUnhandled(err: unknown, m: { ref?: string; thread?: boolean; channel?: string; re?: string }) {
  console.error(`owner message${m.ref ? ` (${m.ref})` : ""}: ${err}`);
  appendEvent({ from: "hub", kind: "notice", assistant: true, failed: true, ...m,
    text: L("Something went wrong while handling this message, so it may not have taken effect. Send it again if it is still needed.", "处理这条消息时出了错，可能没有生效。需要的话请再发一次。") });
}

/** The chat takes one message at a time, in the order they came. */
const inTurn = turnsByKey();
let leaving = false;
/** The daemon is about to exit: the chat begins no other message (the next daemon does, see cloud.ts). */
export const holdChat = (hold = true) => { leaving = hold; };
/** For each message the chat is not done with: what the owner has pressed since (tools.ts `ToolStore.settled`). */
const since = new Set<string[]>();
function ownerPressed(...what: string[]) { for (const settled of since) settled.push(...what); }
/** Where an owner message was written, for what is said about it. */
export const placeOf = (reply_to: string | undefined, { thread, channel, key }: { thread?: boolean; channel?: string; key?: string }) => ({
  ...(/^T-/.test(reply_to ?? "") ? { ref: reply_to, ...(thread ? { thread: true } : {}) } : {}), ...(channel ? { channel } : {}), ...(key ? { re: key } : {}) });

/** `handleOwnerMessage` for a message that just came in: it ends in something the owner sees, whatever fails on the way. Until
 *  then a failure was only in the daemon's log, and the page went on waiting for an answer that would never come.
 *  A message to the chat waits for its turn; the answer to a card and a message on a task's page do not. `begins`: it is taken up. */
export function ownerSaid(text: string, reply_to?: string, { begins, settled = [], ...att }: Parameters<typeof handleOwnerMessage>[3] & { begins?: () => void } = {}): Promise<void> {
  let card: string | null = null;
  try { card = toCard(text, reply_to).answers; } catch {} // a card nobody can read: handling the message fails on it too, and says so
  const handle = async () => {
    if (leaving && !card) return; // the answer to a card is on disk at once
    begins?.();
    await track(handleOwnerMessage(text, reply_to, false, { ...att, settled }).catch((err) => sayUnhandled(err, placeOf(reply_to, att))));
  };
  if (card) ownerPressed(card);
  if (card) return handle();
  since.add(settled);
  return (att.thread ? handle() : inTurn("chat", handle)).finally(() => { if (!leaving) since.delete(settled); }); // one left for the next daemon still hears of a cancel
}

/** The card was answered already and `text` is more than that answer again (a bare letter, the same words, 忽略):
 *  the owner is saying something new, which must reach the brain instead of being ignored as a duplicate answer. */
export function wordsToAnsweredCard(id: string, text: string): boolean {
  if (!id.startsWith("D-") || existsSync(P("decisions", "open", `${id}.md`))) return false;
  const closed = P("decisions", "closed", `${id}.md`);
  if (!existsSync(closed)) return false; // unknown here (not synced yet): the tick decides
  const t = text.trim(), was = String(readDoc(closed).meta.answer ?? "").trim();
  return !!t && !/^[A-Za-z]$/.test(t) && t !== "忽略" && t.toLowerCase() !== was.toLowerCase();
}

export const setOwnerTask = (fn: OwnerTask) => { ownerTask = fn; };

// ---------------------------------------------------------------- read-only rules & memory (mirrors the Worker's /api/files/list|read)
export function listDataFiles(prefix: string, root = DATA) {
  if (prefix && !prefix.endsWith("/")) prefix += "/";
  if (!readable(prefix)) return null;
  const out: { path: string; size: number; updated: string; version: number }[] = [];
  const walk = (rel: string) => {
    let names: string[] = [];
    try { names = readdirSync(join(root, rel)).sort(); } catch { return; }
    for (const n of names) {
      if (n.startsWith(".")) continue;
      const r = rel + n, st = statSync(join(root, r));
      if (st.isDirectory()) walk(r + "/");
      else if (out.length < 2000) out.push({ path: r, size: st.size, updated: st.mtime.toISOString(), version: 0 });
    }
  };
  walk(prefix);
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}
/** The owner's own edit of a rule, a memory or a member (null content removes it), as the Worker's /api/files/write. */
export function writeDataFile(b: any, root = DATA): { status: number; data: Record<string, unknown> } {
  const w = ownerWrite(b);
  if ("error" in w) return { status: 400, data: w };
  const f = join(root, w.path), was = existsSync(f) ? readFileSync(f, "utf8") : null;
  if (w.was !== undefined && w.was !== was) return { status: 409, data: { error: "changed meanwhile", content: was } };
  if (w.content !== null) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, w.content); }
  else for (const p of memberFiles(w.path)) rmSync(join(root, p), { recursive: true, force: true });
  return { status: 200, data: { ok: true, path: w.path } };
}
export function readDataFile(path: string, root = DATA) {
  if (!validPath(path) || !readable(path)) return null;
  try {
    const st = statSync(join(root, path));
    if (!st.isFile()) return undefined;
    return { path, content: readFileSync(join(root, path), "utf8"), size: st.size, updated: st.mtime.toISOString(), version: 0 };
  } catch { return undefined; }
}

/** What the owner wrote about a pull request lately, by the message's id. */
const prSaid = new Map<string, ReturnType<typeof dispatchPrAction>>();
export function startServer(cfg: Cfg, onOwnerTask: OwnerTask) {
  if (process.env.NODE_ENV !== "test") void ensureWebClient(); // served as soon as it lands
  const s = cfg.server ?? {};
  if (s.enabled === false) return;
  if (!s.token) { console.error("server: set [server].token in config.local.toml to enable the chat API"); return; }
  ownerTask = onOwnerTask;
  const auth = (req: Request) => {
    const h = req.headers.get("authorization") ?? "";
    const q = new URL(req.url).searchParams.get("token");
    const t = h.startsWith("Bearer ") ? h.slice(7) : q ?? "";
    const want = new TextEncoder().encode(String(s.token)), got = new TextEncoder().encode(t);
    return got.length === want.length && timingSafeEqual(got, want);
  };
  const json = (d: unknown, status = 200) => Response.json(d, { status });

  const server = Bun.serve<{ status?: boolean }>({
    hostname: s.host ?? "0.0.0.0",
    port: s.port ?? 8787,
    async fetch(req, srv) {
      const url = new URL(req.url);
      // The NSH client's web package (from the latest release, or `scripts/build-web.sh`) when present; else backend/web/index.html.
      if (existsSync(join(NSH_WEB, "index.html")) && !url.pathname.startsWith("/api/") && !url.pathname.startsWith("/media/")) {
        const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
        const f = join(NSH_WEB, rel);
        if (!rel.includes("..") && existsSync(f) && statSync(f).isFile()) return new Response(Bun.file(f));
      }
      if (url.pathname === "/" || url.pathname === "/index.html")
        return new Response(Bun.file(join(import.meta.dir, "..", "web", "index.html")));
      if (url.pathname === "/manifest.webmanifest")
        return new Response(Bun.file(join(import.meta.dir, "..", "web", "manifest.webmanifest")));
      if (!auth(req)) return json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/stream" && srv.upgrade(req, { data: { status: url.searchParams.get("v") === "2" } })) return undefined as unknown as Response;
      if (url.pathname.startsWith("/media/")) {
        const f = join(MEDIA, basename(decodeURIComponent(url.pathname)));
        if (!existsSync(f)) return json({ error: "not found" }, 404);
        const file = Bun.file(f);
        return mediaResponse(req, file, file.type, basename(f));
      }
      if (url.pathname === "/api/feed") return json({ events: feed(url.searchParams.get("since") ?? undefined) });
      if (url.pathname === "/api/feed/search") return json(searchStep(said(url.searchParams.get("before") ?? ""), url.searchParams.get("q") ?? ""));
      if (url.pathname === "/api/status") {
        const account = String(loadConfig().email?.to ?? "").split(",")[0].trim();
        return json({ ...status(), ...(account ? { account } : {}) });
      }
      if (url.pathname === "/api/prs" && req.method === "GET") return json(getPrSnapshot());
      if (url.pathname === "/api/prs/refresh" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as { force?: boolean; repo?: string };
        return json(await refreshPrSnapshot(loadConfig(), { force: b.force === true, repo: typeof b.repo === "string" ? b.repo : undefined }));
      }
      if (url.pathname === "/api/prs/detail" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as { repo?: string; number?: number };
        const item = await hydratePrDetail(loadConfig(), String(b.repo ?? ""), Number(b.number));
        return item ? json({ ok: true, item }) : json({ error: "PR not found" }, 404);
      }
      if (url.pathname === "/api/prs/merge" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as any;
        const r = await ownerMergePr(loadConfig(), b);
        if (r.ok) pushStatus(true);
        return r.ok ? json(r) : json(r, 400);
      }
      if (url.pathname === "/api/prs/title" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as any;
        const r = await ownerEditPrTitle(loadConfig(), b);
        if (r.ok) pushStatus(true);
        return r.ok ? json(r) : json(r, 400);
      }
      if (url.pathname === "/api/prs/override" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as any;
        const r = await ownerOverridePr(loadConfig(), b);
        if (r.ok) pushStatus(true);
        return r.ok ? json(r) : json(r, 400);
      }
      if (url.pathname === "/api/prs/action" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as any;
        // what the owner writes there has an id, as a message has: sent once more after a lost reply, it is the same one
        const id = b.action === "custom" && typeof b.client_id === "string" ? b.client_id : "";
        const going = prSaid.get(id) ?? dispatchPrAction(loadConfig(), b);
        if (id) { prSaid.set(id, going); if (prSaid.size > 20) prSaid.delete(prSaid.keys().next().value!); }
        const r = await going.catch((e: unknown) => { prSaid.delete(id); throw e; });
        if (r.ok) pushStatus(true); else prSaid.delete(id);
        return r.ok ? json(r) : json(r, 400);
      }
      if (url.pathname === "/api/files/list" && req.method === "GET") {
        const files = listDataFiles(url.searchParams.get("prefix") ?? "");
        return files ? json({ files }) : json({ error: "prefix not readable" }, 403);
      }
      if (url.pathname === "/api/files/write" && req.method === "POST") {
        const r = await locked(async () => { const r = writeDataFile(await req.json().catch(() => null)); if (r.status === 200) await _commitPush(`owner edited ${r.data.path}`); return r; });
        return json(r.data, r.status);
      }
      if (url.pathname === "/api/files/read" && req.method === "GET") {
        const f = readDataFile(url.searchParams.get("path") ?? "");
        return f ? json(f) : f === null ? json({ error: "path not readable" }, 403) : json({ error: "not found" }, 404);
      }
      if (url.pathname === "/api/secrets" && req.method === "GET") return json({ secrets: localSecretList() });
      if (url.pathname === "/api/secrets" && req.method === "PUT") {
        const b = (await req.json().catch(() => ({}))) as { name?: unknown; value?: unknown };
        const r = await localSecretPut(loadConfig(), b.name, b.value);
        return "error" in r ? json(r, 400) : json(r);
      }
      if (url.pathname === "/api/secrets/reveal" && req.method === "POST") {
        const r = await localSecretReveal(loadConfig(), ((await req.json().catch(() => ({}))) as { names?: unknown }).names);
        return "error" in r ? json(r, 400) : Response.json(r, { headers: { "Cache-Control": "no-store" } });
      }
      if (url.pathname === "/api/settings" && req.method === "GET") return json(settingsView());
      if (url.pathname === "/api/settings" && req.method === "PUT") return json(await saveSettings((await req.json()) as Record<string, unknown>));
      if (url.pathname === "/api/tasks" && req.method === "GET") {
        return json(taskHistory(taskStore(), pageAsked(url.searchParams)));
      }
      if (url.pathname === "/api/tasks/get" && req.method === "GET") {
        const t = taskInfo(taskStore(), url.searchParams.get("id") ?? "");
        if (!t) return json({ error: "not found" }, 404);
        const refs = new Set([t.id, ...t.decisions]);
        return json({ ...t, events: feed("", 2000).filter((e) => e.ref && refs.has(e.ref)) });
      }
      if (url.pathname === "/api/tasks/cancel" && req.method === "POST") {
        const { id, done } = (await req.json().catch(() => ({}))) as { id?: string; done?: boolean };
        if (!id || !/^T-[\w]*\d{4}$/.test(id)) return json({ error: "id required" }, 400);
        return json({ ok: true, result: await ownerCancels(id, done === true) });
      }
      if (url.pathname === "/api/tasks/act" && req.method === "POST") { // pause, resume, retry, reassign, reprioritise
        const { tool, ...args } = (await req.json().catch(() => ({}))) as { tool?: unknown };
        if (typeof tool !== "string" || !TASK_ACTS.includes(tool)) return json({ error: "unknown action" }, 400);
        const r = (await applyOp({ tool, ...args })) as { ok?: boolean; error?: string; data?: { ok?: boolean; error?: string } } | null;
        const error = !r ? "not available" : r.ok === false ? r.error : r.data?.ok === false ? r.data.error : "";
        return error ? json({ error }, 400) : json({ ok: true });
      }
      if (url.pathname === "/api/channels" && req.method === "GET") return json(channelsView(taskStore()));
      if (url.pathname === "/api/channels/feed" && req.method === "GET") {
        const c = channelsView(taskStore()).channels.find((c) => c.slug === url.searchParams.get("slug"));
        return c ? json({ events: channelDigest(feed("", 5000), c.refs ?? [], c.slug) }) : json({ error: "not found" }, 404);
      }
      if (url.pathname === "/api/channels" && req.method === "POST") {
        const { slug, ...patch } = (await req.json().catch(() => ({}))) as { slug?: string; name?: unknown; goal?: unknown; archived?: unknown };
        const r = await locked(async () => { const r = updateChannel(String(slug ?? ""), patch); if (typeof r !== "string") await _commitPush(`channel ${slug}`); return r; });
        return typeof r === "string" ? json({ error: r }, 404) : json({ ok: true, channel: r });
      }
      if (url.pathname === "/api/briefing/feedback" && req.method === "POST") {
        const { agent, useful } = (await req.json().catch(() => ({}))) as { agent?: unknown; useful?: unknown };
        if (typeof agent !== "string" || typeof useful !== "boolean") return json({ error: "agent and useful required" }, 400);
        await locked(async () => { briefFeedback(agent, useful); await _commitPush(`briefing feedback ${agent}`); });
        return json({ ok: true });
      }
      if (url.pathname === "/api/fleet/update" && req.method === "POST") return json({ ok: true, result: await updateFleet() });
      if (url.pathname === "/api/slack/check" && req.method === "POST") return json({ ok: true, check: await checkSlack(loadConfig()) });
      if (url.pathname === "/api/fleet/auth" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as { host?: unknown; cli?: unknown; mode?: unknown };
        const r = await setHostAuth(b.host, b.cli, b.mode);
        return r === "ok" ? json({ ok: true }) : json({ error: r }, 400);
      }
      if (url.pathname === "/api/media" && req.method === "POST") {
        const f = (await req.formData()).get("file") as File | null;
        if (!f) return json({ error: "file required" }, 400);
        mkdirSync(MEDIA, { recursive: true });
        const name = `${Date.now()}-${safeName(f.name) || "file"}`;
        await Bun.write(join(MEDIA, name), f);
        return json({ url: `/media/${name}` });
      }
      if (url.pathname === "/api/uploads" && req.method === "POST") { // the owner's files for a message
        const f = (await req.formData().catch(() => null))?.get("file") as File | null;
        if (!f || typeof f === "string") return json({ error: "file required" }, 400);
        const bytes = new Uint8Array(await f.arrayBuffer());
        const bad = uploadProblem(f.size);
        if (bad) return json({ error: bad.error }, bad.status);
        mkdirSync(MEDIA, { recursive: true });
        const name = uploadId(f.name);
        await Bun.write(join(MEDIA, name), bytes);
        return json({ url: `/media/${name}` });
      }
      if (url.pathname === "/api/uploads/part" && req.method === "POST") { // the same in parts, in order; one may come again when its answer got lost
        const bytes = new Uint8Array(await req.arrayBuffer());
        const part = uploadPart(url.searchParams, bytes.length);
        if ("error" in part) return json({ error: part.error }, part.status);
        mkdirSync(MEDIA, { recursive: true });
        const file = join(MEDIA, part.id), at = part.n * UPLOAD_PART;
        if (at && (!existsSync(file) || statSync(file).size < at)) return json({ error: "upload not found" }, 409);
        const fd = openSync(file, at ? "r+" : "w");
        try { for (let done = 0; done < bytes.length; ) done += writeSync(fd, bytes, done, bytes.length - done, at + done); } finally { closeSync(fd); }
        return json({ url: `/media/${part.id}` });
      }
      if (url.pathname === "/api/events" && req.method === "POST") {
        const e = await req.json() as Event;
        // sent again by a machine that never saw the answer, as in the Worker
        return json(e.id && feed("", 5000).some((x) => x.id === e.id) ? { duplicate: true } : appendEvent(e));
      }
      if (url.pathname === "/api/messages" && req.method === "POST") {
        const { text = "", reply_to, attachments, thread: inThread, client_id, channel: inChannel, act: inAct } = (await req.json()) as { act?: unknown; text?: string; reply_to?: string; attachments?: unknown; thread?: unknown; client_id?: unknown; channel?: unknown };
        const channel = typeof inChannel === "string" && inChannel ? channels().find((c) => c.slug === inChannel)?.slug : undefined;
        if (inChannel !== undefined && inChannel !== "" && !channel) return json({ error: "channel not found" }, 400);
        if (client_id !== undefined && (typeof client_id !== "string" || !/^[\w:-]{1,100}$/.test(client_id)))
          return json({ error: "bad client_id" }, 400);
        if (client_id) {
          const previous = feed("", Infinity).find((e) => e.kind === "owner" && e.client_id === client_id);
          if (previous) return json(previous);
        }
        const files = ownerAttachments(attachments);
        if (files === null) return json({ error: "bad attachments" }, 400);
        if (files.some((p) => !existsSync(join(MEDIA, basename(p))))) return json({ error: "attachment not found" }, 400);
        if (!text.trim() && !files.length) return json({ error: "text required" }, 400);
        const thread = inThread === true && /^T-/.test(reply_to ?? "");
        const ev = appendEvent({ from: "owner", kind: "owner", text, ref: reply_to, ...(client_id ? { client_id: client_id as string } : {}), ...(files.length ? { attachments: files } : {}), ...(thread ? { thread } : {}), ...(thread && inAct === true ? { act: true } : {}), ...(channel ? { channel } : {}) });
        const handled = ownerSaid(text, reply_to, { paths: files, key: ev.id, thread, channel: ev.channel, act: ev.act, typed: typedInApp(ev) });
        // a discussion answers in its own time: the message itself is in at once
        if (!thread) await handled;
        return json(ev);
      }
      return json({ error: "not found" }, 404);
    },
    websocket: {
      open(ws) {
        sockets.add(ws);
        if (!ws.data?.status) return;
        pushStatus(true); // the dashboard as of now (even unchanged), then on every change while this client watches
        if (getPrSnapshot().updatedAt) try { ws.send(JSON.stringify({ $prs: getPrSnapshot() })); } catch {}
        statusTimer ??= setInterval(pushStatus, STATUS_PUSH_MS);
      },
      close(ws) { sockets.delete(ws); pushStatus(); }, // the last watcher leaving also stops the timer
      message(ws, m) { if (m === "ping") ws.send("pong"); }, // the app's heartbeat (the cloud hub auto-answers it)
    },
  });
  console.log(`hub server on http://${server.hostname}:${server.port}  (phone: tailscale serve --bg ${server.port})`);
  return server;
}

export const hostLabel = (cfg: Cfg) => hostName(cfg);
