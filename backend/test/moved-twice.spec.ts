// Two computers move the same task at the same moment, or one moves it while the other writes on it. Whoever comes first, and
// whether the other one notices with its commit or with a pull before it: after a sync the task is in one folder, the same one
// on both, and the owner's words are in it (backend/src/task-copies.ts).
import { afterAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sync from "../src/sync";
import { docText, joinCopies } from "../src/task-copies";

const W = mkdtempSync(join(tmpdir(), "moved-twice-")), timing = { ...sync.syncTiming }, host = process.env.HUB_HOST;
const DIRS = ["proposed", "inbox", "active", "waiting", "blocked", "failed", "done", "rejected"];
type Meta = Record<string, string | undefined>;
type Move = { to: string; meta?: Meta; add?: string };
let n = 0, real: sync.Transport, homes: Record<"a" | "b", string>, home = "";
beforeEach(async () => {
  const dir = join(W, String(++n));
  homes = { a: join(dir, "a", "data"), b: join(dir, "b", "data") };
  for (const h of Object.values(homes)) mkdirSync(h, { recursive: true });
  real = await sync.fakeTransport(join(dir, "worker.sqlite"), "test");
  Object.assign(sync.syncTiming, { pullMinMs: 0, lazyPushMs: 0 });
});
afterAll(() => { sync.setTransport(null); Object.assign(sync.syncTiming, timing); if (host === undefined) delete process.env.HUB_HOST; else process.env.HUB_HOST = host; try { rmSync(W, { recursive: true, force: true }); } catch {} }); // Windows keeps the open worker.sqlite locked

const as = (h: "a" | "b") => { process.env.HUB_HOST = h; home = homes[h]; sync.setSyncData(home); sync.setTransport(real); };
const at = (dir: string) => join(home, "tasks", dir, "T-0001.md");
const where = () => DIRS.filter((d) => existsSync(at(d)));
const write = (dir: string, meta: Meta, body: string) => { mkdirSync(join(at(dir), ".."), { recursive: true }); writeFileSync(at(dir), `---\n${Object.entries(meta).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n${body.trimEnd()}\n`); };
const read = (dir: string) => { const [, head, body] = readFileSync(at(dir), "utf8").split(/^---\n/m); return { meta: Object.fromEntries(head!.trim().split("\n").map((l) => l.split(/: (.*)/).slice(0, 2))) as Record<string, string>, body: body! }; };
const move = ({ to, meta = {}, add = "" }: Move) => { const from = where()[0]!, t = read(from); rmSync(at(from)); write(to, { ...t.meta, ...meta }, t.body.trimEnd() + (add ? `\n\n${add}\n` : "")); };

/** Both change the task without knowing of the other, `first` goes up first. What both end up with. */
async function race(start: { dir: string; meta?: Meta; body?: string }, a: Move, b: Move, first: "a" | "b", notices: "commit" | "pull") {
  const second = first === "a" ? "b" : "a";
  as("a"); write(start.dir, { id: "T-0001", title: "Water the plants", ...start.meta }, start.body ?? "Every Friday."); await sync.commitPush("new");
  as("b"); await sync.pull();
  as("a"); move(a); as("b"); move(b);
  as(first); expect(await sync.commitPush("first")).toBe(true);
  as(second); if (notices === "pull") await sync.pull();
  await sync.commitPush("second"); await sync.commitPush("tick");
  const seen: unknown[] = [];
  for (const h of ["a", "b", "a"] as const) { as(h); await sync.pull(); await sync.commitPush("tick"); expect(where()).toHaveLength(1); seen.push([where()[0], readFileSync(at(where()[0]!), "utf8")]); }
  expect(seen[1]).toEqual(seen[0]); expect(seen[2]).toEqual(seen[0]);
  const cloud = ((await real("/api/files/changes?since=0"))!.json.files as { path: string; deleted: boolean }[]).filter((f) => !f.deleted && f.path.includes("T-0001"));
  expect(cloud).toHaveLength(1);
  return { dir: where()[0]!, ...read(where()[0]!) };
}

const claimed: Meta = { claimed_by: "b", started: "2027-01-01T09:00:00Z" };
const running = { dir: "active", meta: claimed };
const claim: Move = { to: "active", meta: claimed };
const words = "## Owner follow-up 2027-01-01T09:05:00Z\n> only the small ones";
const ran = (status: string) => ({ meta: { status, finished: "2027-01-01T09:06:00Z" }, add: `## Run 2027-01-01T09:06:00Z · b · claude\n**${status}** — watered them all` });
type Case = { name: string; start: Parameters<typeof race>[0]; a: Move; b: Move; end: string | Record<"a" | "b", string>; check?: (t: Awaited<ReturnType<typeof race>>, first: "a" | "b") => void };

const cases: Case[] = [
  { name: "cancelled here, started there", start: { dir: "inbox" }, a: { to: "rejected", meta: { cancelled: "2027-01-01T09:00:01Z" }, add: "## Cancelled 2027-01-01T09:00:01Z\nThe owner cancelled this task." }, b: claim,
    end: { a: "rejected", b: "active" }, check: (t, first) => { if (first === "b") expect([t.meta.stop, t.meta.claimed_by, t.body.includes("Cancelled")]).toEqual(["cancel", "b", false]); } },
  { name: "marked done here, started there", start: { dir: "inbox" }, a: { to: "done", meta: { finished: "2027-01-01T09:00:01Z" }, add: "## Done 2027-01-01T09:00:01Z\nThe owner marked this task done (finished it himself)." }, b: claim,
    end: { a: "done", b: "active" }, check: (t, first) => { if (first === "b") expect(t.meta.stop).toBe("finish"); } },
  { name: "paused here, started there", start: { dir: "inbox" }, a: { to: "waiting", meta: { paused: "2027-01-01T09:00:01Z", paused_from: "inbox" } }, b: claim,
    end: { a: "waiting", b: "active" }, check: (t, first) => { if (first === "b") expect(t.meta.stop).toBe("pause"); } },
  { name: "the owner writes on a queued task, started there", start: { dir: "inbox" }, a: { to: "inbox", add: words, meta: { priority: "urgent" } }, b: claim,
    end: { a: "inbox", b: "active" }, check: (t) => { expect(t.body).toContain("> only the small ones"); expect(t.meta.priority).toBe("urgent"); } },
  { name: "queued again here, finished there", start: running, a: { to: "inbox", meta: { claimed_by: undefined, requeued: "2027-01-01T09:06:00Z" } }, b: { to: "done", ...ran("done") },
    end: "done", check: (t) => expect(t.body).toContain("watered them all") },
  { name: "the owner writes on a running task, finished there", start: running, a: { to: "active", add: words, meta: { stop: "steer" } }, b: { to: "done", ...ran("done") },
    end: "inbox", check: (t) => { expect(t.body).toContain("watered them all"); expect(t.body.indexOf("> only the small ones")).toBeGreaterThan(t.body.indexOf("watered")); expect([t.meta.claimed_by, t.meta.status, t.meta.finished, t.meta.stop, t.meta.resumed]).toEqual([undefined, undefined, undefined, undefined, "yes"] as never); } },
  { name: "the owner writes on a running task, which parks itself", start: running, a: { to: "active", add: words }, b: { to: "waiting", ...ran("waiting"), meta: { status: "waiting", wake_at: "2027-01-02T09:00:00Z" } },
    end: "inbox", check: (t) => { expect(t.body).toContain("> only the small ones"); expect(t.meta.wake_at).toBeUndefined(); } },
  { name: "the owner corrects an answer of a running task, queued again there", start: { dir: "active", meta: { ...claimed, gate_override: "D-0001" } }, a: { to: "active", meta: { gate_override: undefined }, add: "## Owner correction to D-0001 (owner)\nnot the cactus" }, b: { to: "inbox", meta: { claimed_by: undefined } },
    end: "inbox", check: (t) => { expect(t.body).toContain("not the cactus"); expect(t.meta.gate_override).toBeUndefined(); } },
  { name: "the owner stops a running task, which parks itself", start: running, a: { to: "active", meta: { stop: "cancel" } }, b: { to: "waiting", ...ran("waiting") },
    end: "waiting", check: (t) => expect(t.meta.stop).toBe("cancel") }, // the primary closes it with its next tick
  { name: "the owner stops a running task, finished there", start: running, a: { to: "active", meta: { stop: "cancel" } }, b: { to: "done", ...ran("done") },
    end: "done", check: (t) => expect(t.meta.stop).toBeUndefined() },
  { name: "the owner writes, then cancels, and the run fails meanwhile", start: running, a: { to: "active", add: words, meta: { stop: "cancel" } }, b: { to: "failed", ...ran("failed") },
    end: "failed", check: (t) => expect(t.body).toContain("> only the small ones") }, // kept, and not started again
  { name: "the owner cancels while the run takes up their words", start: { dir: "active", meta: { ...claimed, stop: "steer" } }, a: { to: "active", meta: { stop: "cancel" } }, b: { to: "active", meta: { stop: undefined, input_tokens: "1200" } },
    end: "active", check: (t) => expect(t.meta.stop).toBe("cancel") },
  { name: "the owner pauses a running task, which asks him", start: running, a: { to: "active", meta: { stop: "pause" } }, b: { to: "blocked", ...ran("needs_decision") },
    end: "blocked", check: (t) => expect(t.meta.stop).toBeUndefined() },
  { name: "the owner writes on it, a run notes its progress", start: running, a: { to: "active", add: words, meta: { stop: "steer" } }, b: { to: "active", meta: { input_tokens: "1200" } },
    end: "active", check: (t) => { expect(t.body).toContain("> only the small ones"); expect(t.meta.stop).toBe("steer"); } },
  { name: "cancelled here, finished there", start: running, a: { to: "rejected", meta: { claimed_by: undefined, cancelled: "2027-01-01T09:06:00Z" }, add: "## Cancelled 2027-01-01T09:06:00Z\nThe owner cancelled this task." }, b: { to: "done", ...ran("done") },
    end: "rejected", check: (t) => expect(t.body).toContain("watered them all") },
  { name: "two words of the owner wake it", start: { dir: "waiting" }, a: { to: "inbox", add: words }, b: { to: "inbox", add: "## Owner follow-up 2027-01-01T09:05:30Z\n> and the herbs" },
    end: "inbox", check: (t) => { expect(t.body).toContain("> only the small ones"); expect(t.body).toContain("> and the herbs"); } },
];
for (const c of cases) for (const first of ["a", "b"] as const) for (const notices of ["commit", "pull"] as const)
  test(`${c.name}: one task (${first === "a" ? "here" : "there"} first, noticed with the ${notices})`, async () => {
    const t = await race(c.start, c.a, c.b, first, notices);
    expect(t.dir).toBe(typeof c.end === "string" ? c.end : c.end[first]);
    expect(t.meta.title).toBe("Water the plants");
    expect(t.body).toContain("Every Friday.");
    c.check?.(t, first);
  });

test("a move whose answer got lost, and what was done since, is one task too", async () => {
  as("a"); write("active", { id: "T-0001", title: "Water the plants", ...claimed }, "Every Friday."); await sync.commitPush("new");
  move({ to: "waiting", ...ran("waiting") });
  sync.setTransport(async (p, i) => { const r = await real(p, i); return p === "/api/files/commit" ? null : r; });
  expect(await sync.commitPush("parked")).toBe(false);
  as("a"); move({ to: "inbox", add: words });
  await sync.pull(); await sync.commitPush("woken");
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect(where()).toEqual(["inbox"]); expect(read("inbox").body).toContain("> only the small ones"); }
});

test("a pull that stops between two pages loses no words, and no second copy goes up before the rest is here", async () => {
  as("a"); write("inbox", { id: "T-0001", title: "Water the plants" }, "Every Friday."); await sync.commitPush("new");
  as("b"); await sync.pull(); move({ to: "inbox", add: words });
  as("a"); move(claim); await sync.commitPush("claim");
  const onePage = (pages: number): sync.Transport => async (p, i) => (p.includes("/changes") && pages-- <= 0 ? null : real(p.includes("/changes") ? `${p}&limit=1` : p, i));
  as("b"); sync.setTransport(onePage(1));
  expect(await sync.pull()).toBe(false);
  expect(read("inbox").body).toContain("> only the small ones"); // where the task went is on the next page
  expect(await sync.commitPush("tick")).toBe(false);
  sync.setTransport(onePage(9)); expect(await sync.commitPush("tick")).toBe(true);
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect(where()).toEqual(["active"]); expect(read("active").body).toContain("> only the small ones"); }
});

/** The Worker stores the commit, and its answer never arrives. */
const unanswered = async (msg: string, opts?: Parameters<typeof sync.commitPush>[1]) => { sync.setTransport(async (p, i) => { const r = await real(p, i); return p === "/api/files/commit" ? null : r; }); expect(await sync.commitPush(msg, opts)).toBe(false); sync.setTransport(real); };
/** A start of the task here that cannot be sent, and is undone (core.ts claim). */
const startOffline = async () => { const was = readFileSync(at("inbox")); move(claim); sync.setTransport(async () => null); await sync.commitPush("claim", { takenBack: ["tasks/active/T-0001.md", "tasks/inbox/T-0001.md"] }); sync.setTransport(real); rmSync(at("active")); writeFileSync(at("inbox"), was); };

test("a cancel whose answer got lost, and the owner's words since: the task is there, once", async () => {
  as("a"); write("inbox", { id: "T-0001", title: "Water the plants" }, "Every Friday."); await sync.commitPush("new"); await sync.pull();
  move({ to: "rejected", meta: { cancelled: "2027-01-01T09:00:01Z" } }); await unanswered("cancel");
  move({ to: "inbox", meta: { cancelled: undefined }, add: words }); await startOffline();
  await sync.pull(); await sync.commitPush("tick");
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect(where()).toEqual(["inbox"]); expect(read("inbox").body).toContain("> only the small ones"); }
});

test("words whose answer got lost are in the task once, also after a start that could not be sent", async () => {
  as("a"); write("inbox", { id: "T-0001", title: "Water the plants" }, "Every Friday."); await sync.commitPush("new"); await sync.pull();
  move({ to: "inbox", add: words }); await unanswered("words"); await startOffline();
  move({ to: "inbox", add: "## Owner follow-up 2027-01-01T09:07:00Z\n> and the herbs" }); await sync.pull(); await sync.commitPush("tick");
  expect([read("inbox").body.split("> only the small ones").length, read("inbox").body.split("> and the herbs").length]).toEqual([2, 2]);
});

test("a Worker restored from an older copy does not bring a task back to the folder it has left", async () => {
  as("a"); write("inbox", { id: "T-0001", title: "Water the plants" }, "Every Friday."); await sync.commitPush("new");
  const older = await sync.fakeTransport(join(W, String(n), "older.sqlite"), "test"), body = Buffer.from(readFileSync(at("inbox"))).toString("base64");
  await older("/api/files/commit", { method: "POST", body: { msg: "copy", changes: [{ path: "tasks/inbox/T-0001.md", base_version: 0, content: body }] } });
  move({ to: "done", ...ran("done") }); await sync.commitPush("done"); await sync.pull();
  sync.setTransport(older); write("done", { ...read("done").meta, channels: "home" }, read("done").body);
  await sync.commitPush("more"); await sync.commitPush("tick");
  expect(where()).toEqual(["done"]);
  sync.setSyncData(homes.b); sync.setTransport(older); home = homes.b; await sync.pull();
  expect(where()).toEqual(["done"]);
});

test("the owner's words are one section, whatever line for the agent follows them", () => {
  const doc = (body: string, meta = {}) => docText({ id: "T-0001", ...meta }, body), said = `Every Friday.\n\n${words}`;
  const noted = { dir: "inbox", text: doc(`${said}\n\nReopened by the owner's message above: act on it now.`) };
  expect(joinCopies({ dir: "active", text: doc("Every Friday.") }, { dir: "active", text: doc(said) }, noted)).toBe(noted);
  // a cancel that both know of does not count as news, and the task stays ended all the same
  const ended = { dir: "done", text: doc("Every Friday.") };
  expect(joinCopies({ dir: "active", text: doc("Every Friday.", { stop: "cancel" }) }, { dir: "active", text: doc(said, { stop: "cancel" }) }, ended)).toMatchObject({ dir: "done" });
});

test("two tasks that got the same number, and files that are no task, are not made one", () => {
  const doc = (created: string, body: string) => docText({ id: "T-0001", created }, body);
  expect(joinCopies(undefined, { dir: "done", text: doc("2027-01-01T09:00:00Z", "Water the plants") }, { dir: "inbox", text: doc("2027-01-01T10:00:00Z", "Feed the cat") })).toBeUndefined();
  expect(joinCopies(undefined, { dir: "done", text: "a note\n" }, { dir: "inbox", text: "another\n" })).toBeUndefined();
});
