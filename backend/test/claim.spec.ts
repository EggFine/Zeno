// A claim whose push fails must not lose the task. core.claim reverts to the last synced state, and a task queued on
// this host (requeued when its card was answered, reopened, woken) that was not pushed yet has no synced copy.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DATA, HOME_DIR, P, claim } from "../src/core";
import * as sync from "../src/sync";

test("a claim that cannot be pushed puts back a task that was never pushed", async () => {
  sync.setSyncData(DATA, HOME_DIR);
  mkdirSync(P("tasks", "inbox"), { recursive: true });
  const src = P("tasks", "inbox", "T-9301.md");
  writeFileSync(src, "---\nid: T-9301\ntitle: requeued after its card was answered\n---\nbody\n");
  sync.setTransport(async () => null); // the push fails (offline here; a lost race on another path does the same)
  try { expect(await claim(src, "h1")).toBeNull(); } finally { sync.setTransport(null); }
  expect(existsSync(src)).toBe(true);
  expect(existsSync(P("tasks", "active", "T-9301.md"))).toBe(false);
});

test("a claim lost to a host that already moved the task on starts nothing and queues nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "claim-race-"));
  sync.setSyncData(DATA, HOME_DIR);
  mkdirSync(P("tasks", "inbox"), { recursive: true });
  const src = P("tasks", "inbox", "T-9302.md"), text = "---\nid: T-9302\ntitle: answered card\n---\nbody\n";
  const t = await sync.fakeTransport(join(dir, "worker.sqlite"), "winner");
  sync.setTransport(t);
  try {
    writeFileSync(src, text);
    expect(await sync.commitPush("queue", { force: true })).toBe(true);
    // the other host, one request at a time: claim, then park
    const version = async (p: string) => ((await t("/api/files/changes?since=0"))!.json.files as { path: string; version: number }[]).find((f) => f.path === p)!.version;
    const commit = async (changes: object[]) => expect((await t("/api/files/commit", { method: "POST", body: { msg: "winner", changes } }))!.status).toBe(200);
    const content = Buffer.from(text.replace("id: T-9302", "id: T-9302\nclaimed_by: h2")).toString("base64");
    await commit([{ path: "tasks/inbox/T-9302.md", base_version: await version("tasks/inbox/T-9302.md"), deleted: true }, { path: "tasks/active/T-9302.md", base_version: 0, content }]);
    await commit([{ path: "tasks/active/T-9302.md", base_version: await version("tasks/active/T-9302.md"), deleted: true }, { path: "tasks/waiting/T-9302.md", base_version: 0, content }]);

    expect(await claim(src, "h1")).toBeNull();
    expect(existsSync(P("tasks", "active", "T-9302.md"))).toBe(false);
    expect(existsSync(src)).toBe(false);
    expect(readFileSync(P("tasks", "waiting", "T-9302.md"), "utf8")).toContain("claimed_by: h2");
  } finally {
    sync.setTransport(null);
    rmSync(P("tasks", "waiting", "T-9302.md"), { force: true });
    sync.resetSyncState(); // the fake Worker is gone: the next file starts from none
    try { rmSync(dir, { recursive: true, force: true }); } catch {} // Windows keeps the open worker.sqlite locked
  }
});

test("a claim that does not get through leaves the owner's words on the task, sent or not", async () => {
  sync.setSyncData(DATA, HOME_DIR);
  mkdirSync(P("tasks", "inbox"), { recursive: true });
  const src = P("tasks", "inbox", "T-9306.md"), text = "---\nid: T-9306\ntitle: queued\n---\nbody\n", words = (at: string) => `\n## Owner follow-up ${at}\n> words of ${at}\n`;
  const t = await sync.fakeTransport(":memory:"), host = process.env.HUB_HOST;
  process.env.HUB_HOST = "h1";
  try {
    sync.setTransport(t); writeFileSync(src, text);
    expect(await sync.commitPush("queue", { force: true })).toBe(true);
    writeFileSync(src, text + words("09:00")); // not sent yet
    sync.setTransport(async () => null);
    expect(await claim(src, "h1")).toBeNull();
    expect(readFileSync(src, "utf8")).toContain("> words of 09:00");
    // now the claim is stored and only its answer is lost; the owner writes on it from another computer, and it is tried again
    sync.setTransport(async (p, i) => { const r = await t(p, i); return p === "/api/files/commit" && r?.status === 200 ? null : r; });
    expect(await claim(src, "h1")).toBeNull();
    const row = ((await t("/api/files/changes?since=0"))!.json.files as { path: string; version: number; content: string }[]).find((f) => f.path === "tasks/active/T-9306.md")!;
    const content = Buffer.from(Buffer.from(row.content, "base64").toString() + words("09:10")).toString("base64");
    expect((await t("/api/files/commit", { method: "POST", body: { msg: "words", changes: [{ path: row.path, base_version: row.version, content }] } }))!.status).toBe(200);
    await new Promise((r) => setTimeout(r, 1100)); // claims are told apart by their second
    expect(await claim(src, "h1")).toBeNull();
    expect(readFileSync(src, "utf8")).toContain("> words of 09:00");
    expect(readFileSync(src, "utf8")).toContain("> words of 09:10");
  } finally {
    sync.setTransport(null);
    if (host === undefined) delete process.env.HUB_HOST; else process.env.HUB_HOST = host;
    for (const d of ["inbox", "active"]) rmSync(P("tasks", d, "T-9306.md"), { force: true });
    sync.resetSyncState();
  }
});

test("a claim of a task that was cancelled a moment before starts nothing, and the task stays cancelled", async () => {
  sync.setSyncData(DATA, HOME_DIR);
  mkdirSync(P("tasks", "inbox"), { recursive: true });
  const src = P("tasks", "inbox", "T-9305.md"), text = "---\nid: T-9305\ntitle: queued\n---\nbody\n";
  const t = await sync.fakeTransport(":memory:");
  sync.setTransport(t);
  try {
    writeFileSync(src, text);
    expect(await sync.commitPush("queue", { force: true })).toBe(true);
    const content = Buffer.from(text.replace("title", "cancelled: 2027-01-01T09:00:00Z\ntitle")).toString("base64");
    expect((await t("/api/files/commit", { method: "POST", body: { msg: "cancel", changes: [{ path: "tasks/inbox/T-9305.md", base_version: 1, deleted: true }, { path: "tasks/rejected/T-9305.md", base_version: 0, content }] } }))!.status).toBe(200);
    expect(await claim(src, "h1")).toBeNull();
    expect(["inbox", "active", "rejected"].map((d) => existsSync(P("tasks", d, "T-9305.md")))).toEqual([false, false, true]);
  } finally {
    sync.setTransport(null);
    rmSync(P("tasks", "rejected", "T-9305.md"), { force: true });
    sync.resetSyncState();
  }
});

test("an offline claim puts the task back at once, also while another process holds the sync lock", async () => {
  sync.setSyncData(DATA, HOME_DIR);
  mkdirSync(P("tasks", "inbox"), { recursive: true });
  const src = P("tasks", "inbox", "T-9303.md"), lock = join(HOME_DIR, "sync.lock");
  writeFileSync(src, "---\nid: T-9303\ntitle: queued here, never pushed\n---\nbody\n");
  // a command that was waiting for the lock gets it the moment the claim's commit lets go of it
  const grab = () => { try { mkdirSync(lock); } catch { queueMicrotask(grab); } };
  sync.setTransport(async () => { queueMicrotask(grab); return null; });
  try {
    expect(await Promise.race([claim(src, "h1"), Bun.sleep(2000).then(() => "still waiting")])).toBeNull();
    expect(existsSync(lock)).toBe(true);
    expect(existsSync(src)).toBe(true);
  } finally { sync.setTransport(null); rmSync(lock, { recursive: true, force: true }); rmSync(src, { force: true }); }
});

test("a claim that was stored without an answer arrives with the next pull, and the queued copy goes", async () => {
  const host = process.env.HUB_HOST;
  process.env.HUB_HOST = "h1";
  sync.setSyncData(DATA, HOME_DIR);
  mkdirSync(P("tasks", "inbox"), { recursive: true });
  const src = P("tasks", "inbox", "T-9304.md"), active = P("tasks", "active", "T-9304.md");
  const t = await sync.fakeTransport(":memory:");
  sync.setTransport(t);
  try {
    writeFileSync(src, "---\nid: T-9304\ntitle: queued\n---\nbody\n");
    expect(await sync.commitPush("queue", { force: true })).toBe(true);
    sync.setTransport(async (p, i) => { const r = await t(p, i); return p === "/api/files/commit" ? null : r; });
    expect(await claim(src, "h1")).toBeNull();
    expect([existsSync(src), existsSync(active)]).toEqual([true, false]);
    sync.setTransport(t);
    expect(await sync.pull({ force: true })).toBe(true);
    expect([existsSync(src), existsSync(active)]).toEqual([false, true]);
  } finally {
    sync.setTransport(null);
    if (host === undefined) delete process.env.HUB_HOST; else process.env.HUB_HOST = host;
    rmSync(active, { force: true });
    sync.resetSyncState();
  }
});
