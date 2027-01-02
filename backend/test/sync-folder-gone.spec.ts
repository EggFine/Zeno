// The data folder is deleted, or its disk is not there, while the record of what was synced (next to it) still is. Nothing of that
// may reach the cloud as a deletion: everything is fetched again. What is really deleted still goes, many files at once too.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sync from "../src/sync";

const W = mkdtempSync(join(tmpdir(), "folder-gone-")), timing = { ...sync.syncTiming };
let n = 0, real: sync.Transport, homes: Record<"a" | "b", string>, home = "";
const as = (h: "a" | "b") => { home = homes[h]; sync.setSyncData(home); sync.setTransport(real); };
const put = (rel: string, s: string) => { const f = join(home, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, s); };
const get = (rel: string) => { try { return readFileSync(join(home, rel), "utf8"); } catch { return null; } };
const files = ["config.toml", "memory/shared.md", "agents/lead/profile.md", "tasks/inbox/T-0001.md", "tasks/done/T-0002.md", "journal/2027-01-01.md"];
const cloud = async () => ((await real("/api/files/changes?since=0"))!.json.files as { path: string; deleted: boolean }[]).filter((f) => !f.deleted).map((f) => f.path).sort();
beforeEach(async () => {
  const dir = join(W, String(++n));
  homes = { a: join(dir, "a", "data"), b: join(dir, "b", "data") };
  for (const h of Object.values(homes)) mkdirSync(h, { recursive: true });
  real = await sync.fakeTransport(join(dir, "worker.sqlite"), "test");
  Object.assign(sync.syncTiming, { pullMinMs: 0, lazyPushMs: 0 });
  as("a"); for (const f of files) put(f, `${f}\n`); await sync.commitPush("all"); await sync.pull();
  as("b"); await sync.pull(); as("a");
});
afterAll(() => { sync.setTransport(null); Object.assign(sync.syncTiming, timing); try { rmSync(W, { recursive: true, force: true }); } catch {} }); // Windows keeps the open worker.sqlite locked

const loss: Record<string, () => void> = {
  "the folder is gone": () => rmSync(homes.a, { recursive: true }),
  "the folder is empty": () => { rmSync(homes.a, { recursive: true }); mkdirSync(homes.a); },
  "a deletion was stopped half way": () => { for (const f of ["config.toml", "agents/lead/profile.md"]) unlinkSync(join(homes.a, f)); },
  "the daemon has written its heartbeat and journal into a new one": () => { rmSync(homes.a, { recursive: true }); put("fleet/hosts/a.json", "{}\n"); put("journal/2027-01-02.md", "# Journal 2027-01-02\n\n- 09:00 here\n"); },
};
for (const [name, lose] of Object.entries(loss)) for (const first of ["commit", "pull"] as const)
  test(`${name}: everything comes back, and nothing goes up as deleted (${first} first)`, async () => {
    lose();
    if (first === "pull") await sync.pull();
    await sync.commitPush("tick"); await sync.pull(); await sync.commitPush("tick");
    for (const f of files) expect([f, get(f)]).toEqual([f, `${f}\n`]);
    for (const f of files) expect(await cloud()).toContain(f);
    as("b"); await sync.pull(); for (const f of files) expect([f, get(f)]).toEqual([f, `${f}\n`]);
  });

test("the cloud cannot be reached while the folder is gone: nothing is deleted later either", async () => {
  rmSync(homes.a, { recursive: true });
  sync.setTransport(async () => null);
  expect(await sync.commitPush("tick")).toBe(false); expect(await sync.pull()).toBe(false);
  sync.setTransport(real); put("memory/shared.md", "written meanwhile\n");
  await sync.commitPush("tick"); await sync.pull();
  expect(await cloud()).toEqual([...files].sort());
  expect(files.map(get)).toEqual(files.map((f) => `${f}\n`));
});

test("a run that ends in the new folder has one result, and the task is not running again", async () => {
  put("tasks/active/T-0003.md", "---\nid: T-0003\n---\nwork\n"); await sync.commitPush("claim"); await sync.pull();
  rmSync(homes.a, { recursive: true });
  put("tasks/done/T-0003.md", "---\nid: T-0003\n---\nwork\n\n## Run 1\ndone\n"); await sync.commitPush("done");
  for (const h of ["a", "b"] as const) { as(h); await sync.pull(); expect([get("tasks/active/T-0003.md"), get("tasks/done/T-0003.md")]).toEqual([null, "---\nid: T-0003\n---\nwork\n\n## Run 1\ndone\n"]); }
});

test("a clean-up that leaves little more than the settings goes up as it is", async () => {
  for (let i = 0; i < 40; i++) put(`reports/r${i}.md`, `${i}\n`);
  await sync.commitPush("reports"); await sync.pull();
  for (const d of ["reports", "tasks", "journal", "memory"]) rmSync(join(home, d), { recursive: true });
  expect(await sync.commitPush("archive")).toBe(true);
  expect(await cloud()).toEqual(["agents/lead/profile.md", "config.toml"]);
  as("b"); await sync.pull();
  expect(readdirSync(home, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort()).toEqual(["config.toml", "profile.md"]);
});
