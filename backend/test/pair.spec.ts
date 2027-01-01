// A device signs in with a one-time link that the owner's machine, or a device already signed in, made: no email, no 2FA.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { L, setLang } from "../cloud/src/i18n";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

function worker(env: Record<string, string> = { HUB_OWNER_EMAIL: "me@example.com" }) {
  const db = new Database(":memory:"), kv = new Map<string, string>(), alerts: string[] = [];
  db.run("CREATE TABLE inbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT)");
  db.run("CREATE TABLE sessions (id TEXT, email TEXT, created INTEGER, last_seen INTEGER, ua TEXT, scope TEXT)");
  db.run("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)");
  const self = Object.assign(Object.create(Hub.prototype), {
    env, machineIps: new Map(), mem: { delete: (k: string) => kv.delete(k) }, level: () => "ok", mcp: { onChanged() {} }, alert: (t: string) => void alerts.push(t),
    sql: { exec: (q: string, ...args: any[]) => { const rows = db.query(q).all(...args); return { toArray: () => rows }; } },
    get: (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null), set: (k: string, v: unknown) => void kv.set(k, JSON.stringify(v)),
    who: async (req: Request) => ({ machine: "machine", owner: { session: "s", scope: "owner" }, mcp: { session: "m", scope: "mcp" } } as any)[req.headers.get("x-as") ?? ""] ?? null,
  });
  const call = async (as: string, path: string, body?: unknown) => {
    const r: Response = await Hub.prototype.handle.call(self, new Request(`https://hub.test${path}`, { method: "POST", headers: { "x-as": as, "user-agent": "test" }, body: JSON.stringify(body ?? {}) }));
    return { status: r.status, ...(await r.json() as any) };
  };
  return { hub: self, call, alerts, kv, sessions: () => db.query("SELECT * FROM sessions").all() as any[] };
}

test("a pairing link signs one device in, once, and the owner hears of it", async () => {
  const w = worker(), { code, url, expires } = await w.call("machine", "/api/host/pair");
  expect(url).toBe(`https://hub.test/#pair=${code}`); // after "#": never sent to a server, never in a log
  expect(expires - Date.now()).toBeLessThanOrEqual(10 * 60_000);
  expect(w.kv.get("pair")).not.toContain(code); // only its hash is kept
  const r = await w.call("", "/api/auth/pair", { code: `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}` });
  expect(r.session).toMatch(/^[0-9a-f]{64}$/);
  expect(w.sessions()).toMatchObject([{ email: "me@example.com", scope: "owner" }]);
  expect(w.alerts).toHaveLength(1);
  expect((await w.call("", "/api/auth/pair", { code })).status).toBe(401);
  expect(w.sessions()).toHaveLength(1);
});

test("the app is told whose session it is, by GET /api/status alone", async () => {
  const account = async (env: Record<string, string>, own: boolean) => {
    const w = worker(env), { code } = await w.call("machine", "/api/host/pair"), { session } = await w.call("", "/api/auth/pair", { code });
    Object.assign(w.hub, { who: Hub.prototype.who, hostOnline: () => true }); // the real check, by the session just made
    const r: Response = await w.hub.handle(new Request("https://hub.test/api/status", { headers: { authorization: `Bearer ${own ? session : env.HUB_TOKEN}` } }));
    expect(r.status).toBe(200);
    expect(JSON.stringify(w.hub.statusView())).not.toContain("@"); // what is pushed to every device
    return (await r.json() as any).account;
  };
  const env = { HUB_TOKEN: "machine-key", HUB_OWNER_EMAIL: "Me@example.com, other@example.com" };
  expect([await account(env, true), await account(env, false)]).toEqual(["me@example.com", "me@example.com"]);
  expect(await account({ HUB_TOKEN: "machine-key" }, true)).toBeUndefined(); // no owner email: nothing to tell
});

test("a link made on a signed-in device signs in the same owner, not the first one", async () => {
  const w = worker({ HUB_OWNER_EMAIL: "me@example.com,other@example.com" });
  w.hub.who = async (req: Request) => (req.headers.get("x-as") ? { session: "s", scope: "owner", email: "other@example.com" } : null);
  await w.call("", "/api/auth/pair", { code: (await w.call("owner", "/api/host/pair")).code });
  expect(w.sessions()).toMatchObject([{ email: "other@example.com", scope: "owner" }]);
});

test("only the machine key or a signed-in device makes one; a connector's token does not", async () => {
  const w = worker();
  expect([(await w.call("owner", "/api/host/pair")).status, (await w.call("mcp", "/api/host/pair")).status, (await w.call("", "/api/host/pair")).status]).toEqual([200, 403, 401]);
});

test("wrong codes use it up, a new one replaces the last, and an old one is refused", async () => {
  const w = worker({}), first = (await w.call("machine", "/api/host/pair")).code, second = (await w.call("machine", "/api/host/pair")).code;
  expect((await w.call("", "/api/auth/pair", { code: first })).status).toBe(401);
  for (let i = 0; i < 4; i++) expect((await w.call("", "/api/auth/pair", { code: "AAAAAAAA" })).status).toBe(401);
  expect((await w.call("", "/api/auth/pair", { code: second })).status).toBe(401); // five wrong tries and it is gone
  const third = (await w.call("machine", "/api/host/pair")).code;
  w.kv.set("pair", JSON.stringify({ ...JSON.parse(w.kv.get("pair")!), expires: Date.now() - 1 }));
  expect((await w.call("", "/api/auth/pair", { code: third })).status).toBe(401);
  expect(w.sessions()).toHaveLength(0);
});

test("requests at the same moment neither use a code twice nor get more than five tries", async () => {
  const w = worker(), { code } = await w.call("machine", "/api/host/pair");
  const both = await Promise.all([1, 2, 3].map(() => w.call("", "/api/auth/pair", { code })));
  expect(both.map((r) => r.status).sort()).toEqual([200, 401, 401]);
  expect(w.sessions()).toHaveLength(1);
  const next = (await w.call("machine", "/api/host/pair")).code;
  await Promise.all(Array.from({ length: 5 }, () => w.call("", "/api/auth/pair", { code: "BBBBBBBB" })));
  expect((await w.call("", "/api/auth/pair", { code: next })).status).toBe(401);
});

test("the Worker writes in the language picked in the app, else the deploy's", () => {
  const lang = (settings: unknown, env = "en") => Hub.prototype.language.call({ get: () => settings, env: { HUB_LANG: env } });
  expect([lang(null), lang({ effective: { language: "zh" } }), lang({ current: { owner: { language: "en" } }, effective: { language: "zh" } }, "zh")]).toEqual(["en", "zh", "en"]);
  setLang("zh"); expect(L("a", "b")).toBe("b"); setLang("en"); expect(L("a", "b")).toBe("a"); setLang("zh");
});
