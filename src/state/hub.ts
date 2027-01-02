// zeno: the server's shapes and the pure logic of the timeline (no UI, no I/O), shared by App.tsx and the tests.
import type { Stall } from "./queue";
import type { QuotaWindow } from "./quota";
import { L, plainFields } from "./i18n";
import { isWaiting } from "./badge";
import { clockIn, parseEvery, type RoutineSkip, type Schedule, utcOffset, validClock, WEEKDAYS, zoneName } from "./schedule";

export type Kind = "notice" | "decision" | "menu" | "proposals" | "login" | "owner" | "system";

export type HubEvent = {
  id: string;
  client_id?: string;
  ts: string;
  from: string;
  kind: Kind;
  text: string;
  ref?: string;
  priority?: string;
  /** Said inside a task's own conversation: on the task page, not in the main channel. */
  thread?: boolean;
  /** Said in a channel (its slug): shown there only, never in the main chat. */
  channel?: string;
  options?: string[];
  attachments?: string[];
  /** Why the card `ref` was withdrawn: nothing is left to answer (the hub's decisions.tellWithdrawn). */
  withdrawn?: string;
  /** Said by the chat assistant to the owner: a message like any other, not one of the hub's own grey lines. */
  assistant?: boolean;
  /** The owner's message: who they chose to do it, and how. */
  ask?: Ask;
  /** The task the assistant just made from the owner's message: drawn as a card that opens it. */
  task?: { id: string; title: string; agent: string };
  /** The owner's message this answers (its id). */
  re?: string;
  /** On what the chat assistant says or makes in the main chat (or a channel): the owner's message it comes from. Not `re`, which
   *  ends a discussion's "thinking" mark: one message may bring a word, a task and a discussion that is still being thought about. */
  answers?: string;
  /** With an answer in a discussion: what the team could do about it. Sent back with `act`, it is done. */
  proposal?: string;
  /** The owner's message is an agreed order, not something to talk about. */
  act?: boolean;
  /** An answer is being prepared; the event with the same `re` replaces it. */
  thinking?: boolean;
  /** The message `re` could not be handled: it can be sent again. */
  failed?: boolean;
};

export type HostInfo = {
  host: string;
  caps: string[];
  /** The fleet's primary: it runs the server, routines and the judge. */
  primary?: boolean;
  /** Why it starts none of the queued work (queue.ts), and whether it takes work at all. */
  stall?: Stall;
  worker_disabled?: boolean;
  seen?: string;
  busy?: number;
  stats?: { loadRatio?: number; load1?: number; cores?: number; memFreePct?: number; diskFreeGB?: number; diskFreePct?: number; [k: string]: unknown };
  os?: string;
  arch?: string;
  /** Its private IPv4 address on the local network, when the machine found one. */
  lan?: string;
  clis?: string[];
  accounts?: { cli: string; name: string; label?: string; state: "ok" | "cooldown" | "login" | "off"; until?: string; model?: string;
    /** How it signs in, as whom (email or API host, never a secret), the owner's pinned mode, and whether the next run uses it. */
    auth?: "oauth" | "api"; identity?: string; mode?: "auto" | "oauth" | "api"; active?: boolean;
    /** How much of its subscription is used, as its CLI last said (quota.ts). */
    quota?: QuotaWindow[] }[];
  running?: { id: string; title: string; agent: string; started?: string; activity?: Activity }[];
  recent?: { id: string; title: string; state?: string; finished?: string }[];
  /** The code the machine runs: its git commit, and that commit on GitHub. */
  rev?: string;
  rev_url?: string;
  /** Its progress on the owner's latest "update every machine". */
  update?: { at: string; ts: string; state: string; detail?: string; from?: string };
};

/** A running agent's latest sign of life, and (Claude) the step it took. */
export type Activity = { at: string; step?: string; steps?: number; model?: string;
  /** The agent's to-do list for the run, in order. */
  plan?: { text: string; state: "done" | "active" | "todo" }[] };

/** "最近：Bash: gh pr checks 814，2 分钟前"; quiet for 10+ minutes reads as such (the fleet stops it at 20 and runs it again). */
export function activityLine(a: Activity | undefined, now = Date.now()): { text: string; quiet: boolean } | null {
  if (!a?.at) return null;
  const min = Math.max(0, Math.floor((now - Date.parse(a.at)) / 60_000));
  const when = min < 1 ? L("just now", "刚刚") : L(`${min} min ago`, `${min} 分钟前`);
  if (min >= 10) return { text: L(`Quiet for ${min} min${a.step ? `, last step: ${plainFields(a.step)}` : ""}; after 20 min it is stopped and run again`, `已经 ${min} 分钟没有动静${a.step ? `，最后一步：${plainFields(a.step)}` : ""}；20 分钟没动静会自动中止并接着跑`), quiet: true };
  return { text: a.step ? L(`Latest: ${plainFields(a.step)}, ${when}`, `最近：${plainFields(a.step)}，${when}`) : L(`Output ${when}`, `最近有输出，${when}`), quiet: false };
}

export type TaskInfo = {
  id: string; title: string; agent: string; host?: string; state?: string;
  /** state "nohost": what the task needs that no online machine has ("os:windows"). */
  needs?: string;
  started?: string; created?: string; finished?: string; updated?: string; attempt?: string; decision?: string; cli?: string; model?: string; effort?: string; priority?: string;
  request?: string;
  /** history rows: the latest run's summary, one line. */
  summary?: string;
  /** state "active": its agent's latest sign of life. */
  activity?: Activity;
  runs?: { ts: string; host: string; cli: string; status: string; summary: string }[];
  steps?: { day?: string; time?: string; host?: string; kind?: string; text: string }[];
  /** The pull requests it worked on ("owner/repo#12"). */
  prs?: string[];
  /** What was discussed about it, from its file: the feed only holds the newest messages. */
  discussions?: { ts: string; question?: string; answer?: string; proposal?: string; decision?: string }[];
};

const ATTACHED = /\n*Attached (?:images|files) from the owner \(absolute paths[^\n]*\n((?:- [^\n]*(?:\n|$))+)/;

/**
 * A task request made from a chat message lists the owner's files as host paths for the agent (server `withAttachments`).
 * The app cannot open those: it drops the list, and the first lines of a file quoted after it, from the text and shows the
 * files from the server's media instead, which keeps the same file names.
 */
export function requestAttachments(request: string): { text: string; attachments: string[] } {
  request = request.replace(/\n*--- start of [\s\S]*?(?:--- the rest is in the file ---|$)/g, "");
  const m = request.match(ATTACHED);
  if (!m) return { text: request, attachments: [] };
  const attachments = m[1].split("\n").map((l) => l.replace(/^- /, "").trim())
    .filter((l) => /^(?:\/|[A-Za-z]:[\\/])/.test(l)) // the primary may run on Windows
    .map((l) => `/media/${l.replace(/^.*[\\/]/, "")}`);
  return { text: request.replace(m[0], m.index! + m[0].length < request.length ? "\n\n" : "").trim(), attachments };
}

/** A task is one chronological conversation, including results missing from the live feed. */
export function taskConversation(task: TaskInfo, events: HubEvent[]): HubEvent[] {
  const all = [...events];
  const same = (text: string) => all.some((e) => e.text.trim() === text.trim());
  // The notice that reported a run repeats its summary, with the task title on the line before it and
  // "Waiting on"/"等待: …" after it when the run parked; compare inside the event text too, or the result shows twice.
  const shown = (text: string) => { const s = text.trim(); return !!s && (same(s) || all.some((e) => e.text.includes(s))); };
  // what the owner typed on a pull request reaches the agent with the PR's address above it
  const request = task.request?.replace(/^Owner instruction for https:\/\/\S+ \([^)\n]*\):\n\n/, "");
  if (request && !same(request) && !same(task.request!)) {
    const { text, attachments } = requestAttachments(request);
    all.push({
      id: `request:${task.id}`, ts: task.created ?? task.started ?? events[0]?.ts ?? "1970-01-01T00:00:00Z",
      from: "owner", kind: "owner", ref: task.id, text, ...(attachments.length ? { attachments } : {}),
    });
  }
  for (const [i, run] of (task.runs ?? []).entries()) {
    if (!run.summary || shown(run.summary)) continue;
    all.push({ id: `run:${task.id}:${i}:${run.ts}`, ts: run.ts, from: `${task.agent}@${run.host}`,
      kind: "notice", ref: task.id, text: run.summary });
  }
  for (const [i, d] of (task.discussions ?? []).entries()) {
    const asked = d.question ?? d.decision, at = Date.parse(d.ts);
    const line = (key: string, text: string, e: Partial<HubEvent>, offset = 0) => {
      if (same(text)) return;
      all.push({ id: `talk:${task.id}:${i}:${key}`, ts: new Date(at + offset).toISOString(), from: "hub", kind: "notice", ref: task.id, thread: true, text, ...e });
    };
    if (asked) line("q", asked, { from: "owner", kind: "owner", ...(d.decision ? { act: true } : {}) }, -1);
    if (d.answer) line("a", d.answer, { re: `talk:${task.id}:${i}:q`, ...(d.proposal ? { proposal: d.proposal } : {}) });
  }
  return all.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

export type Status = {
  /** Names an app cannot know: those the owner gave, and those of members that are not built in. */
  names?: Record<string, string>;
  channels_revision?: string;
  /** The email this device is signed in with. Only in the answer to GET /api/status, not in what the hub pushes. */
  account?: string;
  /** From the cloud: when it last heard from a machine (ms). */
  hub?: { seen?: number };
  tasks: Record<"proposed" | "inbox" | "active" | "blocked" | "failed" | "done", number>;
  active: TaskInfo[];
  recent?: TaskInfo[];
  decisions: { id: string; kind: string; question?: string; held: boolean; task?: string }[];
  hosts: HostInfo[];
  /** The owner's latest "update every machine" request. */
  update?: { at: string };
};

/** An item id the owner answers: decisions, proposals (lists to approve) and logins. */
export const ITEM_ID = /^[DLP]-[A-Z]?\d{4}$/;
const LEADING_ID = /^\s*([DLP]-[A-Z]?\d{4})\b/;

/** Events that ask the owner something, shown as a card with buttons. */
export function isAsk(e: HubEvent): boolean {
  return !!e.ref && ITEM_ID.test(e.ref) && ["decision", "menu", "proposals", "login"].includes(e.kind);
}

/** The one-tap answers of an ask: numbers (and all / none) for menus and proposals, letters for decisions. */
export function choicesOf(e: HubEvent): string[] {
  const o = e.options ?? [];
  if (e.kind === "menu" || e.kind === "proposals") {
    const nums = o.map((x) => (x.match(/^\s*(\d+|all|none)\b/i) ?? [])[1]).filter((x): x is string => !!x);
    const rank = (x: string) => (/^\d+$/.test(x) ? 0 : x.toLowerCase() === "all" ? 1 : 2);
    return [...new Set(nums.map((x) => (/^\d+$/.test(x) ? x : x.toLowerCase())))].sort((a, b) => rank(a) - rank(b));
  }
  return [...new Set(o.map((x) => (x.match(/^\s*([A-Z])\s*[:：.]/) ?? [])[1]).filter((x): x is string => !!x))];
}

/** The option the team recommends ("Recommended: B" or "建议：B" in the text), if any. */
export function recommended(e: HubEvent): string | null {
  const m = (e.text ?? "").match(/(?:建议：|Recommended: )\*?([^*\s　]+)/);
  return m ? m[1].split(/[,，]/)[0] : null;
}

export const choiceLabel = (c: string) => (c === "all" ? L("All", "全部") : c === "none" ? L("None", "都不要") : c);

/** The ids with nothing left to answer: the owner answered them (from the owner's own messages), or the team withdrew them. Words to a
 *  proposals card settle it only once the hub's own list (`open`) has it no more: they may have been a question about it. A sign-in
 *  (L-0001) is never on that list: only the code, done or cancel settle it, and no longer once the hub says that it still waits. */
export function answeredIds(events: HubEvent[], open: readonly { id: string }[] | undefined): Set<string> {
  const lines = (ref: string) => { const card = events.find((e) => e.kind === "proposals" && e.ref === ref); return (card && choicesOf(card).filter((c) => /^\d/.test(c)).length) || undefined; };
  const bare = (text: string) => text.replace(/^\s*[DLP]-[A-Z]?\d{4}\b[\s:：,，-]*/, "").trim();
  // files go to the assistant with the words, as the hub does it
  const settles = (ref: string, e: HubEvent) => {
    const said = bare(e.text);
    if (ref.startsWith("L-")) return !!loginReply(said); // a picture next to the code changes nothing
    return !ref.startsWith("P-") || !open?.some((d) => d.id === ref) || (!e.attachments?.length && isPick(said, lines(ref)));
  };
  const done = new Set<string>(), gone = new Set<string>();
  // a sign-in's last reply, and the one that did not end it: the hub does not look at the same words a second time
  const last = new Map<string, string>(), idle = new Map<string, string>();
  for (const e of events) {
    if (e.withdrawn && e.ref) gone.add(e.ref);
    const waits = signInWaits(e);
    if (waits && last.has(waits)) { idle.set(waits, last.get(waits)!); done.delete(waits); }
    if (e.kind !== "owner") continue;
    for (const ref of new Set([e.ref, e.text.match(LEADING_ID)?.[1]])) {
      if (!ref || !settles(ref, e)) continue;
      const said = bare(e.text);
      if (ref.startsWith("L-")) last.set(ref, said);
      if (idle.get(ref) !== said) done.add(ref);
    }
  }
  return new Set([...done, ...gone]);
}

/** The sign-in the hub says still needs its code, after a reply without one (backend/src/accounts.ts `answerLogin`). One with a device
 *  code ends by itself: the owner has nothing left to do there. */
export const signInWaits = (e: Pick<HubEvent, "from" | "kind" | "text">): string | undefined =>
  isHub(e.from) && e.kind === "notice" ? e.text.match(/^(L-[A-Z]?\d{4}) (?:still waits for the code|还在等登录页)/)?.[1] : undefined;

/** The notice that withdrew a card, if it was. */
export const withdrawalOf = (events: HubEvent[], ref: string): HubEvent | undefined => events.find((e) => e.withdrawn && e.ref === ref);

import { isPick, loginReply } from "./answers";
export { answerOf } from "./answers";

export const TAGS = (): Partial<Record<Kind, string>> => ({ decision: L("Decide", "需要决定"), menu: L("Next", "下一步"), proposals: L("Approve", "待批准"), login: L("Login", "登录") });

export const isHub = (from: string) => /^hub/.test(from);
/** One of the hub's own lines (a machine is offline, a card was withdrawn): small and grey, for whoever looks for it. */
export const isHubLine = (e: Pick<HubEvent, "from" | "kind" | "assistant">) => isHub(e.from) && e.kind === "system" && !e.assistant;
export const displayName = (from: string) => from.replace(/@.*/, "");
export const initials = (from: string) => (from || "?").replace(/@.*/, "").slice(0, 2).toUpperCase();
/** "2.4 MB" */
export const fileSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const isVideo = (url: string) => /\.(mp4|webm|mov)(\?|$)/i.test(url);
/** A sound file: played inline in its message by an audio card, never handed to the image decoder or the browser. */
export const isAudio = (url: string) => /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac)(\?|$)/i.test(url);

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const timeOf = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** A moment with its date, e.g. "Dec 5 16:02" / "12 月 5 日 16:02"; the year only when it is not this year. */
export function dateTimeOf(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const mon = MONTHS[d.getMonth()], m = d.getMonth() + 1, day = d.getDate(), y = d.getFullYear();
  const date = y === now.getFullYear() ? L(`${mon} ${day}`, `${m} 月 ${day} 日`) : L(`${mon} ${day}, ${y}`, `${y} 年 ${m} 月 ${day} 日`);
  return `${date} ${timeOf(iso)}`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dayLabel(key: string, now = new Date()): string {
  if (key === dayKey(now.toISOString())) return L("Today", "今天");
  const y = new Date(now.getTime() - 86400000);
  if (key === dayKey(y.toISOString())) return L("Yesterday", "昨天");
  const [yy, mm, dd] = key.split("-").map(Number);
  const mon = MONTHS[mm - 1];
  return yy === now.getFullYear() ? L(`${mon} ${dd}`, `${mm} 月 ${dd} 日`) : L(`${mon} ${dd}, ${yy}`, `${yy} 年 ${mm} 月 ${dd} 日`);
}

/** Days as whole numbers, so the gap between two day keys is a subtraction. */
const dayNumber = (key: string) => { const [y, m, d] = key.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };

/** A run of days in a newest-first list: `newest` and `oldest` are day keys, equal for a single day. */
export type DayGroup<T> = { key: string; newest: string; oldest: string; items: T[] };

/**
 * Groups a newest-first list by day. A day with fewer than `min` items joins the
 * nearer of its neighbouring groups (by days apart; the newer one on a tie), so the
 * list isn't cut into many tiny sections.
 */
export function groupByDay<T>(items: T[], dateOf: (t: T) => string, min = 3): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const t of items) {
    const d = dateOf(t) ? dayKey(dateOf(t)) : "";
    const last = groups[groups.length - 1];
    if (last && last.oldest === d) last.items.push(t);
    else groups.push({ key: d, newest: d, oldest: d, items: [t] });
  }
  for (;;) {
    const i = groups.findIndex((g) => g.items.length < min);
    if (i < 0 || groups.length < 2) break;
    const gap = (a: string, b: string) => (a && b ? Math.abs(dayNumber(a) - dayNumber(b)) : Infinity);
    const before = i > 0 ? gap(groups[i - 1].oldest, groups[i].newest) : Infinity;
    const after = i < groups.length - 1 ? gap(groups[i].oldest, groups[i + 1].newest) : Infinity;
    const j = before <= after ? i - 1 : i; // merge groups[j] and groups[j + 1]
    const a = groups[j], b = groups[j + 1];
    groups.splice(j, 2, { key: `${a.newest}~${b.oldest}`, newest: a.newest, oldest: b.oldest, items: [...a.items, ...b.items] });
  }
  return groups;
}

/** The heading of a day group: one day, or a range like "Nov 8 – Nov 6". */
export function dayRangeLabel(newest: string, oldest: string, now = new Date()): string {
  if (!newest) return L("Unknown date", "未知日期");
  return newest === oldest || !oldest ? dayLabel(newest, now) : `${dayLabel(newest, now)} – ${dayLabel(oldest, now)}`;
}

/** The timeline's rows: the events with a separator before each new day. The hub's copy of a message this device sent keeps the row
 *  its local one had: a new one, sized only after it is placed, moves what stands below it (the dots) and the list off its end. */
export type Row = { key: string; day: string } | { key: string; event: HubEvent };
export function rows(events: HubEvent[]): Row[] {
  const out: Row[] = [];
  let last = "";
  for (const e of events) {
    const d = dayKey(e.ts);
    if (d !== last) out.push({ key: `day:${d}`, day: d });
    last = d;
    out.push({ key: e.client_id ?? e.id, event: e });
  }
  return out;
}

/** Merge newly fetched or pushed events into the timeline: no duplicates, ordered by time. */
export function merge(events: HubEvent[], incoming: HubEvent[]): HubEvent[] {
  if (!incoming.length) return events;
  const seen = new Set(events.map((e) => e.id));
  const add = incoming.filter((e) => !seen.has(e.id));
  if (!add.length) return events;
  const all = [...events, ...add];
  all.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return all;
}

/** The time of a message sent now: the device's clock, but never before the newest message shown. A device a little behind
 *  the hub would otherwise sort what was just sent above it, out of sight, until the hub's own copy arrives. */
export function sentAt(events: readonly { ts: string }[], now = Date.now()): string {
  let newest = 0;
  for (const e of events) newest = Math.max(newest, Date.parse(e.ts) || 0);
  return new Date(Math.max(now, newest + 1)).toISOString();
}

/** Decisions waiting for the owner (held decisions and proposals). */
export const waiting = (s: Status | null) => (s?.decisions ?? []).filter(isWaiting);

export const osOf = (h: HostInfo) => (h.caps.find((c) => c.startsWith("os:")) ?? "").slice(3);
export const loadOf = (h: HostInfo) => Math.max(0, Math.min(100, Math.round((h.stats?.loadRatio ?? 0) * 100)));

export function greeting(hour = new Date().getHours()): string {
  return hour < 6 ? L("Up late", "夜深了") : hour < 12 ? L("Good morning", "早上好") : hour < 18 ? L("Good afternoon", "下午好") : L("Good evening", "晚上好");
}

/** "http://x:8787/" → "http://x:8787"; adds http:// when no scheme is given. */
export function normalizeUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, "");
  if (u && !/^https?:\/\//i.test(u)) u = `http://${u}`;
  return u;
}

/** v=2: the hub also pushes {"$status": …} frames, so a connected client never polls /api/status. */
export const wsUrl = (base: string, token: string) =>
  `${base.replace(/^http/i, "ws")}/api/stream?v=2&token=${encodeURIComponent(token)}`;

export const mediaUrl = (base: string, token: string, path: string) =>
  /^(blob|data):/i.test(path)
    ? path // a local preview of an image not sent yet
    : `${/^https?:/i.test(path) ? path : base + encodeURI(path)}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;

// ---------------------------------------------------------------- attachments (files the owner sends with a message)

/** A file waiting in the composer (or in a held message): its bytes and a local URL that shows it (with "#name" unless it is an image). */
export type Attachment = { id: string; name: string; type: string; size: number; file: Blob; preview: string };

export const ATTACH_MAX_BYTES = 25 * 1024 * 1024;
export const ATTACH_MAX_COUNT = 10;
/** A larger file goes up in parts of this size (UPLOAD_PART in backend/cloud/src/uploads.ts). */
export const ATTACH_PART_BYTES = 32 * 1024;
const IMAGE_EXT: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", heic: "image/heic", heif: "image/heif", bmp: "image/bmp",
};

/** The image type of a file, from its media type or else its name's extension; null when it is not an image (SVG is not taken). */
export function imageType(type: string | undefined, name: string): string | null {
  if (type && /^image\/[\w.+-]+$/i.test(type) && !/svg/i.test(type)) return type.toLowerCase();
  return IMAGE_EXT[(name.match(/\.(\w+)$/)?.[1] ?? "").toLowerCase()] ?? null;
}

/** A text file (Markdown, plain text) sent as a Markdown document: the name it goes by ("notes.txt" → "notes.md"), or null when it is not one. */
export function textDocName(type: string | undefined, name: string): string | null {
  const ext = (name.match(/\.(\w+)$/)?.[1] ?? "").toLowerCase();
  const byExt = ["md", "markdown", "txt", "text"].includes(ext);
  if (!byExt && !(type && /^text\/(markdown|x-markdown|plain)$/i.test(type.split(";")[0].trim()))) return null;
  const stem = (byExt ? name.slice(0, -ext.length - 1) : name.replace(/\.\w+$/, "")) || "pasted";
  return `${stem}.md`;
}

/** A paste this long goes with the message as a Markdown file, not into the box: it would bury the draft and the timeline. */
export const PASTE_FILE_CHARS = 4000;
export const PASTE_FILE_LINES = 80;
export function pasteAsFile(text: string): boolean {
  if (text.length > PASTE_FILE_CHARS) return true;
  let lines = 1;
  for (let i = text.indexOf("\n"); i >= 0 && lines <= PASTE_FILE_LINES; i = text.indexOf("\n", i + 1)) lines++;
  return lines > PASTE_FILE_LINES;
}
/** `text` put in place of `start..end` of `value`; `at` is where the caret goes after it. */
export function insertText(value: string, text: string, sel: { start: number; end: number } | null): { value: string; at: number } {
  const start = Math.min(sel?.start ?? value.length, value.length);
  const end = Math.max(start, Math.min(sel?.end ?? start, value.length));
  return { value: value.slice(0, start) + text + value.slice(end), at: start + text.length };
}

/** Why a file cannot be attached ("" when it can). */
export function attachProblem(name: string, size: number, count: number): string {
  if (!size) return L(`${name} is empty`, `${name} 是空文件`);
  if (size > ATTACH_MAX_BYTES) return L(`${name} is over 25 MB`, `${name} 超过 25 MB，发不了`);
  if (count >= ATTACH_MAX_COUNT) return L(`Up to ${ATTACH_MAX_COUNT} files at a time`, `一次最多发送 ${ATTACH_MAX_COUNT} 个文件`);
  return "";
}

/** A `file:` URL as a local path ("file:///Users/a/My%20Shot.png" → "/Users/a/My Shot.png"; Windows drive paths too). */
export function filePath(uri: string): string {
  const p = decodeURIComponent(uri.replace(/^file:\/\/[^/]*/i, ""));
  return /^\/[A-Za-z]:\//.test(p) ? p.slice(1) : p;
}

// ---------------------------------------------------------------- team settings (GET / PUT /api/settings)

export type Autonomy = "onboarding" | "assisted" | "autonomous" | (string & {});
export type SettingsView = {
  current: Record<string, unknown>;
  effective: {
    /** `name`: what it is called; `custom`: the name the owner gave it, if any. Absent on a primary from before members had names. */
    agents: { id: string; name?: string; custom?: string; title?: string; about?: string; clis: string[]; /** It has no order of its own and goes by the one for all. */ follows?: boolean; autonomy: Autonomy; use?: Record<string, RunWith> }[];
    /** The CLIs members without an order of their own run on, first choice first (absent on an older primary), and whether
     *  nobody set that yet: the team then picks one of them by the task. */
    clis?: string[]; clis_auto?: boolean; /** What `clis` is while nobody set it. */ clis_usual?: string[];
    /** The model and thinking level of members with no choice of their own, by CLI. */
    use?: Record<string, RunWith>;
    /** The chat assistant's CLIs in the order they are tried, and its choice for each; an older primary has only Claude for
     *  it and says that one's choice alone. */
    assistant?: RunWith & { clis?: string[]; use?: Record<string, RunWith> };
    autonomy: Autonomy;
    routines: Routine[];
    /** Minutes the primary's clock is ahead of UTC: routines run by that clock. Servers up to 1.0.1 leave it out. */
    utc_offset?: number;
    /** The language the team writes in, and how it works; absent on an older primary. */
    language?: "en" | "zh";
    /** The owner's own text under what Zeno posts ("" = Zeno's own line), and the owner as GitHub mentions them; absent on an older primary. */
    signature?: { text: string; owner: string };
    work?: { timeout_minutes: number; work_dirs: string[]; judge: boolean; idle: { enabled: boolean; after_minutes: number }; blocked: string[];
      /** Whether machines update and repair themselves, and whether a repair of Zeno's own code is pushed to its repository; missing on an older primary. */
      update?: { auto: boolean }; medic?: { enabled: boolean; push: boolean } };
    max_parallel: number | null;
    media_days?: number;
    /** Machines and their task priority (higher takes tasks first; 0 by default). */
    hosts?: { host: string; priority: number; primary?: boolean; tags?: string[]; caps?: string[] }[];
    /** The primary's Slack connection and rules (backend/src/slack.ts); absent on an older primary. */
    slack?: SlackView;
    /** The primary's Discord community watch (backend/src/discord.ts); absent on an older primary. */
    discord?: DiscordView;
    /** Monitored GitHub repositories & default PR merge method (backend/src/prs.ts). */
    github?: { repos: string[]; default_merge_method: "squash" | "merge" | "rebase" };
  };
  /** `models`: what can be chosen, and the names of the defaults; absent on a primary from before the choice existed. */
  options: { clis: string[][]; autonomy: string[]; models?: { claude: string[]; efforts: Record<string, string[]>; default: string; assistant: string }; members?: MemberPreset[] };
};

/** A routine: `title` for people, `name` its id. `kind` "learn" reads local history, "usage-report" is code; `custom` is the owner's own.
 *  `agent` is empty where there is no member to pick (learning, the usage report); servers up to 1.0.0 leave it out.
 *  `last` and `next`: when its time came last and comes next, from the scheduler; `skipped`: why nothing was started last time. */
export type Routine = { name: string; title?: string; desc?: string; every: string; agent?: string; enabled: boolean; kind?: string; custom?: boolean; prompt?: string; last?: string; next?: string; skipped?: RoutineSkip };
/** A ready-made member the team does not have yet. */
export type MemberPreset = { id: string; name: string; about?: string; text: string };
/** What the owner picks for one message or task: who does it, with which model and how hard it thinks, for which repository and where. */
export type Ask = { agent?: string; model?: string; effort?: string; repo?: string; host?: string };
/** A model and how hard it thinks; "" or absent is the default. */
export type RunWith = { model?: string; effort?: string };
/** Whose choice it is: a member's id, everyone without a choice of their own, or the chat assistant. */
export const EVERYONE = "*", ASSISTANT = "@assistant";
/** "opus" → "Opus", "claude-opus-5-6" → "Opus 5.6"; other models by their id. */
export function modelName(m: string): string {
  const x = m.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/), up = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  return x ? `${up(x[1]!)} ${x[2]}${x[3] ? `.${x[3]}` : ""}` : /^[a-z]+$/.test(m) ? up(m) : m;
}
const EFFORT_LABELS = (): Record<string, string> => ({ minimal: L("Minimal", "极低"), low: L("Low", "低"), medium: L("Medium", "中"), high: L("High", "高"), xhigh: L("Very high", "很高"), max: L("Maximum", "最高") });
export const effortLabel = (e: string) => EFFORT_LABELS()[e] ?? e;
/** What each agent CLI is called; another one goes by its command. */
const CLI_NAMES: Record<string, string> = { claude: "Claude", codex: "Codex", agy: "Antigravity" };
export const cliName = (cli: string) => CLI_NAMES[cli] ?? cli;
/** The agent CLIs the primary knows. */
export const knownClis = (v: SettingsView): string[] => (v.options.models ? Object.keys(v.options.models.efforts) : [...new Set(v.options.clis.flat())]);
/** The CLIs `who` runs on, in the order they are tried; undefined where an older primary has no choice of it. */
export const orderOf = (v: SettingsView, who: string): string[] | undefined =>
  who === ASSISTANT ? v.effective.assistant?.clis : who === EVERYONE ? v.effective.clis : v.effective.agents.find((a) => a.id === who)?.clis;
/** What was chosen for `who` with one CLI. */
export const runWithOf = (v: SettingsView, who: string, cli: string): RunWith =>
  (who === ASSISTANT ? v.effective.assistant?.use?.[cli] ?? (cli === "claude" && !v.effective.assistant?.use ? v.effective.assistant : undefined) : who === EVERYONE ? v.effective.use?.[cli] : v.effective.agents.find((a) => a.id === who)?.use?.[cli]) ?? {};
/** The Claude model `who` ends up with, by name: its own, else everyone's, else Zeno's default. */
export function claudeModelOf(v: SettingsView, who: string): string {
  const m = v.options.models, own = runWithOf(v, who, "claude").model || (who === ASSISTANT ? "" : runWithOf(v, EVERYONE, "claude").model);
  return own ? modelName(own) : (who === ASSISTANT ? m?.assistant : m?.default) ?? "";
}
/** "Opus 5.6, High thinking": the model and thinking level `who` ends up with on one CLI. Another model than Claude's shows
 *  only where one was chosen: the machine's own setting decides it otherwise. */
export function runSummary(v: SettingsView, who: string, cli = orderOf(v, who)?.[0] ?? "claude"): string {
  if (!v.options.models) return "";
  const own = runWithOf(v, who, cli), all = who === ASSISTANT ? {} : runWithOf(v, EVERYONE, cli);
  const effort = own.effort || all.effort;
  return [cli === "claude" ? claudeModelOf(v, who) : own.model || all.model, effort ? L(`${effortLabel(effort)} thinking`, `思考${effortLabel(effort)}`) : ""].filter(Boolean).join(L(", ", "，"));
}

/** "Claude only", "Codex → Claude": the CLIs in the order they are used. */
export const cliLabel = (clis: string[]) => (clis.length === 1 ? L(`${cliName(clis[0]!)} only`, `仅 ${cliName(clis[0]!)}`) : clis.map(cliName).join(" → "));
const AUTONOMY_LABELS = (): Record<string, string> => ({ onboarding: L("Onboarding", "学习期"), assisted: L("Assisted", "协助"), autonomous: L("Autonomous", "自主") });
export const autonomyLabel = (a: string) => AUTONOMY_LABELS()[a] ?? a;
export const INTERVALS = ["15m", "30m", "1h", "2h", "6h", "1d"];
const DAYS: Record<string, [string, string]> = { MON: ["Mon", "一"], TUE: ["Tue", "二"], WED: ["Wed", "三"], THU: ["Thu", "四"], FRI: ["Fri", "五"], SAT: ["Sat", "六"], SUN: ["Sun", "日"] };
/** A routine's schedule in words: "30m" → 每 30 分钟, "weekly FRI 17:00" → 每周五 17:00. */
export function everyLabel(every: string): string {
  const e = every.trim();
  let m = e.match(/^(\d+)\s*([mhd])$/);
  if (m) return m[1] === "1" ? { m: L("Every minute", "每分钟"), h: L("Hourly", "每小时"), d: L("Daily", "每天") }[m[2]]! : L(`Every ${m[1]} ${{ m: "min", h: "hours", d: "days" }[m[2]]}`, `每 ${m[1]} ${{ m: "分钟", h: "小时", d: "天" }[m[2]]}`);
  if (e === "hourly") return L("Hourly", "每小时");
  if ((m = e.match(/^daily\s+(\d\d?:\d\d)$/))) return L(`Daily ${m[1]}`, `每天 ${m[1]}`);
  if ((m = e.match(/^weekdays\s+(\d\d?:\d\d)$/))) return L(`Weekdays ${m[1]}`, `工作日 ${m[1]}`);
  if ((m = e.match(/^weekly\s+(\w{3})\s+(\d\d?:\d\d)$/i)) && DAYS[m[1].toUpperCase()]) {
    const [en, zh] = DAYS[m[1].toUpperCase()]!;
    return L(`Every ${en} ${m[2]}`, `每周${zh} ${m[2]}`);
  }
  return e;
}
/** The same where the reader's clock may differ from the one it runs by: "Daily 01:00 UTC". */
export const scheduleLabel = (every: string, offset: number | undefined, here = utcOffset()): string =>
  everyLabel(every) + (offset !== undefined && offset !== here && parseEvery(every).kind !== "interval" ? ` ${zoneName(offset)}` : "");
/** What a clock time being set comes to on this device, "" when that is the same: "By UTC, so Tue 07:00 on this device". */
export function scheduleHere(s: Schedule, offset: number | undefined, here = utcOffset()): string {
  if (s.kind === "interval" || offset === undefined || offset === here || !validClock(s.at)) return "";
  const { at, days } = clockIn(s.at, offset, here), zone = zoneName(offset);
  if (s.kind === "weekly") {
    const [en, zh] = DAYS[WEEKDAYS[(WEEKDAYS.indexOf(s.day as (typeof WEEKDAYS)[number]) + days + 7) % 7]!]!;
    return L(`By ${zone}, so ${en} ${at} on this device`, `按 ${zone} 算，也就是你这里的周${zh} ${at}`);
  }
  const moved = s.kind === "weekdays" && days !== 0;
  return L(`By ${zone}, so ${at}${moved ? (days > 0 ? " the day after" : " the day before") : ""} on this device`, `按 ${zone} 算，也就是你这里${moved ? (days > 0 ? "后一天" : "前一天") : ""}的 ${at}`);
}

const SKIPPED: Record<RoutineSkip, () => string> = {
  "nothing-new": () => L("nothing new", "没有新内容"),
  "still-running": () => L("the run before was not finished", "前一次还没做完"),
  "your-answer": () => L("it waits for your answer", "在等你回答"),
  "no-computer": () => L("no computer can run it", "没有电脑能运行"),
  "discord-off": () => L("Discord is off", "Discord 没打开"),
};
/** When a routine runs next and ran last, by this device's clock: "Next tomorrow 09:00", "Last today 09:00". What nobody knows is left out. */
export function routineTimes(r: Routine, now = new Date()): string[] {
  const day = (n: number) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, 12).toISOString());
  const at = (iso: string) => {
    const k = dayKey(iso), ahead = [2, 3, 4, 5, 6].some((n) => day(n) === k) ? DAYS[WEEKDAYS[(new Date(iso).getDay() + 6) % 7]!]! : undefined;
    const near = k === day(0) ? L("today", "今天") : k === day(1) ? L("tomorrow", "明天") : k === day(-1) ? L("yesterday", "昨天") : ahead && L(ahead[0], `周${ahead[1]}`);
    return near ? `${near} ${timeOf(iso)}` : dateTimeOf(iso, now);
  };
  const last = r.last ? L(`Last ${at(r.last)}`, `上次 ${at(r.last)}`) + (r.skipped && SKIPPED[r.skipped] ? L(", ", "，") + SKIPPED[r.skipped]() : "") : "";
  const next = !r.enabled || !r.next ? "" : Date.parse(r.next) <= +now ? L("Due now", "到时间了") : L(`Next ${at(r.next)}`, `下次 ${at(r.next)}`);
  return [next, last].filter(Boolean);
}
export const intervalsWith = (every: string) => (INTERVALS.includes(every) ? INTERVALS : [...INTERVALS, every]);

/** The rules the primary reported, with the saved ones over them. A primary from before the app had the agent order
 *  reports `cli` as one name ("codex", "auto") and would save a list as "auto". `cli` is left out then, so the page
 *  hides the row until that primary updates. */
const withSaved = <T extends { cli?: string[] }>(reported: T, saved: object | undefined): T =>
  ({ ...reported, ...saved, ...(Array.isArray(reported.cli) ? {} : { cli: undefined }) });

/** The routines with what was saved over them; a new one shows, and a deleted one goes, before the primary reports back. */
function routinesShown(list: Routine[], saved: Record<string, Partial<Routine> & { deleted?: boolean }> = {}): Routine[] {
  const over = (t: Partial<Routine>) => Object.fromEntries(Object.entries(t).filter(([k, x]) => x !== "" && x !== undefined && k !== "deleted"));
  const mine = Object.entries(saved).filter(([name, t]) => t.custom && t.prompt && !list.some((r) => r.name === name))
    .map(([name, t]) => ({ name, agent: "lead", every: "1d", enabled: true, ...over(t) }) as Routine);
  // the next run the primary reported is of the schedule it knew
  const retimed = (r: Routine, now: Routine) => (now.every !== r.every || now.enabled !== r.enabled ? { ...now, next: undefined } : now);
  return [...list.map((r) => retimed(r, { ...r, ...over(saved[r.name] ?? {}) })), ...mine].filter((r) => !saved[r.name]?.deleted);
}

/** A choice per CLI with what was saved over it. An older primary says nothing of a CLI it does not know. */
const useShown = (reported: Record<string, RunWith>, saved: Record<string, unknown> = {}): Record<string, RunWith> =>
  ({ ...reported, ...Object.fromEntries(Object.keys(CLI_NAMES).filter((c) => saved[c]).map((c) => [c, { ...reported[c], ...(saved[c] as RunWith) }])) });

/** The settings as the page shows them: what was saved (`current`) laid over what the primary last reported
 *  (`effective`). Through the cloud a save only updates `current` until the primary reports back, so every control
 *  that reads `effective` must find its saved value here, or it snaps back after "Saved". */
export function settingsShown(v: SettingsView): SettingsView {
  const current = (v.current ?? {}) as {
    clis?: { agents?: Record<string, string[]>; preference?: string[]; members?: Record<string, Record<string, RunWith>>; claude?: RunWith; codex?: RunWith; agy?: RunWith; timeout_minutes?: number };
    assistant?: RunWith & { clis?: string[]; claude?: RunWith; codex?: RunWith; agy?: RunWith };
    autonomy?: { agents?: Record<string, Autonomy> };
    routines?: Record<string, Partial<Routine> & { deleted?: boolean }>;
    owner?: { language?: "en" | "zh"; signature?: string };
    resources?: { work_dirs?: string[] };
    judge?: { enabled?: boolean };
    idle?: { enabled?: boolean; after_minutes?: number };
    gates?: { extra?: string[] };
    update?: { auto?: boolean };
    medic?: { enabled?: boolean; push?: boolean };
    host?: { max_parallel?: number };
    media_days?: number;
    fleet?: { host_priority?: Record<string, number>; host_tags?: Record<string, string[]> };
    slack?: Partial<SlackRules>;
    discord?: Partial<DiscordRules>;
  };
  const e = v.effective, order = current.clis?.preference;
  // an empty one saved: back to what it is while nobody set it
  const all = order?.length ? order : order ? e.clis_usual ?? e.clis : e.clis;
  /** A member's order: its own, or (none, or an empty one saved) the one for all. An older primary knows no such thing. */
  const orderShown = (a: SettingsView["effective"]["agents"][number]) => {
    const own = current.clis?.agents?.[a.id] ?? (a.follows ? [] : a.clis);
    return own.length || !all ? { clis: own.length ? own : a.clis, follows: undefined } : { clis: all, follows: true };
  };
  // a rule the primary knows; `cli` saved as one name (before the app had the setting) shows as the primary reads it
  const savedRule = (rules: object) => ([k, x]: [string, unknown]) => k in rules && x !== undefined && x !== null && (k !== "cli" || Array.isArray(x));
  const dsaved = current.discord ?? {};
  const drules = e.discord && Object.fromEntries(Object.entries(dsaved).filter(savedRule(e.discord.rules)));
  const dstate = e.discord && typeof dsaved.enabled === "boolean" && dsaved.enabled !== e.discord.rules.enabled ? (dsaved.enabled ? "connecting" : "off") : e.discord?.state;
  const saved = current.slack ?? {};
  const rules = e.slack && Object.fromEntries(Object.entries(saved).filter(savedRule(e.slack.rules)));
  // turned on or off but the primary hasn't answered yet: say so instead of the old state
  const state = e.slack && typeof saved.enabled === "boolean" && saved.enabled !== e.slack.rules.enabled
    ? (saved.enabled ? "connecting" : "off") : e.slack?.state;
  return { ...v, effective: { ...e,
    ...(e.clis ? { clis: all, clis_auto: order ? !order.length : e.clis_auto } : {}),
    agents: e.agents.map((a) => ({ ...a, ...orderShown(a), autonomy: current.autonomy?.agents?.[a.id] ?? a.autonomy,
      ...(a.use ? { use: useShown(a.use, current.clis?.members?.[a.id]) } : {}) })),
    ...(e.use ? { use: useShown(e.use, current.clis) } : {}),
    ...(e.assistant ? { assistant: e.assistant.use
      ? { clis: current.assistant?.clis?.length ? current.assistant.clis : e.assistant.clis, use: useShown(e.assistant.use, current.assistant) }
      : { ...e.assistant, ...current.assistant } } : {}),
    routines: routinesShown(e.routines, current.routines),
    ...(e.language ? { language: current.owner?.language ?? e.language } : {}),
    ...(e.signature ? { signature: { ...e.signature, text: current.owner?.signature ?? e.signature.text } } : {}),
    ...(e.work ? { work: { timeout_minutes: current.clis?.timeout_minutes ?? e.work.timeout_minutes, work_dirs: current.resources?.work_dirs ?? e.work.work_dirs, judge: current.judge?.enabled ?? e.work.judge,
      idle: { ...e.work.idle, ...current.idle }, blocked: current.gates?.extra ?? e.work.blocked,
      ...(e.work.update ? { update: { ...e.work.update, ...current.update } } : {}), ...(e.work.medic ? { medic: { ...e.work.medic, ...current.medic } } : {}) } } : {}),
    max_parallel: current.host?.max_parallel ?? e.max_parallel,
    media_days: current.media_days ?? e.media_days,
    // the cloud answers a save with the saved `current` but the previous `effective` until the primary pushes again
    hosts: e.hosts?.map((h) => ({ ...h, priority: current.fleet?.host_priority?.[h.host] ?? h.priority, tags: current.fleet?.host_tags?.[h.host] ?? h.tags })),
    slack: e.slack && { ...e.slack, state: state!, rules: withSaved(e.slack.rules, rules) },
    discord: e.discord && { ...e.discord, state: dstate!, rules: withSaved(e.discord.rules, drules) },
  } };
}

/** The PUT bodies the settings screen sends (whitelisted keys of the hub). */
/** How long images are kept, in days: the choices and the one in force (7 by default). */
export const MEDIA_DAYS = [7, 14, 30, 90];
export const mediaDaysOf = (v: SettingsView | null | undefined): number => {
  const d = Number(v?.current?.media_days ?? v?.effective?.media_days);
  return MEDIA_DAYS.includes(d) ? d : 7;
};

/** `cli`: the AI CLIs its tasks run on, first choice first; empty = the lead's own order; absent on an older primary. */
export type SlackRules = { enabled: boolean; channels: string[]; daily_limit: number; signature: string; cli?: string[] };
/** One line of a Slack Check (backend/src/slack.ts `checkSlack`): id "app_token", "user_token", "scope:<s>" or "channel:<ID>". */
export type SlackCheckItem = { id: string; status: "ok" | "warn" | "fail"; detail?: string; code?: string };
export type SlackCheck = { at: string; items: SlackCheckItem[] };
export type SlackView = {
  state: "off" | "setup" | "connecting" | "connected" | "error";
  team?: string; user?: string; error?: string;
  /** allowed channels' names by ID, when the Slack app may read them */
  names?: Record<string, string>;
  /** the last Check (Settings → Slack → Check), from the primary */
  check?: SlackCheck;
  received: number; replied: number; waiting: number;
  rules: SlackRules;
  manifest: unknown;
};
/** The page on api.slack.com that creates the Zeno app from its manifest, filled in. */
export const slackCreateUrl = (manifest: unknown) => `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(manifest))}`;
/** Channel IDs typed by the owner ("C0123ABCD, C0456" or links to them) → the IDs. */
export const slackChannels = (text: string): string[] => [...new Set((text.toUpperCase().match(/\b[CGD](?=[A-Z0-9]*\d)[A-Z0-9]{6,14}\b/g) ?? []))];

export type DiscordGuildRule = { id: string; name?: string; channels: string[] };
export type DiscordRules = { enabled: boolean; guilds: DiscordGuildRule[]; daily_limit: number; signature: string; keywords?: string[]; cli?: string[] };
export type DiscordView = {
  state: "off" | "setup" | "connecting" | "connected" | "error";
  bot?: string; app?: string; error?: string;
  /** servers the bot is in, with their text and forum channels (for the channel picker) */
  guilds?: { id: string; name: string; channels: { id: string; name: string; forum?: boolean }[] }[];
  received: number; replied: number; waiting: number;
  rules: DiscordRules;
  permissions: string;
};
/** The page that adds the bot to a server with the minimum permissions (backend/src/discord.ts `inviteUrl`). */
export const discordInviteUrl = (app: string, permissions: string) => `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(app)}&scope=bot&permissions=${permissions}`;
/** Adds or removes one watched channel in the guild list the settings keep. */
export function toggleDiscordChannel(guilds: DiscordGuildRule[], guild: { id: string; name?: string }, channel: string, on: boolean): DiscordGuildRule[] {
  const list = guilds.map((g) => ({ ...g, channels: [...g.channels] }));
  let g = list.find((x) => x.id === guild.id);
  if (!g && on) list.push(g = { id: guild.id, ...(guild.name ? { name: guild.name } : {}), channels: [] });
  if (!g) return list;
  g.channels = on ? [...new Set([...g.channels, channel])] : g.channels.filter((c) => c !== channel);
  return list.filter((x) => x.channels.length);
}

export const patches = {
  discord: (rules: Partial<DiscordRules>) => ({ discord: rules }),
  slack: (rules: Partial<SlackRules>) => ({ slack: rules }),
  /** Which CLIs `who` runs on, first choice first; [] goes back to the default. */
  clis: (who: string, clis: string[]) => who === ASSISTANT ? { assistant: { clis } } : { clis: who === EVERYONE ? { preference: clis } : { agents: { [who]: clis } } },
  /** An older primary (`v`) knows no other than Claude for the assistant. */
  runWith: (v: SettingsView, who: string, cli: string, change: RunWith) =>
    who === ASSISTANT ? { assistant: v.effective.assistant?.use ? { [cli]: change } : change } : who === EVERYONE ? { clis: { [cli]: change } } : { clis: { members: { [who]: { [cli]: change } } } },
  autonomy: (agent: string, level: string) => ({ autonomy: { agents: { [agent]: level } } }),
  routine: (name: string, change: Partial<Routine> & { deleted?: boolean }) => ({ routines: { [name]: change } }),
  language: (language: "en" | "zh") => ({ owner: { language } }),
  /** "" puts Zeno's own line back. */
  signature: (signature: string) => ({ owner: { signature } }),
  maxParallel: (n: number) => ({ host: { max_parallel: n } }),
  mediaDays: (days: number) => ({ media_days: days }),
  hostPriority: (host: string, priority: number) => ({ fleet: { host_priority: { [host]: priority } } }),
  /** The whole list: an array replaces the saved one. */
  commands: (list: Command[]) => ({ commands: list }),
};

// ---------------------------------------------------------------- commands (typed after "/" in the composer)

/** A command the owner saved: its name, and what it sends to the team. */
export type Command = { name: string; text: string };
/** What a command does: a built-in action of the app, or the owner's saved message. */
export type CommandItem = { id: string; name: string; detail: string; action?: "update-fleet"; text?: string };

export const BUILTIN_COMMANDS = (): CommandItem[] => [
  { id: "builtin:update-fleet", name: L("Update all computers", "更新所有电脑"), detail: L("Every computer pulls the latest code and restarts", "所有电脑拉取最新代码并重启"), action: "update-fleet" },
];

/** The owner's saved commands, as settings hold them (anything malformed is left out). */
export function savedCommands(view: SettingsView | null): Command[] {
  const list = (view?.current as { commands?: unknown } | undefined)?.commands;
  return Array.isArray(list) ? list.filter((c): c is Command => !!c && typeof c.name === "string" && typeof c.text === "string" && !!c.name.trim()) : [];
}

/** Built-ins first, then the saved ones; filtered by what follows the "/" (name or text contains it). */
export function commandItems(view: SettingsView | null, query = ""): CommandItem[] {
  const all = [...BUILTIN_COMMANDS(), ...savedCommands(view).map((c, i) => ({ id: `saved:${i}`, name: c.name, detail: c.text, text: c.text }))];
  const q = query.trim().toLowerCase();
  return q ? all.filter((c) => c.name.toLowerCase().includes(q) || c.detail.toLowerCase().includes(q)) : all;
}

/** The query of a draft that is a command being typed ("/更新" → "更新"), else null. */
export function slashQuery(draft: string): string | null {
  const m = draft.match(/^\/([^\n]*)$/);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------- notifications (PUT /api/settings notify_prefs; the rules are in notify.ts)

const NOTIFY_KIND_IDS = ["decision", "menu", "proposals", "login", "result"] as const;
export type NotifyKind = (typeof NOTIFY_KIND_IDS)[number];
export const NOTIFY_KINDS = (): [NotifyKind, string][] => [
  ["decision", L("Waiting for you", "等你决定")],
  ["menu", L("Suggested next steps", "下一步建议")],
  ["proposals", L("Proposals", "待批任务")],
  ["login", L("Login", "登录")],
  ["result", L("Results", "结果通知")],
];
export type QuietHours = { start: string; end: string } | null;
export type NotifyPrefs = { kinds: Record<NotifyKind, boolean>; quiet_hours: QuietHours; tz: string };

export const QUIET_PRESETS = (): { label: string; value: QuietHours }[] => [
  { label: L("Off", "不设"), value: null },
  { label: "22:00–08:00", value: { start: "22:00", end: "08:00" } },
  { label: "23:00–07:00", value: { start: "23:00", end: "07:00" } },
  { label: "00:00–09:00", value: { start: "00:00", end: "09:00" } },
];
export const quietKey = (q: QuietHours) => (q ? `${q.start}-${q.end}` : "off");

/** The saved preferences (every kind on and no quiet hours until the owner changes them). */
export function notifyPrefsOf(view: SettingsView | null, tz: string): NotifyPrefs {
  const saved = (view?.current?.notify_prefs ?? {}) as Partial<NotifyPrefs>;
  const kinds = Object.fromEntries(NOTIFY_KIND_IDS.map((k) => [k, saved.kinds?.[k] ?? true])) as Record<NotifyKind, boolean>;
  return { kinds, quiet_hours: saved.quiet_hours ?? null, tz: saved.tz ?? tz };
}
/** The PUT body for the preferences that changed: the hub lays them over the saved ones. */
export const notifyPatch = (change: Partial<Omit<NotifyPrefs, "kinds">> & { kinds?: Partial<NotifyPrefs["kinds"]> }) => ({ notify_prefs: change });

/** The event to draw "以下为新消息" above: the first one from others after what was last seen. */
export function firstUnread(events: HubEvent[], seenTs: string | null): string | null {
  if (!seenTs) return null;
  const e = events.find((x) => x.ts > seenTs && x.kind !== "owner");
  return e ? e.id : null;
}

// ---------------------------------------------------------------- the team's rules and memory (read-only views)

export type DataFile = { path: string; size: number; updated?: string; version?: number };
export type RuleItem = { path: string; title: string; detail: string };
/** `older` is history (archived memory, older precedents): folded under one row so the files in force stay on screen. */
export type RuleGroup = { key: string; title: string; hint: string; items: RuleItem[]; older: RuleItem[] };

/** Precedents shown before the fold; the rest (hundreds of closed cards) open on demand. */
export const RECENT_PRECEDENTS = 20;
/** Archived memory: superseded entries moved out verbatim (memory/archive/, principles-archive-*.md). Never inlined into prompts. */
const isArchived = (path: string) => /archive/i.test(path);

/** The prefixes listed, in the order shown. */
export const RULE_PREFIXES = ["policies/", "memory/", "agents/", "decisions/closed/"] as const;

const stem = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/** The four groups of the 团队规则与记忆 list, from what /api/files/list returned for each prefix. */
export function groupRules(lists: Record<string, DataFile[]>, roleName: (id: string) => string = (id) => id): RuleGroup[] {
  const md = (pre: string) => (lists[pre] ?? []).filter((f) => /\.md$/i.test(f.path));
  const day = (f: DataFile) => (f.updated ? dayKey(f.updated) : ""); // the file's own day, local like the chat
  const plain = (f: DataFile, title = stem(f.path)) => ({ path: f.path, title, detail: day(f) });
  const agents = md("agents/")
    .map((f) => f.path.match(/^agents\/([^/]+)\/(profile|memory)\.md$/i))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ path: m[0], title: ruleTitle(m[0], roleName), detail: day(lists["agents/"]!.find((f) => f.path === m[0])!) }));
  const memory = md("memory/").map((f) => plain(f, ruleTitle(f.path)));
  const newest = (a: DataFile, b: DataFile) => ((b.updated ?? "") < (a.updated ?? "") ? -1 : (b.updated ?? "") > (a.updated ?? "") ? 1 : a.path < b.path ? 1 : -1);
  const decisions = [...md("decisions/closed/")].sort(newest).map((f) => plain(f));
  return [
    { key: "policies", title: L("Rules", "规则"), hint: L("Rules the whole team follows, including the ones you set for each project.", "全队遵守的规则，包括你为各项目定的规则。"), items: md("policies/").map((f) => plain(f, ruleTitle(f.path))), older: [] },
    { key: "memory", title: L("My preferences", "我的偏好"), hint: L("Your preferences, principles and lessons the team has noted. Archives hold superseded entries.", "团队记下的你的偏好、原则和教训。归档里是被替换的旧条目。"), items: memory.filter((it) => !isArchived(it.path)), older: memory.filter((it) => isArchived(it.path)) },
    { key: "agents", title: L("Members", "成员"), hint: L("Each member's profile and memory.", "每个成员的档案和记忆。"), items: agents, older: [] },
    { key: "decisions", title: L("Precedents", "以前的决定"), hint: L("Settled decisions, newest first; similar questions follow them.", "已经定下来的事，最新的在前，以后同类的事照着做。"), items: decisions.slice(0, RECENT_PRECEDENTS), older: decisions.slice(RECENT_PRECEDENTS) },
  ];
}

/** The markdown body without its YAML front matter. */
export const stripFrontMatter = (s: string) => s.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");

/** What the files the team starts with are about, for a reader; one it added later goes by its own name. */
export const FILE_TITLES = (): Record<string, string> => ({
  "policies/gates": L("What to ask you first", "哪些事先问你"), "policies/autonomy": L("What to ask you first", "哪些事先问你"), "policies/review": L("How changes are reviewed", "怎么评审改动"), "policies/verification": L("How results are checked", "怎么检查结果"),
  "policies/orchestration": L("How work is split", "怎么分工"), "policies/experiments": L("How new things are tried", "怎么试新东西"), "memory/experiments": L("What is being tried", "正在试的新东西"),
  "memory/preferences": L("Your preferences", "你的偏好"), "memory/taste": L("Your taste", "你的喜好"), "memory/principles": L("How you decide", "你怎么做决定"), "memory/owner": L("About you", "关于你"), "memory/focus": L("What matters now", "现在的重点"),
  "memory/projects": L("Your projects", "你的各个项目"), "memory/lessons": L("Lessons learned", "学到的教训"),
});
/** A file of the rules or the memory, by what it is about: in the list, over the page, and on the way back to it. */
export function ruleTitle(path: string, roleName: (id: string) => string = (id) => id): string {
  const own = path.match(/^agents\/([^/]+)\/(profile|memory)\.md$/i);
  if (own) return own[2]!.toLowerCase() === "profile" ? L(`${roleName(own[1]!)}’s profile`, `${roleName(own[1]!)}的档案`) : L(`${roleName(own[1]!)}’s memory`, `${roleName(own[1]!)}的记忆`);
  const name = path.replace(/\.md$/i, "");
  return FILE_TITLES()[name] ?? name.replace(/^(?:policies|memory|decisions\/closed)\//, "");
}

/** A task's hard requirement as words: "os:windows" → "Windows 机器". */
export function needsLabel(needs = ""): string {
  const os: Record<string, string> = { windows: "Windows", linux: "Linux", macos: "Mac", darwin: "Mac", ios: "iOS", android: "Android" };
  const parts = needs.split(",").map((x) => x.trim()).filter(Boolean);
  const o = parts.find((x) => x.startsWith("os:"));
  if (o && parts.length === 1) return L(`${os[o.slice(3)] ?? o.slice(3)} computer`, `${os[o.slice(3)] ?? o.slice(3)} 电脑`);
  return L(`A computer with ${parts.join(" + ")}`, `有 ${parts.join(" + ")} 的电脑`);
}

/** Not finished and not running now: queued, waiting on sub-tasks or something slow, or waiting for a machine that can run it. */
export const isQueued = (state?: string) => state === "inbox" || state === "waiting" || state === "parked" || state === "paused" || state === "nohost";

/** A machine's line under 版本 while (and after) an update runs; `busy` while it is still on the way. */
export type UpdateLine = { text: string; tone: "muted" | "ok" | "bad" | "busy"; busy: boolean };

/** How long a machine may stay silent on an update request before it reads as not responding (old code never reports). */
const UPDATE_SILENT_MS = 3 * 60_000;
/** After this long, a finished update is history: the rows go back to showing only the commit. */
const UPDATE_SHOWN_MS = 30 * 60_000;

export function updateLine(h: HostInfo, request: string | undefined, now = Date.now()): UpdateLine | null {
  if (!request) return null;
  const age = now - Date.parse(request);
  const u = h.update?.at === request ? h.update : undefined;
  if (!u) {
    if (age > UPDATE_SHOWN_MS) return null;
    return age < UPDATE_SILENT_MS
      ? { text: L("Waiting for a reply…", "等待响应…"), tone: "busy", busy: true }
      : { text: L("No reply: it may run an old version that doesn't report progress; update it by hand on that computer once", "没有响应：可能还在运行不会汇报进度的旧版本，需要在这台电脑上手动更新一次"), tone: "bad", busy: false };
  }
  const settled = ["done", "current", "failed"].includes(u.state);
  if (settled && now - Date.parse(u.ts) > UPDATE_SHOWN_MS) return null;
  switch (u.state) {
    case "updating": return { text: L("Pulling and testing the new code…", "正在拉取并测试新代码…"), tone: "busy", busy: true };
    case "waiting": return { text: `${u.detail ?? L("Restarting once running tasks finish", "等进行中的任务做完后重启")}…`, tone: "busy", busy: true };
    case "restarting": return { text: L("Restarting…", "正在重启…"), tone: "busy", busy: true };
    case "deploying": return { text: L("Redeploying…", "正在重新发布线上…"), tone: "busy", busy: true };
    case "done": return { text: L(`Updated to ${u.detail ?? h.rev?.slice(0, 7) ?? "latest"}`, `已更新到 ${u.detail ?? h.rev?.slice(0, 7) ?? "最新"}`), tone: "ok", busy: false };
    case "current": return { text: u.detail ? L(`Up to date (${u.detail})`, `已是最新（${u.detail}）`) : L("Up to date", "已是最新"), tone: "ok", busy: false };
    case "failed": return { text: L(`Update failed: ${u.detail ?? "unknown reason"}`, `更新失败：${u.detail ?? "原因未知"}`), tone: "bad", busy: false };
    default: return { text: u.state, tone: "muted", busy: false };
  }
}

/** The owner's own "update all machines" click, from the confirm until the hub reports the request: `prev` is the request the status showed before. */
export type FleetRequest = { since: number; prev?: string; error?: string };

/** The button's line between the click and the machines' own progress, so it is busy (not clickable again) at once; null once the hub has the request. */
export function requestLine(req: FleetRequest | null | undefined, s: Status | null | undefined, now = Date.now()): UpdateLine | null {
  if (!req) return null;
  if (req.error) return now - req.since < UPDATE_SHOWN_MS ? { text: L(`Couldn't start the update: ${req.error}. Try again.`, `没能发起更新：${req.error}，请重试。`), tone: "bad", busy: false } : null;
  if (s?.update?.at && s.update.at !== req.prev) return null; // the hub has it: each machine's line takes over
  if (now - req.since > UPDATE_SILENT_MS) return { text: L("The primary computer hasn't picked up the request yet: check that it is online, then try again.", "主机还没接到更新请求：请确认它在线后重试。"), tone: "bad", busy: false };
  return { text: L("Asking every computer to update…", "正在通知所有电脑更新…"), tone: "busy", busy: true };
}

/** The fleet's update as one line: "正在更新：1/3 完成", or null when nothing is on the way. */
export function updateSummary(s: Status | null | undefined, now = Date.now()): { text: string; busy: boolean } | null {
  const lines = (s?.hosts ?? []).map((h) => updateLine(h, s?.update?.at, now)).filter((l): l is UpdateLine => !!l);
  if (!lines.length) return null;
  const done = lines.filter((l) => l.tone === "ok").length, bad = lines.filter((l) => l.tone === "bad").length;
  const busy = lines.some((l) => l.busy);
  return { text: L(`${busy ? "Updating" : "Update finished"}: ${done}/${lines.length} done${bad ? `, ${bad} with problems` : ""}`, `${busy ? "正在更新" : "更新结束"}：${done}/${lines.length} 完成${bad ? `，${bad} 台有问题` : ""}`), busy };
}
