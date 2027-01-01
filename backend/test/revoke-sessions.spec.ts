// `zeno revoke-sessions`: every login ends at once, with the pairing code that waits and the pages that are open.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

function worker() {
  const db = new Database(":memory:"), kv = new Map<string, string>(), sockets: { tag: string; closed?: number }[] = [], ended: string[] = [];
  db.run("CREATE TABLE sessions (id TEXT, email TEXT, created INTEGER, last_seen INTEGER, ua TEXT, scope TEXT)");
  for (const t of ["push_subs (endpoint TEXT, session TEXT)", "oauth_refresh (id TEXT)", "oauth_codes (id TEXT)", "auth_codes (email TEXT)", "kv (k TEXT PRIMARY KEY, v TEXT)"]) db.run(`CREATE TABLE ${t}`);
  const self = Object.assign(Object.create(Hub.prototype), {
    env: { HUB_TOKEN: "machine-key", HUB_OWNER_EMAIL: "me@example.com" }, machineIps: new Map(), mem: { delete: (k: string) => kv.delete(k) }, level: () => "ok", alert() {},
    mcp: { onChanged() {}, closeStreams: () => void ended.push("mcp") },
    ctx: { getWebSockets: (tag: string) => sockets.filter((s) => s.tag === tag).map((s) => ({ close: (code: number) => { s.closed = code; } })) },
    sql: { exec: (q: string, ...args: any[]) => { const rows = db.query(q).all(...args) as any[]; return { toArray: () => rows, one: () => rows[0] }; } },
    get: (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null), set: (k: string, v: unknown) => void kv.set(k, JSON.stringify(v)),
  });
  const call = async (token: string, path: string, body: unknown = {}) => {
    const r: Response = await Hub.prototype.handle.call(self, new Request(`https://hub.test${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "user-agent": "test" }, body: JSON.stringify(body) }));
    return { status: r.status, ...(await r.json() as any) };
  };
  return { call, sockets, ended };
}

test("logins and a pending pairing code end together; a new code works", async () => {
  const w = worker(), pair = async (by: string) => (await w.call(by, "/api/host/pair")).code;
  const { session } = await w.call("", "/api/auth/pair", { code: await pair("machine-key") });
  const code = await pair(session);
  expect(await w.call("machine-key", "/api/host/revoke-sessions")).toMatchObject({ status: 200, revoked: 1 });
  expect((await w.call(session, "/api/host/pair")).status).toBe(401);
  expect((await w.call("", "/api/auth/pair", { code })).status).toBe(401);
  expect((await w.call("", "/api/auth/pair", { code: await pair("machine-key") })).status).toBe(200);
});

test("open pages and MCP streams are closed, the machines stay connected", async () => {
  const w = worker();
  w.sockets.push({ tag: "owner" }, { tag: "owner" }, { tag: "host" });
  await w.call("machine-key", "/api/host/revoke-sessions");
  expect(w.sockets.map((s) => s.closed)).toEqual([1008, 1008, undefined]);
  expect(w.ended).toEqual(["mcp"]);
});
