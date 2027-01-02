// The team's messages on their way to the owner's app (backend/src/outbox.ts). The Worker is a function here and the clock a
// number, so nothing waits. Only the last test runs the bridge itself, with `fetch` and the socket replaced.
import { expect, onTestFinished, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { startCloudBridge } from "../src/cloud";
import { HOME_DIR } from "../src/core";
import { type Answer, createOutbox, LONGEST_PAUSE, PAUSE, TRIES, uploadMs } from "../src/outbox";
import { appendEvent, type Event, MEDIA, setMirror } from "../src/server";

const MINUTE = 60_000;
const no = (status: number): Answer => ({ ok: false, status });

/** The Worker, and a machine that talks to it. `post` and `upload` say what it answers; without an answer it takes everything. */
function fleet(worker: { post?: (e: Event) => Answer | void; upload?: (name: string) => Answer | void } = {}) {
  const home = mkdtempSync(join(tmpdir(), "zeno-outbox-")), file = join(home, "cloud-outbox.json"), media = join(home, "media");
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(media);
  const log = spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  const got: Event[] = [], uploads: string[] = [], asked: string[] = [];
  let clock = 0;
  /** The daemon starts (again), with what the one before left on disk. */
  const start = (hub = ["https://zeno.example", "key"]) => createOutbox({
    file, hub, host: "studio", media, feed: join(home, "feed"), now: () => clock,
    post: async (e) => {
      asked.push(e.text);
      const r = worker.post?.(JSON.parse(JSON.stringify(e))) ?? { ok: true, status: 200, data: {} };
      if (r.ok && !r.data?.dropped) got.push(e);
      return r;
    },
    upload: async (f) => { uploads.push(basename(f)); return worker.upload?.(basename(f)) ?? { ok: true, status: 200, data: { url: `/media/up-${basename(f)}` } }; },
  });
  let box = start(), n = 0;
  return {
    file, home, got, uploads, asked, worker,
    texts: () => got.map((e) => e.text),
    logged: () => log.mock.calls.flat().join("\n"),
    media: (name: string, size = 10) => { writeFileSync(join(media, name), ""); truncateSync(join(media, name), size); return `/media/${name}`; },
    say: async (text: string, e: Partial<Event> = {}) => { box.push({ id: `e${++n}`, ts: new Date().toISOString(), from: "dev@mac", kind: "notice", text, ...e }); await box.flush(); },
    /** The bridge looks every 3 s. */
    wait: async (ms: number) => { for (const end = clock + ms; clock < end; ) { clock += PAUSE; await box.flush(); } },
    wake: async () => { box.wake(); await box.flush(); },
    restart: async (hub?: string[]) => { box = start(hub); await box.flush(); },
  };
}

test("files the app cannot take stay here, the message names them, and the next ones follow", async () => {
  const f = fleet({ upload: (name) => (name === "refused.zip" ? no(413) : undefined) });
  await f.say("T-0001 is done", { attachments: [f.media("1767300000000-recording.mp4", 30_000_001), f.media("before.png"), f.media("refused.zip"), "/media/deleted.png"] });
  await f.say("D-0001 merge it?", { kind: "decision" });
  expect(f.got).toHaveLength(2);
  expect(f.got[0]!.attachments).toEqual(["/media/up-before.png"]);
  const [said, recording, zip, deleted] = f.texts()[0]!.split("\n\n");
  expect(said).toBe("T-0001 is done");
  expect(recording).toContain("recording.mp4");
  expect(recording).toContain("31 MB");
  expect(recording).toContain(join(f.home, "media", "1767300000000-recording.mp4"));
  expect(zip).toContain(join(f.home, "media", "refused.zip"));
  expect(deleted).toContain("deleted.png");
  expect(deleted).not.toContain(f.home); // it is not there any more
  expect(f.uploads).toEqual(["before.png", "refused.zip"]); // the recording is not even sent
});

test("a file that fails for now is tried again, and the files beside it are not uploaded again", async () => {
  let failures = 2;
  const f = fleet({ upload: (name) => (name === "slow.png" && failures-- > 0 ? no(502) : undefined) });
  await f.say("two pictures", { attachments: [f.media("slow.png"), f.media("ready.png")] });
  await f.say("next");
  expect(f.got).toEqual([]);
  await f.restart(); // and not after a restart either
  await f.wait(MINUTE);
  expect(f.got).toMatchObject([{ text: "two pictures", attachments: ["/media/up-slow.png", "/media/up-ready.png"] }, { text: "next" }]);
  expect(f.uploads).toEqual(["slow.png", "ready.png", "slow.png", "slow.png"]);
});

test.each([0, 403, 500])("a card whose picture fails again and again (%i) goes without it", async (status) => {
  const f = fleet({ upload: () => no(status) });
  await f.say("D-0001 which one?", { kind: "decision", ref: "D-0001", options: ["A: left", "B: right"], attachments: [f.media("both.png")] });
  await f.say("next");
  await f.wait(MINUTE);
  expect(f.uploads).toHaveLength(TRIES);
  expect(f.got).toMatchObject([{ id: "e1", kind: "decision", options: ["A: left", "B: right"], attachments: [] }, { text: "next" }]);
  expect(f.texts()[0]).toStartWith("D-0001 which one?\n\n");
  expect(f.texts()[0]).toContain("both.png");
});

test.each([0, 401, 408, 429, 500, 502, 403])("while the Worker takes nothing at all (%i) everything is kept, at the cost of few requests", async (status) => {
  let down = true;
  const f = fleet({ post: () => (down ? no(status) : undefined), upload: () => (down ? no(status) : undefined) });
  await f.say("T-0001 is done", { attachments: [f.media("shot.png")] });
  await f.say("D-0001 merge it?", { kind: "decision" });
  await f.wait(24 * 60 * MINUTE);
  expect(f.got).toEqual([]);
  expect(f.asked.length + f.uploads.length).toBeLessThan(1000);
  down = false;
  await f.wait(LONGEST_PAUSE);
  expect(f.got).toMatchObject([{ text: "T-0001 is done", attachments: ["/media/up-shot.png"] }, { text: "D-0001 merge it?" }]);
});

test("failed uploads from the time the Worker was away do not count against a file", async () => {
  let down = true, once = true;
  const f = fleet({ post: () => (down ? no(0) : undefined), upload: () => (down || (once && !(once = false)) ? no(0) : undefined) });
  await f.say("one", { attachments: [f.media("shot.png")] });
  while (!f.asked.length) await f.wait(PAUSE); // as often as it takes to try the message without it
  down = false; // and then its upload fails once more
  await f.wait(LONGEST_PAUSE);
  expect(f.got).toMatchObject([{ text: "one", attachments: ["/media/up-shot.png"] }]);
});

test("the pause is short again after a success, and over when the Worker is back", async () => {
  let down = true;
  const f = fleet({ post: () => (down ? no(0) : undefined) });
  await f.say("one");
  await f.wait(60 * MINUTE);
  down = false;
  await f.wake();
  expect(f.texts()).toEqual(["one"]);
  down = true;
  await f.say("two");
  down = false;
  await f.wait(PAUSE);
  expect(f.texts()).toEqual(["one", "two"]);
});

test.each([400, 403, 413, 422, 500])("a message the Worker refuses (%i) does not hold up the others, and the app hears of it", async (status) => {
  const f = fleet({ post: (e) => (e.text === "refused" ? no(status) : undefined) });
  await f.say("refused", { ref: "T-0001" });
  await f.say("next");
  expect(f.got).toEqual([]);
  await f.wait(MINUTE);
  expect(f.asked.filter((t) => t === "refused")).toHaveLength(TRIES);
  expect(f.got).toMatchObject([{ id: "e1-short", ref: "T-0001" }, { text: "next" }]);
  expect(f.texts()[0]).toContain(join(f.home, "feed"));
  expect(f.logged()).toContain("e1");
  expect(existsSync(f.file)).toBe(false);
});

test.each([0, 401, 408, 429, 502, 503])("no answer, or one that says nothing about the message (%i), is no refusal", async (status) => {
  let tries = 0;
  const f = fleet({ post: (e) => (e.text === "one" && tries++ < 2 * TRIES ? no(status) : undefined) }); // anything else would get through
  await f.say("one");
  await f.say("two");
  await f.wait(60 * MINUTE);
  expect(f.texts()).toEqual(["one", "two"]);
});

test("a refused card keeps its choices, unless it is refused for them", async () => {
  const f = fleet({ post: (e) => (/refused/.test(`${e.text} ${e.options}`) ? no(403) : undefined) });
  await f.say("refused", { kind: "decision", ref: "D-0001", options: ["A: yes"] });
  await f.say("D-0002", { kind: "decision", ref: "D-0002", options: ["A: refused"] });
  await f.wait(2 * MINUTE);
  expect(f.got.map((e) => [e.kind, e.ref, e.options])).toEqual([["decision", "D-0001", ["A: yes"]], ["decision", "D-0002", undefined]]);
});

test("the short message keeps what it is for: the choices through a moment without the Worker, and that a card was withdrawn", async () => {
  let asked = 0;
  const f = fleet({ post: (e) => (/refused/.test(e.text) ? no(403) : e.options && !asked++ ? no(0) : undefined) });
  await f.say("refused", { kind: "decision", ref: "D-0001", options: ["A: yes"] });
  await f.say("refused too", { kind: "system", ref: "D-0001", withdrawn: "merged" });
  await f.wait(5 * MINUTE);
  expect(f.got.map((e) => [e.ref, e.options ?? e.withdrawn])).toEqual([["D-0001", ["A: yes"]], ["D-0001", "merged"]]);
});

test("over the daily budget the Worker says yes and stores nothing: no reason to give a message up", async () => {
  let over = true;
  const f = fleet({ post: (e) => (!over ? undefined : e.text === "result" ? no(500) : { ok: true, status: 200, data: { dropped: "write budget" } }) });
  await f.say("result");
  await f.wait(60 * MINUTE);
  over = false;
  await f.wait(LONGEST_PAUSE);
  expect(f.texts()).toEqual(["result"]);
});

test("a message of a wrong shape does not hold up the others", async () => {
  const f = fleet();
  await f.say("odd", { attachments: [null] as any });
  await f.say("next");
  await f.wait(MINUTE);
  expect(f.got).toMatchObject([{ id: "e1-short" }, { text: "next" }]);
});

test("what was not up when the daemon stopped goes up at its next start, and once", async () => {
  let down = true;
  const f = fleet({ post: () => (down ? no(0) : undefined) });
  await f.say("one");
  await f.say("two");
  if (process.platform !== "win32") expect(statSync(f.file).mode & 0o777).toBe(0o600);
  await f.restart(); // still down
  down = false;
  await f.restart();
  await f.restart();
  expect(f.texts()).toEqual(["one", "two"]);
  expect(existsSync(f.file)).toBe(false);
});

test("the messages stay with their hub: at its new address too, and never in another one", async () => {
  let down = true;
  const f = fleet({ post: () => (down ? no(0) : undefined) });
  await f.say("one");
  down = false;
  await f.restart(["https://other.example", "other key"]);
  expect(f.got).toEqual([]);
  await f.restart(["https://moved.example", "key"]);
  expect(f.texts()).toEqual(["one"]);
});

test("a file that cannot be read is put aside, with a word in the log", async () => {
  const f = fleet();
  for (const broken of ["", "\0\0\0\0", '{"hub":["key"],"items":[{"ev', "null"]) {
    writeFileSync(f.file, broken);
    await f.restart();
    expect(readFileSync(`${f.file}.bad`, "utf8")).toBe(broken);
    expect(existsSync(f.file)).toBe(false);
  }
  expect(f.logged()).toContain(`${f.file}.bad`);
  await f.say("one");
  expect(f.texts()).toEqual(["one"]);
});

test("old news is not told after months, and no card whose end went by another machine", async () => {
  let down = true;
  const f = fleet({ post: () => (down ? no(0) : undefined) });
  await f.say("old", { ts: "2020-01-01T00:00:00.000Z" }); // dropped before it is ever asked about
  await f.say("old card", { ts: "2020-01-01T00:00:00.000Z", kind: "decision" });
  await f.say("new");
  down = false;
  await f.restart();
  expect(f.texts()).toEqual(["new"]);
  expect(f.logged()).toContain("older than 30 days");
});

test("a large file gets the time a slow line needs", () => {
  expect(uploadMs(0)).toBe(MINUTE);
  expect(uploadMs(30_000_000)).toBe(5 * MINUTE);
});

test("the bridge sends what is on disk and what is said, each with its files", async () => {
  const real = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket }, asked: string[] = [], events: Event[] = [];
  const url = "http://127.0.0.1:1"; // the bridge's timers outlive this test
  let twoUp!: () => void;
  const two = new Promise<void>((r) => (twoUp = r));
  onTestFinished(() => { Object.assign(globalThis, real); setMirror(() => {}); });
  Object.assign(globalThis, {
    WebSocket: class {},
    fetch: async (to: string, init: RequestInit) => {
      const path = new URL(to).pathname;
      if (path === "/api/media") {
        const sent = (init.body as FormData).get("file") as File;
        asked.push(`${new Headers(init.headers).get("authorization")} ${new Headers(init.headers).get("content-type")} ${sent.name} ${sent.size}`);
        return Response.json({ url: "/media/up.png" });
      }
      if (path === "/api/events") { events.push(JSON.parse(init.body as string)); if (events.length === 2) twoUp(); }
      return Response.json(path === "/api/host/inbox" ? { items: [] } : { watchers: 0 });
    },
  });
  mkdirSync(MEDIA, { recursive: true });
  mkdirSync(HOME_DIR, { recursive: true });
  writeFileSync(join(MEDIA, "shot.png"), "12345");
  writeFileSync(join(HOME_DIR, "cloud-outbox.json"), JSON.stringify({ hub: [url], items: [{ event: { id: "e1", ts: new Date().toISOString(), from: "hub", kind: "notice", text: "before the restart" } }] }));
  startCloudBridge({ cloud: { url: `${url}/`, poll_seconds: 600 }, server: { token: "t" }, host: { name: "studio" } } as any);
  appendEvent({ from: "dev@mac", kind: "notice", text: "after it", attachments: ["/media/shot.png"] });
  await two;
  expect(events).toMatchObject([{ id: "e1", text: "before the restart" }, { text: "after it", attachments: ["/media/up.png"] }]);
  expect(asked).toEqual(["Bearer t null shot.png 5"]); // fetch itself names the form's type
});
