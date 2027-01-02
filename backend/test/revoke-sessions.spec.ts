// A login that ends (signed out, or all of them by `zeno revoke-sessions`) ends at once, with the codes that wait to be used and the
// pages that are open; and what only the team's computers may use.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { initGuestSchema } from "../cloud/src/guests";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

function worker() {
  const db = new Database(":memory:"), sockets: { tag: string; tags?: string[]; closed?: number }[] = [], ended: (string | undefined)[] = [];
  db.run("CREATE TABLE sessions (id TEXT, email TEXT, created INTEGER, last_seen INTEGER, ua TEXT, scope TEXT)");
  db.run("CREATE TABLE push_subs (endpoint TEXT PRIMARY KEY, session TEXT, p256dh TEXT, auth TEXT, label TEXT, created INTEGER)");
  for (const t of ["oauth_refresh (id TEXT)", "oauth_codes (id TEXT)", "auth_codes (email TEXT)", "mcp_oauth_pending (state TEXT, name TEXT, verifier TEXT, created INTEGER)", "mcp_oauth (name TEXT PRIMARY KEY, sealed TEXT, updated TEXT)", "media (id TEXT, n INTEGER, type TEXT, data BLOB)", "kv (k TEXT PRIMARY KEY, v TEXT)"]) db.run(`CREATE TABLE ${t}`);
  initGuestSchema({ exec: (q: string) => db.run(q) } as any);
  const self = Object.assign(Object.create(Hub.prototype), { // get and set are the real ones: a value lives in memory and in the table
    env: { HUB_TOKEN: "machine-key", HUB_OWNER_EMAIL: "me@example.com" }, machineIps: new Map(), revokes: 0, mem: new Map(), flushed: new Map(), level: () => "ok", alert() {}, append() {},
    mcp: { onChanged() {}, closeStreams: (login?: string) => void ended.push(login ?? "mcp") },
    ctx: { acceptWebSocket: (_: unknown, tags: string[]) => void sockets.push({ tag: tags[0]!, tags }), getWebSockets: (tag: string) => sockets.filter((s) => (s.tags ?? [s.tag]).includes(tag)).map((s) => ({ close: (code: number) => { s.closed = code; } })) },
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
  w.db.run("INSERT INTO mcp_oauth_pending (state) VALUES ('started')");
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

test("a sign-in to an outside MCP server that is under way ends with the logins", async () => {
  const w = worker(), real = globalThis.fetch;
  w.self.set("settings", { current: { mcp_servers: [{ name: "docs", type: "http", url: "https://mcp.test/mcp" }] } });
  let before: (url: string) => unknown = () => {}; // runs before the outside server answers
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input); await before(url);
    if (url.includes("oauth-protected-resource")) return Response.json({ authorization_servers: ["https://login.test"], resource: "https://mcp.test/mcp" });
    if (url.includes("oauth-authorization-server")) return Response.json({ authorization_endpoint: "https://login.test/a", token_endpoint: "https://login.test/token", registration_endpoint: "https://login.test/register" });
    if (url.endsWith("/register")) return Response.json({ client_id: "c1" });
    if (url.endsWith("/token")) return Response.json({ access_token: "outside", expires_in: 3600 });
    return new Response("", { status: 401 });
  }) as typeof fetch;
  const start = async () => w.call(await w.signIn(), "/api/mcp-oauth/start", { name: "docs" });
  const back = async (url: string) => (await Hub.prototype.handle.call(w.self, new Request(`https://hub.test/api/mcp-oauth/callback?code=x&state=${new URL(url).searchParams.get("state")}`))).text();
  try {
    before = (url) => (url.endsWith("/register") ? w.revoke() : undefined);
    expect(await start()).toEqual({ status: 401, error: "unauthorized" });
    expect(w.db.query("SELECT * FROM mcp_oauth_pending").all()).toEqual([]);
    before = () => {};
    const { url } = await start();
    before = (u) => (u.endsWith("/token") ? w.revoke() : undefined);
    expect(await back(url)).not.toContain("Signed in to docs");
    expect(await w.self.mcpOAuthToken("docs")).toBeFalsy();
    before = () => {};
    await back((await start()).url);
    expect(await w.self.mcpOAuthToken("docs")).toBe("outside");
  } finally { globalThis.fetch = real; }
});

test("a file that was still being uploaded is not kept", async () => {
  const w = worker(), session = await w.signIn();
  for (const path of ["/api/uploads", "/api/media"]) {
    const form = new FormData(); form.append("file", new File(["hello"], "a.txt", { type: "text/plain" }));
    const whole = new Request("https://hub.test", { method: "POST", body: form }), type = whole.headers.get("content-type")!, bytes = new Uint8Array(await whole.arrayBuffer());
    let revoke = false;
    const send = async (token: string) => (await Hub.prototype.handle.call(w.self, new Request(`https://hub.test${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": type },
      body: new ReadableStream({ async pull(c) { if (revoke) await w.revoke(); c.enqueue(bytes); c.close(); } }, { highWaterMark: 0 }) }))).status;
    const token = path === "/api/uploads" ? session : await w.signIn();
    revoke = true;
    expect(await send(token)).toBe(401);
    revoke = false;
    expect(await send(await w.signIn())).toBe(200);
    w.db.run("DELETE FROM media");
  }
});

test("signing out ends what this login has open in every window, and nobody else's", async () => {
  const w = worker(), real = (globalThis as any).WebSocketPair;
  (globalThis as any).WebSocketPair = class { 0 = {}; 1 = {}; };
  w.self.tellWatchers = () => {};
  try {
    const open = (token: string, between = async () => {}) => Hub.prototype.handle.call(w.self, { url: `https://hub.test/api/stream?token=${token}&v=2`, method: "GET", headers: new Headers({ upgrade: "websocket" }), get body() { return null; } } as any).catch((e: unknown) => e);
    const one = await w.signIn(), other = await w.signIn();
    for (const token of [one, one, other, "machine-key"]) await open(token);
    expect(w.sockets).toHaveLength(4);
    expect(w.sockets.every((s) => s.tags!.includes("owner") && s.tags!.includes("v2"))).toBe(true);
    await w.call(one, "/api/auth/logout");
    expect(w.sockets.map((s) => s.closed)).toEqual([1008, 1008, undefined, undefined]);
    expect(w.ended).toHaveLength(1);
    expect(w.ended[0]).not.toBe("mcp"); // the MCP streams of this login only
    expect([(await w.call(one, "/api/host/pair")).status, (await w.call(other, "/api/host/pair")).status]).toEqual([401, 200]);
    // a window that was just opening does not stay either
    const opening = open(other);
    await w.call(other, "/api/auth/logout");
    await opening;
    expect(w.sockets.filter((s) => s.tags!.length === 3 && !s.closed)).toEqual([]);
  } finally { (globalThis as any).WebSocketPair = real; }
});

test("the computers' own routes take the machine key only", async () => {
  const w = worker(), session = await w.signIn();
  Object.assign(w.self, { append: () => ({ id: "e1" }), acked: 0, inboxWaiters: new Set(), pushStatus() {}, pushPrs() {}, tellWatchers() {} });
  w.db.run("CREATE TABLE inbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT)");
  w.db.run("CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, json TEXT, ref TEXT)");
  w.self.toInbox({ type: "update" });
  const routes: [string, string, unknown?][] = [["POST", "/api/events", { from: "lead@desk", kind: "notice", text: "Hello" }], ["PUT", "/api/host/state", { status: { active: [] } }], ["PUT", "/api/host/prs", { items: [] }], ["GET", "/api/host/inbox?after=0"]];
  for (const [method, path, body] of routes) {
    const as = async (token: string) => (await w.send(token, path, body ? JSON.stringify(body) : undefined, method)).status;
    expect([path, await as(session), await as("machine-key")]).toEqual([path, 403, 200]);
  }
  expect((await w.send("machine-key", "/api/host/inbox?after=0", undefined, "GET")).items).toHaveLength(1);
});
