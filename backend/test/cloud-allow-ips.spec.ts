// The allow-list an owner saves in the app goes to the primary, which applies it; until then the Worker runs on the old one.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);
const [A, X, Y] = ["203.0.113.7", "192.0.2.44", "192.0.2.55"];

/** The Worker with A in force, and the primary, which takes one list at a time. */
function worker() {
  const db = new Database(":memory:"), kv = new Map<string, any>(), noop = () => {};
  db.run("CREATE TABLE inbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT)");
  const self = Object.assign(Object.create(Hub.prototype), {
    env: { HUB_ALLOW_IPS: A }, mem: new Map(), machineIps: new Map(), ctx: { getWebSockets: () => [] }, inboxWaiters: new Set(), acked: 0,
    sql: { exec: (q: string, ...args: any[]) => { const rows = / kv /.test(q) ? (kv.delete("allow_pending"), []) : db.query(q).all(...args); return { toArray: () => rows }; } },
    get: (k: string) => kv.get(k) ?? null, set: (k: string, v: unknown) => void kv.set(k, v),
    who: async (req: Request) => (req.headers.get("x-as") === "machine" ? "machine" : { email: "me" }), recentMachineIps: () => [], origin: () => [], alert: noop, touchHost: noop, level: () => "ok",
  });
  const call = async (method: string, path: string, body?: unknown, as = "owner") => (await Hub.prototype.handle.call(self, new Request(`https://hub.test${path}`, { method, headers: { "cf-connecting-ip": A, "x-as": as }, ...(body ? { body: JSON.stringify(body) } : {}) }))).json() as Promise<any>;
  const waiting = async () => (await call("GET", "/api/host/inbox?after=0", undefined, "machine")).items as { seq: number; value: string }[];
  return { kv, waiting, read: () => call("GET", "/api/allow-ips"), save: (...entries: string[]) => call("PUT", "/api/allow-ips", { entries }),
    /** The primary applies the first list that waits, or says why it could not. */
    apply: async (error = "") => {
      const [it] = await waiting();
      if (error) await call("POST", "/api/host/allow-ips", { value: it!.value, error }, "machine"); else self.env.HUB_ALLOW_IPS = it!.value;
      return () => call("GET", `/api/host/inbox?after=${it!.seq}`, undefined, "machine"); // it asks for more once that is done
    } };
}
const values = async (w: ReturnType<typeof worker>) => (await w.waiting()).map((it) => it.value);

test("a list is on its way until the primary has applied it", async () => {
  const w = worker();
  expect((await w.save(A!)).pending).toBeNull(); // in force already
  expect(await values(w)).toEqual([]);
  expect((await w.save(A!, X!)).pending.value).toBe(`${A},${X}`);
  await w.apply();
  const v = await w.read();
  expect([v.pending, v.entries.map((e: any) => e.value)]).toEqual([null, [A, X]]);
});

test("taking an address off again before it was applied holds, also for the next change", async () => {
  const w = worker();
  await w.save(A!, X!);
  expect((await w.save(A!)).pending.value).toBe(A!); // in force, but the other one is applied first
  expect(await values(w)).toEqual([`${A},${X}`, A!]);
  const next = await w.apply();
  expect((await w.read()).pending.value).toBe(A!); // what the app makes the next change on, not the entries: X is among those now
  await next();
  await (await w.apply())();
  const v = await w.read();
  expect([v.pending, v.entries.map((e: any) => e.value), await values(w)]).toEqual([null, [A], []]);
});

test("a list on its way that is the same as one before it waits for its own turn", async () => {
  const w = worker();
  await w.save(A!, X!); await w.save(A!, X!, Y!); await w.save(A!, X!);
  await (await w.apply())();
  expect((await w.read()).pending.value).toBe(`${A},${X}`); // Y is still to come, and to go
});

test("an address that could not be taken off again is told", async () => {
  const w = worker();
  await w.save(A!, X!); await w.save(A!);
  await (await w.apply())();
  await (await w.apply("the primary is not signed in"))();
  const v = await w.read();
  expect([v.pending.error, v.entries.map((e: any) => e.value)]).toEqual(["the primary is not signed in", [A, X]]);
});

test("a mark from before marks knew their place goes as soon as its list is in force; one that failed has nothing to undo", async () => {
  const w = worker();
  w.kv.set("allow_pending", { value: A, at: 1 });
  expect((await w.read()).pending).toBeNull();
  w.kv.set("allow_pending", { value: `${A},${X}`, at: 1, error: "not applied" });
  expect((await w.save(A!)).pending).toBeNull();
  expect(await values(w)).toEqual([]);
});
