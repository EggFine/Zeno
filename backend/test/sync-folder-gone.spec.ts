// The data folder is deleted, its disk is not there or comes back, or a backup takes its place, while the record of what was synced
// (next to it) stays. Nothing of that may reach the cloud, as a deletion or as an older version: the folder gets back what was synced
// last. What is really deleted still goes, many files at once too.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { noteSetAside } from "../src/cli";
import { P } from "../src/core";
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

test("the cloud cannot be reached while the folder is gone: the files are back all the same", async () => {
  rmSync(homes.a, { recursive: true });
  sync.setTransport(async () => null);
  expect(await sync.pull()).toBe(false);
  expect(files.map(get)).toEqual(files.map((f) => `${f}\n`));
  sync.setTransport(real); await sync.commitPush("tick"); await sync.pull();
  expect(await cloud()).toEqual([...files].sort());
});

for (const age of ["a folder of this release", "a record from before this release"]) test(`a deletion that took only some files does not go on for the team (${age})`, async () => {
  if (age.includes("before")) { const f = join(homes.a, "..", "sync.json"), { at: _, ...was } = JSON.parse(readFileSync(f, "utf8")); writeFileSync(f, JSON.stringify(was)); rmSync(join(homes.a, ".sync-tmp-rev")); }
  put("memory/mine.md", "not sent yet\n");
  for (const f of ["config.toml", "memory/shared.md"]) unlinkSync(join(homes.a, f)); // a third of them
  await sync.commitPush("tick");
  expect(files.map(get)).toEqual(files.map((f) => `${f}\n`));
  expect(await cloud()).toEqual([...files, "memory/mine.md"].sort());
});

/** What the cloud has of a file. */
const inCloud = async (path: string) => { const f = ((await real("/api/files/changes?since=0"))!.json.files as { path: string; deleted: boolean; content: string }[]).find((x) => x.path === path); return f && !f.deleted ? Buffer.from(f.content, "base64").toString() : null; };
/** Everything that was set aside, by its path. */
const aside = () => { const at = join(homes.a, "..", "sync-replaced"); return existsSync(at) ? Object.fromEntries(readdirSync(at).flatMap((d) => readdirSync(join(at, d), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [join(e.parentPath, e.name).slice(join(at, d).length + 1).replaceAll("\\", "/"), readFileSync(join(e.parentPath, e.name), "utf8")]))) : {}; };
/** The team goes on: a file changes, a task moves, a new one comes, a line is taken out. */
const goOn = async () => {
  put("memory/shared.md", "newer\n"); put("tasks/active/T-0001.md", "running\n"); unlinkSync(join(home, "tasks/inbox/T-0001.md")); put("tasks/inbox/T-0009.md", "new\n"); put("config.toml", "newer = 1\n");
  await sync.commitPush("more"); await sync.pull();
};
const goneOn = { "memory/shared.md": "newer\n", "tasks/active/T-0001.md": "running\n", "tasks/inbox/T-0001.md": null, "tasks/inbox/T-0009.md": "new\n", "config.toml": "newer = 1\n" };
for (const how of ["the disk was away and comes back", "a backup is put in its place", "a backup from before this release is put in its place"]) test(`${how}: its older files do not go over the newer ones, and what was never sent is kept`, async () => {
  const other = join(homes.a, "..", "other");
  put("reports/mine.md", "never sent\n"); put("memory/shared.md", "changed, never sent\n");
  if (how.includes("disk")) { renameSync(homes.a, other); await sync.pull(); } else { cpSync(homes.a, other, { recursive: true }); unlinkSync(join(home, "reports/mine.md")); }
  if (how.includes("before")) rmSync(join(other, ".sync-tmp-rev"));
  await goOn();
  rmSync(homes.a, { recursive: true }); renameSync(other, homes.a);
  await sync.commitPush("tick"); await sync.pull(); await sync.commitPush("tick");
  for (const [f, text] of Object.entries(goneOn)) expect([f, get(f), await inCloud(f)]).toEqual([f, text, text]);
  expect(aside()).toMatchObject({ "reports/mine.md": "never sent\n", "memory/shared.md": "changed, never sent\n" });
  const kept = Object.keys(aside()).length; await sync.pull(); await sync.commitPush("tick");
  expect(Object.keys(aside())).toHaveLength(kept); // once
});

test("the first files of a new install in the place of a folder that vanished replace nothing", async () => {
  rmSync(homes.a, { recursive: true }); put("config.toml", "[owner]\n"); put("agents/lead/profile.md", "the lead\n"); put("policies/house.md", "a start\n");
  await sync.commitPush("init"); await sync.pull();
  expect(files.map(get)).toEqual(files.map((f) => `${f}\n`));
  expect(await cloud()).toEqual([...files].sort());
});

test("the update to this release leaves a folder as it is, with what was not sent yet", async () => {
  const f = join(homes.a, "..", "sync.json"), { at: _, ...was } = JSON.parse(readFileSync(f, "utf8"));
  writeFileSync(f, JSON.stringify(was)); rmSync(join(homes.a, ".sync-tmp-rev"));
  put("memory/shared.md", "mine\n"); unlinkSync(join(home, "tasks/done/T-0002.md"));
  expect(await sync.commitPush("tick")).toBe(true);
  expect([await inCloud("memory/shared.md"), await inCloud("tasks/done/T-0002.md"), aside()]).toEqual(["mine\n", null, {}]);
});

test("a folder that cannot be written asks nothing of the Worker, and is right again once it can be", async () => {
  rmSync(homes.a, { recursive: true }); symlinkSync(join(homes.a, "..", "no-disk", "data"), homes.a);
  let asked = 0; sync.setTransport(async (p, i) => { asked++; return real(p, i); });
  for (let i = 0; i < 3; i++) expect([await sync.pull({ force: true }), await sync.commitPush("tick")]).toEqual([false, false]);
  expect(asked).toBe(0);
  rmSync(homes.a); mkdirSync(homes.a);
  expect([await sync.pull(), await sync.commitPush("tick")]).toEqual([true, true]);
  expect(files.map(get)).toEqual(files.map((f) => `${f}\n`));
});

test("a file that has no copy next to the record is fetched again", async () => {
  rmSync(homes.a, { recursive: true }); rmSync(join(homes.a, "..", "sync-base", "memory"), { recursive: true });
  await sync.pull(); await sync.commitPush("tick");
  expect(files.map(get)).toEqual(files.map((f) => `${f}\n`));
  expect(await cloud()).toEqual([...files].sort());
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
  expect(readdirSync(home, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => e.name).sort()).toEqual(["config.toml", "profile.md"]);
});

test("a card that was answered here and not sent yet is not open again when other files are gone", async () => {
  put("decisions/open/D-0001.md", "Ship it?\n"); await sync.commitPush("asked"); await sync.pull();
  put("decisions/closed/D-0001.md", "Ship it? A\n"); unlinkSync(join(home, "decisions/open/D-0001.md")); unlinkSync(join(home, "config.toml"));
  await sync.commitPush("answered"); await sync.pull();
  expect([get("decisions/open/D-0001.md"), get("decisions/closed/D-0001.md"), get("config.toml")]).toEqual([null, "Ship it? A\n", "config.toml\n"]);
  expect((await cloud()).filter((f) => f.startsWith("decisions/"))).toEqual(["decisions/closed/D-0001.md"]);
});

test("files that were set aside are told of by name, tasks first, once", async () => {
  const other = join(homes.a, "..", "other");
  put("memory/shared.md", "changed, never sent\n"); put("tasks/done/T-0001.md", "done, never sent\n"); unlinkSync(join(home, "tasks/inbox/T-0001.md"));
  renameSync(homes.a, other); await sync.pull(); put("reports/r.md", "1\n"); await sync.commitPush("on"); await sync.pull();
  rmSync(homes.a, { recursive: true }); renameSync(other, homes.a); await sync.pull();
  expect(sync.setAside()).toEqual([{ dir: expect.stringContaining("sync-replaced"), files: expect.arrayContaining(["tasks/done/T-0001.md", "memory/shared.md"]) }]);
  const told: string[] = [];
  mkdirSync(P("journal"), { recursive: true });
  for (let i = 0; i < 2; i++) noteSetAside({} as never, "pc", (text) => told.push(text));
  expect(told.length).toBe(1);
  expect(told[0]).toMatch(/[:：]\n- tasks\/done\/T-0001\.md\n- memory\/shared\.md$/);
  expect(sync.setAside()).toEqual([]);
});
