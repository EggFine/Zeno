// `zeno revoke-sessions`: every login ends at once, with the codes that wait to be used and the pages that are open.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { initGuestSchema } from "../cloud/src/guests";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

function worker() {
  const db = new Database(":memory:"), sockets: { tag: string; closed?: number }[] = [], ended: string[] = [];
  db.run("CREATE TABLE sessions (id TEXT, email TEXT, created INTEGER, last_seen INTEGER, ua TEXT, scope TEXT)");
  db.run("CREATE TABLE push_subs (endpoint TEXT PRIMARY KEY, session TEXT, p256dh TEXT, auth TEXT, label TEXT, created INTEGER)");
  for (const t of ["oauth_refresh (id TEXT)", "oauth_codes (id TEXT)", "auth_codes (email TEXT)", "mcp_oauth_pending (state TEXT)", "kv (k TEXT PRIMARY KEY, v TEXT)"]) db.run(`CREATE TABLE ${t}`);
  initGuestSchema({ exec: (q: string) => db.run(q) } as any);
  const self = Object.assign(Object.create(Hub.prototype), { // get and set are the real ones: a value lives in memory and in the table
    env: { HUB_TOKEN: "machine-key", HUB_OWNER_EMAIL: "me@example.com" }, machineIps: new Map(), mem: new Map(), flushed: new Map(), level: () => "ok", alert() {}, append() {},
    mcp: { onChanged() {}, closeStreams: () => void ended.push("mcp") },
    ctx: { getWebSockets: (tag: string) => sockets.filter((s) => s.tag === tag).map((s) => ({ close: (code: number) => { s.closed = code; } })) },
    sql: { exec: (q: string, ...args: any[]) => { const rows = db.query(q).all(...args) as any[]; return { toArray: () => rows, one: () => rows[0] }; } },
  });
  const send = async (token: string, path: string, body?: string | ReadableStream, method = "POST") => {
    const r: Response = await Hub.prototype.handle.call(self, new Request(`https://hub.test${path}`, { method, headers: { authorization: `Bearer ${token}`, "user-agent": "test" }, body }));
    return { status: r.status, ...(await r.json() as any) };
  };
  const call = (token: string, path: string, body: unknown = {}) => send(token, path, JSON.stringify(body));
  const pair = async (by: string) => (await call(by, "/api/host/pair")).code;
  return { self, db, send, call, pair, sockets, ended, signIn: async () => (await call("", "/api/auth/pair", { code: await pair("machine-key") })).session as string, revoke: () => call("machine-key", "/api/host/revoke-sessions") };
}

test("logins and a pending pairing code end together; a new code works", async () => {
  const w = worker(), session = await w.signIn(), code = await w.pair(session);
  expect(await w.revoke()).toMatchObject({ status: 200, revoked: 1 });
  expect((await w.call(session, "/api/host/pair")).status).toBe(401);
  expect((await w.call("", "/api/auth/pair", { code })).status).toBe(401);
  expect((await w.call("", "/api/auth/pair", { code: await w.pair("machine-key") })).status).toBe(200);
});

test("every other code that waits ends too; a guest that joined stays", async () => {
  const w = worker(), session = await w.signIn(), invite = async () => (await w.call(session, "/api/guests/code", { label: "test box" })).code;
  const { token } = await w.call("", "/api/guest/join", { code: await invite() }), unused = await invite();
  w.self.set("cli_code", { email: "me@example.com", code: "ABCD2345", expires: Date.now() + 60_000 });
  w.db.run("INSERT INTO mcp_oauth_pending VALUES ('started')");
  expect((await w.call("machine-key", "/api/host/login-code")).status).toBe(200);
  await w.revoke();
  expect((await w.call("", "/api/guest/join", { code: unused })).status).toBe(401);
  expect((await w.call("machine-key", "/api/host/login-code")).status).toBe(404);
  expect(w.db.query("SELECT * FROM mcp_oauth_pending").all()).toEqual([]);
  expect(await w.send(token, "/api/guest/next", undefined, "GET")).toEqual({ status: 200, task: null });
});

test("a request that was still on its way gets nothing", async () => {
  const w = worker(), sub = { subscription: { endpoint: "https://push.test/1", keys: { p256dh: "a", auth: "b" } } };
  const late = async (path: string, body: unknown, between: () => unknown) => { // the body arrives after `between`
    let reading!: () => void, rest!: () => void;
    const read = new Promise<void>((r) => (reading = r)), go = new Promise<void>((r) => (rest = r));
    const answer = w.send(await w.signIn(), path, new ReadableStream({ async pull(c) { reading(); await go; c.enqueue(new TextEncoder().encode(JSON.stringify(body))); c.close(); } }, { highWaterMark: 0 }));
    await read; await between(); rest();
    return answer;
  };
  expect(await late("/api/push/subscribe", sub, () => {})).toEqual({ status: 200, ok: true }); // a slow one is fine while signed in
  expect(await late("/api/push/subscribe", sub, w.revoke)).toEqual({ status: 401, error: "unauthorized" });
  expect(w.db.query("SELECT * FROM push_subs").all()).toEqual([]);
  expect(await late("/api/host/join", { host: "h" }, w.revoke)).toEqual({ status: 401, error: "unauthorized" });
});

test("open pages and MCP streams are closed, the machines stay connected", async () => {
  const w = worker();
  w.sockets.push({ tag: "owner" }, { tag: "owner" }, { tag: "host" });
  await w.revoke();
  expect(w.sockets.map((s) => s.closed)).toEqual([1008, 1008, undefined]);
  expect(w.ended).toEqual(["mcp"]);
});
