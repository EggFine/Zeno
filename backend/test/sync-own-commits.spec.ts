// A machine's own commits come back to it with its next pull. What it has written since then stays, also when the answer to
// the commit never arrived (the connection dropped, the laptop went to sleep), and another machine's change still wins.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sync from "../src/sync";

const W = mkdtempSync(join(tmpdir(), "own-commits-")), timing = { ...sync.syncTiming };
let n = 0, real: sync.Transport, homes: Record<"a" | "b", string>;
beforeEach(async () => { // a Worker and two machines of its own for every test
  const dir = join(W, String(++n));
  homes = { a: join(dir, "a", "data"), b: join(dir, "b", "data") };
  for (const h of Object.values(homes)) mkdirSync(h, { recursive: true });
  real = await sync.fakeTransport(join(dir, "worker.sqlite"), "test");
  Object.assign(sync.syncTiming, { pullMinMs: 0, lazyPushMs: 0 });
  as("a");
});
afterAll(() => { sync.setTransport(null); Object.assign(sync.syncTiming, timing); try { rmSync(W, { recursive: true, force: true }); } catch {} }); // Windows keeps the open worker.sqlite locked

let home = "";
const as = (h: "a" | "b") => { home = homes[h]; sync.setSyncData(home); sync.setTransport(real); };
const put = (rel: string, s: string) => { const f = join(home, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, s); };
const get = (rel: string) => readFileSync(join(home, rel), "utf8");
const has = (rel: string) => existsSync(join(home, rel));
const remove = (rel: string) => unlinkSync(join(home, rel));
/** The Worker stores the commit, and its answer never arrives. */
const unanswered = async (msg: string) => {
  sync.setTransport(async (p, i) => { const r = await real(p, i); return p === "/api/files/commit" ? null : r; });
  expect(await sync.commitPush(msg)).toBe(false);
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
  remove("tasks/inbox/T-0001.md"); put("tasks/active/T-0001.md", "work, claimed by a\n"); await unanswered("claim");
  await sync.revertLocal(["tasks/active/T-0001.md", "tasks/inbox/T-0001.md"]); // what core.claim does on false
  expect(has("tasks/inbox/T-0001.md")).toBe(true);
  await sync.pull(); // the claim was stored: the queued copy goes, as another machine may not start it
  expect([has("tasks/inbox/T-0001.md"), has("tasks/active/T-0001.md")]).toEqual([false, true]);
});
