// Past most of the day's Cloudflare allowance the Worker stores no more routine chatter. What the owner waits for still gets through.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { FREE, SHED } from "../cloud/src/budget";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

/** The Worker with `used` of the day's rows written. */
function worker(used: number) {
  const db = new Database(":memory:"), kv = new Map<string, unknown>();
  db.run("CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, json TEXT, ref TEXT)");
  const hub = Object.assign(Object.create(Hub.prototype), {
    env: { HUB_TOKEN: "machine-key" }, machineIps: new Map(), usage: { day: new Date().toISOString().slice(0, 10), requests: 0, rowsRead: 0, rowsWritten: used * FREE.rowsWritten, routes: {} },
    get: (k: string) => kv.get(k) ?? null, set: (k: string, v: unknown) => void kv.set(k, v),
    sql: { exec: (q: string, ...a: any[]) => { const rows = db.query(q).all(...a); return { toArray: () => rows }; } },
    ctx: { getWebSockets: () => [], waitUntil() {} }, mcp: { onEvent() {} }, pruneMedia() {},
  });
  return async (e: Record<string, unknown>) => {
    const r: Response = await hub.handle(new Request("https://hub.test/api/events", { method: "POST", headers: { authorization: "Bearer machine-key" }, body: JSON.stringify({ id: crypto.randomUUID(), ts: new Date().toISOString(), ...e }) }));
    expect(r.status).toBe(200);
    return !(await r.json() as { dropped?: string }).dropped && db.query("SELECT json FROM events").all().some((x: any) => JSON.parse(x.json).text === e.text);
  };
}

test("over budget, results, cards and errors reach the chat; what routines say does not", async () => {
  const wanted = [
    { from: "lead@pc", kind: "notice", text: "The page is up.", ref: "T-0001", brief: { tag: "asked" } },
    { from: "lead@pc", kind: "notice", text: "The report you wrote on is corrected.", ref: "T-0002" },
    { from: "lead@pc", kind: "notice", text: "Could not finish the page.", ref: "T-0003", brief: { tag: "asked" } },
    { from: "hub@pc", kind: "notice", text: "All AI accounts are unavailable." }, // an error that belongs to no task
    { from: "hub@pc", kind: "decision", text: "Which color?", ref: "D-0001", options: ["A", "B"] },
    { from: "hub@pc", kind: "system", text: "Withdrew D-0001", ref: "D-0001", withdrawn: "the page is gone" }, // or its buttons stay
    { from: "hub", kind: "system", text: "An answer in the chat", assistant: true },
    { from: "hub", kind: "system", text: "This could not be saved as a task; please send it again.", answers: "m1" },
    { from: "hub", kind: "system", text: "The same on a task's page", re: "m2", thread: true, ref: "T-0001" },
  ];
  const chatter = [
    { from: "scout@pc", kind: "system", text: "Morning check: nothing new", ref: "T-0004" },
    { from: "hub", kind: "system", text: "Machines were told to update" },
    { from: "hub", kind: "daemon", text: "restarted" },
  ];
  const ok = worker(SHED - 0.01), over = worker(SHED + 0.01);
  for (const e of [...wanted, ...chatter]) expect([e.text, await ok(e)]).toEqual([e.text, true]);
  for (const e of wanted) expect([e.text, await over(e)]).toEqual([e.text, true]);
  for (const e of chatter) expect([e.text, await over(e)]).toEqual([e.text, false]);
});
