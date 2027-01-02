// The primary's messages on their way to the owner's app (cloud.ts hands them to the Worker): one at a time, in the order they
// were said, each with its files first. What the Worker does not have yet is on disk (<home>/cloud-outbox.json), so a restart
// (self-update) in the middle of an upload, or while the Worker cannot be reached, loses nothing. A message that went up just
// before it stopped goes up again, and the Worker knows it by its id.
//
// Nothing may hold up the messages behind it for good, and nothing is given up only because the Worker is away. What tells
// the two apart is always a smaller request: a file is given up when the message gets through without it, a message when it was
// refused four times and a few words in its place get through.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { MAX_MEDIA } from "../cloud/src/uploads";
import { L } from "./core";
import type { Event } from "./server";

/** What the Worker said. `status` 0: no answer. */
export type Answer = { ok: boolean; status: number; data?: any };
type Attached = { path: string; /** The Worker's copy. */ url?: string; /** Failed uploads. */ tries?: number };
type Item = { event: Event; files?: Attached[]; /** How often the Worker refused it. */ tries?: number };

export const TRIES = 4;
/** After a failure: 3 s, 6 s, 12 s … A Worker that is down for a day costs a few hundred requests. */
export const PAUSE = 3_000, LONGEST_PAUSE = 5 * 60_000;
/** Older ones stay in the local feed only: a machine that is the primary again after months does not tell old news. Cards neither:
 *  what settled one may have gone by another machine, and one that is still open is in the status all the same. */
export const KEEP_DAYS = 30;
/** A file may take as long as a line of 1 Mbit/s needs for it. */
export const uploadMs = (size: number) => 60_000 + size / 125;
/** It is this message the Worker does not want, or the Worker is broken. All else (no answer, signed out, busy, over the daily
 *  limit) says nothing about the message. */
const refusal = (status: number) => status === 500 || (status >= 400 && status < 500 && ![401, 408, 429].includes(status));

export function createOutbox(o: {
  file: string;
  /** What this hub is known by (its address, its key). The messages belong to it: another hub gets none of them, the same one at a new address does. */
  hub: string[];
  host: string;
  /** Where the events' files ("/media/<name>") and the local feed lie. */
  media: string; feed: string;
  post: (e: Event) => Promise<Answer>;
  /** `data.url` is the Worker's copy. */
  upload: (file: string) => Promise<Answer>;
  /** Milliseconds, for the pauses only. */
  now?: () => number;
}) {
  const now = o.now ?? (() => performance.now());
  const local = (f: Attached) => join(o.media, basename(f.path));

  const load = (): Item[] => {
    if (!existsSync(o.file)) return [];
    try {
      const saved = JSON.parse(readFileSync(o.file, "utf8"));
      return saved.hub.some((h: string) => o.hub.includes(h)) ? saved.items.filter((i: Item) => i.event) : [];
    } catch (err) {
      console.error(`cloud outbox: ${o.file} cannot be read (${err}); it is now ${o.file}.bad, and its messages are in ${o.feed}`);
      try { renameSync(o.file, `${o.file}.bad`); } catch {}
      return [];
    }
  };
  let items = load();
  const save = () => {
    try {
      if (!items.length) return rmSync(o.file, { force: true });
      mkdirSync(dirname(o.file), { recursive: true });
      writeFileSync(`${o.file}.tmp`, JSON.stringify({ hub: o.hub, items }), { mode: 0o600 });
      renameSync(`${o.file}.tmp`, o.file);
    } catch (err) { console.error(`cloud outbox: ${err}`); }
  };

  const leftOut = (f: Attached) => {
    const at = local(f), name = basename(at).replace(/^\d{13}-/, "");
    if (!existsSync(at)) return L(`Not attached: ${name} is no longer on ${o.host}.`, `没能附上 ${name}：${o.host} 上已经没有这个文件了。`);
    const size = statSync(at).size, where = L(`It is on ${o.host}: ${at}`, `文件在 ${o.host} 上：${at}`);
    return size > MAX_MEDIA
      ? L(`Not attached: ${name} is ${Math.ceil(size / 1e6)} MB, and the app takes files of up to ${MAX_MEDIA / 1e6} MB. ${where}`, `没能附上 ${name}：它有 ${Math.ceil(size / 1e6)} MB，App 最多收 ${MAX_MEDIA / 1e6} MB 的文件。${where}`)
      : L(`Not attached: ${name} could not be uploaded. ${where}`, `没能附上 ${name}：上传没有成功。${where}`);
  };
  /** The event as the app gets it: with the Worker's copies of its files, and a word about each one that is missing. */
  const asSent = (e: Event, files: Attached[]): Event => {
    if (!files.length) return e;
    return { ...e, attachments: files.flatMap((f) => f.url ?? []), text: [e.text, ...files.filter((f) => !f.url).map(leftOut)].join("\n\n") };
  };
  /** In the place of a message the Worker refuses. A card keeps its choices, if it can go with them. */
  const inItsPlace = (e: Event): Event[] => {
    const short: Event = {
      id: `${e.id}-short`, ts: e.ts, from: "hub", kind: e.kind === "owner" ? "system" : e.kind, ref: e.ref, thread: e.thread, channel: e.channel, re: e.re, withdrawn: e.withdrawn,
      text: L(`A message${e.ref ? ` about ${e.ref}` : ""} could not be delivered to the app. It is on ${o.host}, in ${o.feed}`, `有一条${e.ref ? `关于 ${e.ref} 的` : ""}消息没能送到 App。原文在 ${o.host} 上：${o.feed}`),
    };
    return e.options?.length ? [{ ...short, options: e.options }, short] : [short];
  };

  const tryFile = async (f: Attached) => {
    if (!f.path.startsWith("/media/")) return void (f.url = f.path); // a link to somewhere else
    if (!existsSync(local(f)) || statSync(local(f)).size > MAX_MEDIA) return void (f.tries = TRIES);
    const r = await o.upload(local(f));
    if (r.ok) f.url = r.data.url;
    else f.tries = r.status === 413 ? TRIES : (f.tries ?? 0) + 1;
  };
  const send = async (item: Item): Promise<"sent" | "later" | "refused"> => {
    const files: Attached[] = (item.files ??= (item.event.attachments ?? []).map((path) => ({ path })));
    await Promise.all(files.filter((f) => !f.url).map(tryFile));
    if (files.length) save(); // what is up stays up
    if (files.some((f) => !f.url && f.tries! < TRIES)) return "later";
    const r = await o.post(asSent(item.event, files));
    if (r.ok) return "sent";
    for (const f of files) f.tries = 0; // the message does not get through either: it was not the file
    return refusal(r.status) ? "refused" : "later";
  };
  /** True when the item is done with. */
  const deliver = async (item: Item): Promise<boolean> => {
    const r = await send(item).catch((err) => { console.error(`cloud outbox: ${err}`); return "refused" as const; });
    if (r !== "refused") return r === "sent";
    item.tries = (item.tries ?? 0) + 1;
    if (item.tries < TRIES) return false;
    for (const e of inItsPlace(item.event)) {
      const short = await o.post(e);
      if (!short.ok && !refusal(short.status)) return false; // away for a moment: the choices get another try
      if (!short.ok || short.data?.dropped) continue; // dropped: over the daily budget, where nothing is stored and a yes means nothing
      console.error(`cloud outbox: the Worker refuses message ${item.event.id} (${item.event.ref ?? item.event.kind}); it is in ${o.feed}`);
      return true;
    }
    return false;
  };
  const dropOld = () => {
    const before = Date.now() - KEEP_DAYS * 86_400_000, n = items.length;
    items = items.filter((i) => !(Date.parse(i.event.ts) < before));
    if (items.length < n) console.error(`cloud outbox: ${n - items.length} messages older than ${KEEP_DAYS} days were not sent to the app; they are in ${o.feed}`);
  };

  // One flush at a time: a new message and the bridge's 3 s loop both call this, and two overlapping runs would send the same
  // message twice. The reset hangs off .finally (a microtask), never off the body: an empty queue drains synchronously, so a
  // try/finally inside would clear the flag before the assignment below stores it, and the queue would stall. What was said in
  // that same tick is why .finally looks again.
  let flushing: Promise<void> | null = null, failures = 0, next = -Infinity;
  const due = () => items.length > 0 && now() >= next;
  const flush = (): Promise<void> => (flushing ??= (async () => {
    while (due()) {
      dropOld();
      const item = items[0];
      if (item && (await deliver(item).catch((err) => { console.error(`cloud outbox: ${err}`); return false; }))) {
        items = items.filter((i) => i !== item);
        failures = 0;
      } else if (item) next = now() + Math.min(PAUSE * 2 ** failures++, LONGEST_PAUSE);
      save();
    }
  })().finally(() => { flushing = null; if (due()) void flush(); }));

  return {
    push(event: Event) { items.push({ event }); save(); void flush(); },
    /** Send what is waiting, unless the pause after a failure is not over. Never rejects. */
    flush,
    /** The Worker is back: no need to sit out the pause. */
    wake() { next = -Infinity; void flush(); },
  };
}
