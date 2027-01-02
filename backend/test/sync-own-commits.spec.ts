// A machine's own commits come back to it with its next pull. What it has written since then stays, also when the answer to
// the commit never arrived (the connection dropped, the laptop went to sleep), and another machine's change still wins,
// also when it happens to be the same as something this machine once sent.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sync from "../src/sync";

const W = mkdtempSync(join(tmpdir(), "own-commits-")), timing = { ...sync.syncTiming }, host = process.env.HUB_HOST;
let n = 0, real: sync.Transport, homes: Record<"a" | "b", string>;
beforeEach(async () => { // a Worker and two machines of its own for every test
  const dir = join(W, String(++n));
  homes = { a: join(dir, "a", "data"), b: join(dir, "b", "data") };
  for (const h of Object.values(homes)) mkdirSync(h, { recursive: true });
  real = await sync.fakeTransport(join(dir, "worker.sqlite"), "test");
  Object.assign(sync.syncTiming, { pullMinMs: 0, lazyPushMs: 0 });
  as("a");
});
afterAll(() => { sync.setTransport(null); Object.assign(sync.syncTiming, timing); if (host === undefined) delete process.env.HUB_HOST; else process.env.HUB_HOST = host; try { rmSync(W, { recursive: true, force: true }); } catch {} }); // Windows keeps the open worker.sqlite locked

let home = "";
/** Work on this machine from here on; its name goes out with every commit. */
const as = (h: "a" | "b") => { process.env.HUB_HOST = h; home = homes[h]; sync.setSyncData(home); sync.setTransport(real); };
const put = (rel: string, s: string) => { const f = join(home, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, s); };
const get = (rel: string) => readFileSync(join(home, rel), "utf8");
const has = (rel: string) => existsSync(join(home, rel));
const remove = (rel: string) => unlinkSync(join(home, rel));
/** The Worker stores the commit, and its answer never arrives. */
const unanswered = async (msg: string, opts?: Parameters<typeof sync.commitPush>[1]) => {
  sync.setTransport(async (p, i) => { const r = await real(p, i); return p === "/api/files/commit" ? null : r; });
  expect(await sync.commitPush(msg, opts)).toBe(false);
  sync.setTransport(real);
};
/** Nothing gets through. */
const offline = async (msg: string) => { sync.setTransport(async () => null); await sync.commitPush(msg); sync.setTransport(real); };

test("an edit after an unanswered commit goes on top of it", async () => {
  put("config.toml", "a = 1\n"); await sync.commitPush("first");
  put("config.toml", "a = 2\n"); await unanswered("a");
  put("config.toml", "a = 2\nb = 1\n"); await offline("b");
  put("config.toml", "a = 2\nb = 2\n");
  expect(await sync.commitPush("b again")).toBe(true);
  expect(get("config.toml")).toBe("a = 2\nb = 2\n");
  as("b"); await sync.pull();
  expect(get("config.toml")).toBe("a = 2\nb = 2\n");
});

test("a change taken back by hand after an unanswered commit stays taken back", async () => {
  put("config.toml", "a = 1\n"); await sync.commitPush("first");
  put("config.toml", "a = 2\n"); await unanswered("on");
  put("config.toml", "a = 1\n"); await sync.pull();
  expect(await sync.commitPush("off")).toBe(true);
  as("b"); await sync.pull();
  expect(get("config.toml")).toBe("a = 1\n");
});

test("journal lines go up once, whoever wrote in between", async () => {
  const day = "journal/2027-01-01.md";
  put(day, "# Journal 2027-01-01\n\n- 09:00 one\n"); await sync.commitPush("one");
  appendFileSync(join(home, day), "- 09:01 two\n"); await unanswered("two");
  appendFileSync(join(home, day), "- 09:02 three\n"); expect(await sync.commitPush("three")).toBe(true);
  expect(get(day)).toBe("# Journal 2027-01-01\n\n- 09:00 one\n- 09:01 two\n- 09:02 three\n");
  appendFileSync(join(home, day), "- 09:03 four\n"); await unanswered("four");
  as("b"); await sync.pull(); appendFileSync(join(home, day), "- 09:04 five\n"); await sync.commitPush("five");
  as("a"); appendFileSync(join(home, day), "- 09:05 six\n"); expect(await sync.commitPush("six")).toBe(true);
  expect(get(day).match(/one|two|three|four|five|six/g)!.sort()).toEqual(["five", "four", "one", "six", "three", "two"]);
});

test("what was written offline comes out whole beside another machine's lines, its blank and repeated lines too", async () => {
  const f = "memory/lessons.md", part = (what: string) => `\n## ${what}\n\nRun:\n\n\`\`\`sh\n${what}\n\`\`\`\n`;
  put(f, "# Lessons\n"); await sync.commitPush("first");
  appendFileSync(join(home, f), part("make")); await offline("mine");
  as("b"); await sync.pull(); appendFileSync(join(home, f), part("test")); await sync.commitPush("theirs");
  as("a"); expect(await sync.commitPush("mine again")).toBe(true);
  expect(get(f)).toBe(`# Lessons\n${part("test")}${part("make")}`);
  // stored without an answer, and another machine went on from it: the part that arrived goes up once, the rest whole
  appendFileSync(join(home, f), part("lint")); await unanswered("more");
  as("b"); await sync.pull(); appendFileSync(join(home, f), part("ship")); await sync.commitPush("theirs too");
  as("a"); appendFileSync(join(home, f), part("lint twice")); expect(await sync.commitPush("more again")).toBe(true);
  expect(get(f)).toBe(`# Lessons\n${["test", "make", "lint", "ship", "lint twice"].map(part).join("")}`);
});

test("what was sent without a last line end goes up once too", async () => {
  const f = "memory/lessons.md";
  put(f, "# L\n"); await sync.commitPush("first");
  put(f, "# L\none\ntwo"); await unanswered("mine");
  as("b"); await sync.pull(); appendFileSync(join(home, f), "\ntheirs\n"); await sync.commitPush("theirs");
  as("a"); appendFileSync(join(home, f), "\nthree\n"); expect(await sync.commitPush("mine again")).toBe(true);
  expect(get(f).split("\n").filter(Boolean)).toEqual(["# L", "one", "two", "theirs", "three"]);
});

test("a claim taken back is not mistaken for an earlier move that got no answer", async () => {
  const [inbox, active, waiting] = ["inbox", "active", "waiting"].map((d) => `tasks/${d}/T-0001.md`);
  put(inbox, "work\n"); await sync.commitPush("new");
  remove(inbox); put(waiting, "work\n"); await offline("parked");
  remove(waiting); put(inbox, "work, woken\n"); await offline("woken");
  remove(inbox); put(active, "work, claimed\n"); await unanswered("claim", { takenBack: [active, inbox] });
  sync.revertLocal([active, inbox]); if (!has(inbox)) put(inbox, "work, woken\n");
  await sync.pull(); await sync.commitPush("next");
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect([has(inbox), has(active)]).toEqual([false, true]); }
});

test("a task moved on after an unanswered commit does not come back to its old folder", async () => {
  put("tasks/active/T-0001.md", "run 1\n"); await sync.commitPush("claim");
  put("tasks/active/T-0001.md", "run 1, note\n"); await unanswered("note");
  remove("tasks/active/T-0001.md"); put("tasks/done/T-0001.md", "done\n");
  expect(await sync.commitPush("done")).toBe(true);
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect([has("tasks/active/T-0001.md"), has("tasks/done/T-0001.md")]).toEqual([false, true]); }
});

for (const answered of [true, false]) test(`a path that is used again after its deletion stays (the deletion was ${answered ? "" : "not "}answered)`, async () => {
  put("tasks/inbox/T-0001.md", "work\n"); await sync.commitPush("new task"); await sync.pull();
  remove("tasks/inbox/T-0001.md"); put("tasks/active/T-0001.md", "work, claimed\n");
  if (answered) expect(await sync.commitPush("claim")).toBe(true); else await unanswered("claim");
  remove("tasks/active/T-0001.md"); put("tasks/inbox/T-0001.md", "work\n"); await offline("requeue");
  expect(await sync.pull()).toBe(true);
  expect(await sync.commitPush("tick")).toBe(true);
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect([has("tasks/active/T-0001.md"), has("tasks/inbox/T-0001.md") && get("tasks/inbox/T-0001.md")]).toEqual([false, "work\n"]); }
});

test("another machine's change after an unanswered commit wins, as it does over any edit", async () => {
  put("config.toml", "a = 1\n"); await sync.commitPush("first");
  put("config.toml", "a = 2\n"); await unanswered("second");
  as("b"); await sync.pull(); put("config.toml", "a = 3\n"); expect(await sync.commitPush("theirs")).toBe(true);
  as("a"); put("config.toml", "a = 4\n");
  expect(await sync.commitPush("mine")).toBe(false);
  expect(get("config.toml")).toBe("a = 3\n");
  // and a file they deleted is gone here too, although this machine once deleted that path itself
  put("notes.md", "x\n"); await sync.commitPush("new"); remove("notes.md"); await sync.commitPush("gone"); put("notes.md", "y\n"); await sync.commitPush("new again");
  as("b"); await sync.pull(); remove("notes.md"); expect(await sync.commitPush("gone by b")).toBe(true);
  as("a"); await sync.pull();
  expect(has("notes.md")).toBe(false);
});

test("a claim that got no answer is undone here, and its own copy still arrives", async () => {
  put("tasks/inbox/T-0001.md", "work\n"); await sync.commitPush("new task"); await sync.pull();
  remove("tasks/inbox/T-0001.md"); put("tasks/active/T-0001.md", "work, claimed by a\n");
  const takenBack = ["tasks/active/T-0001.md", "tasks/inbox/T-0001.md"];
  await unanswered("claim", { takenBack }); sync.revertLocal(takenBack); // what core.claim does on false
  expect(has("tasks/inbox/T-0001.md")).toBe(true);
  await sync.pull(); // the claim was stored: the queued copy goes, as another machine may not start it
  expect([has("tasks/inbox/T-0001.md"), has("tasks/active/T-0001.md")]).toEqual([false, true]);
});

test("the same change made later by another machine is theirs, and nothing is remembered past a complete pull", async () => {
  put("config.toml", "a = 1\n"); await sync.commitPush("first"); await sync.pull();
  put("config.toml", "a = 2\n"); await offline("on"); put("config.toml", "a = 1\n"); // tried while offline, and taken back
  expect(sync._test.loadState().sent).toBeDefined();
  expect(await sync.pull()).toBe(true);
  expect(sync._test.loadState().sent).toBeUndefined();
  as("b"); await sync.pull(); put("config.toml", "a = 2\n"); expect(await sync.commitPush("on")).toBe(true);
  as("a"); await sync.pull(); await sync.commitPush("tick");
  as("b"); await sync.pull();
  expect(get("config.toml")).toBe("a = 2\n");
});

test("a task that another machine claims while this one is offline does not go back to the queue", async () => {
  put("tasks/inbox/T-0001.md", "work\n"); await sync.commitPush("new task"); await sync.pull();
  remove("tasks/inbox/T-0001.md"); put("tasks/waiting/T-0001.md", "work\n"); await offline("parked");
  remove("tasks/waiting/T-0001.md"); put("tasks/inbox/T-0001.md", "work, woken\n"); await offline("woken");
  as("b"); await sync.pull(); remove("tasks/inbox/T-0001.md"); put("tasks/active/T-0001.md", "work, claimed by b\n"); expect(await sync.commitPush("claim")).toBe(true);
  as("a"); await sync.pull(); await sync.commitPush("tick");
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect([has("tasks/inbox/T-0001.md"), has("tasks/active/T-0001.md")]).toEqual([false, true]); }
});

test("the same change made in the app while this machine is offline wins over what was written here since", async () => {
  put("policies/house.md", "one\n"); await sync.commitPush("first"); await sync.pull();
  put("policies/house.md", "two\n"); await offline("two"); put("policies/house.md", "three\n");
  as("b"); await sync.pull(); process.env.HUB_HOST = "owner"; put("policies/house.md", "two\n"); expect(await sync.commitPush("owner edited")).toBe(true);
  as("a"); await sync.pull(); await sync.commitPush("tick");
  expect(get("policies/house.md")).toBe("two\n");
});

test("with a Worker that does not say who stored a version, the remote version wins as it always did", async () => {
  const older: sync.Transport = async (p, i) => { const r = await real(p, i); for (const f of r?.json.files ?? []) delete f.by; return r; };
  put("config.toml", "a = 1\n"); put("tasks/inbox/T-0001.md", "work\n"); await sync.commitPush("first"); await sync.pull();
  put("config.toml", "a = 2\n"); remove("tasks/inbox/T-0001.md"); await unanswered("second");
  put("config.toml", "a = 3\n"); put("tasks/inbox/T-0001.md", "work, again\n");
  sync.setTransport(older); expect(await sync.pull()).toBe(true);
  expect([get("config.toml"), has("tasks/inbox/T-0001.md")]).toEqual(["a = 2\n", false]);
});

for (const [how, answer] of [
  ["the answer is cut off on its way", async () => ({ status: 200, json: {} })], // what httpTransport makes of half a body
  ["the process is killed while it waits", async () => { throw new Error("killed"); }],
] as [string, () => Promise<sync.Reply>][]) test(`an edit made since stays when ${how}`, async () => {
  put("config.toml", "a = 1\n"); await sync.commitPush("first");
  put("config.toml", "a = 2\n");
  sync.setTransport(async (p, i) => { const r = await real(p, i); return p === "/api/files/commit" ? answer() : r; });
  expect(await sync.commitPush("second").catch((e) => { if (e.message !== "killed") throw e; return false; })).toBe(false);
  sync.setTransport(real);
  put("config.toml", "a = 3\n"); await sync.pull(); expect(await sync.commitPush("third")).toBe(true);
  as("b"); await sync.pull();
  expect(get("config.toml")).toBe("a = 3\n");
});

test("a state file that an older release has used in between takes nothing from another machine", async () => {
  put("config.toml", "a = 1\n"); put("notes.md", "x\n"); await sync.commitPush("first"); await sync.pull();
  put("config.toml", "a = 2\n"); remove("notes.md"); await offline("second"); const state = join(home, "..", "sync.json"), { sent } = JSON.parse(readFileSync(state, "utf8"));
  put("config.toml", "a = 1\n"); put("notes.md", "x\n"); await sync.pull();
  // the older release keeps what it does not know and never clears it
  writeFileSync(state, JSON.stringify({ ...JSON.parse(readFileSync(state, "utf8")), sent, gone: { "notes.md": 1 } }));
  as("b"); await sync.pull(); put("config.toml", "a = 2\n"); remove("notes.md"); expect(await sync.commitPush("theirs")).toBe(true);
  as("a"); await sync.pull(); await sync.commitPush("tick");
  expect([get("config.toml"), has("notes.md")]).toEqual(["a = 2\n", false]);
});

test("a file zero-filled by a crash after an unanswered commit comes back from the Worker", async () => {
  put("config.toml", "a = 1\n"); await sync.commitPush("first"); await sync.pull();
  put("config.toml", "a = 2\n"); await unanswered("second");
  writeFileSync(join(home, "config.toml"), new Uint8Array(4096));
  await sync.pull();
  expect(get("config.toml")).toBe("a = 2\n");
});

test("a reset without a connection does not send the older files up later", async () => {
  put("config.toml", "a = 1\n"); await sync.commitPush("first"); await sync.pull();
  put("config.toml", "a = 2\n"); await unanswered("second");
  sync.setTransport(async () => null); expect(await sync.resetToUpstream()).toBe(false); sync.setTransport(real);
  await sync.pull(); await sync.commitPush("tick");
  expect(get("config.toml")).toBe("a = 2\n");
});
