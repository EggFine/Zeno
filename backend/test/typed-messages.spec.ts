// The owner's own words reach a discussion as theirs (`own`) from everywhere they type, over the local server and over the
// Worker's inbox, and an MCP client's words do not. The bodies are those the app sends: tests/typed-messages.test.tsx.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { startCloudBridge } from "../src/cloud";
import { type Cfg, P } from "../src/core";
import { setPrDiscuss } from "../src/prs";
import { setOwnerTask, startServer } from "../src/server";
import bodies from "../../tests/fixtures/typed-messages.json";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index", mcpModule = "../cloud/src/mcp";
const { Hub } = await import(workerModule);
const { Mcp } = await import(mcpModule);

const words = bodies.chat.text, all = Object.values(bodies) as object[];
type Heard = { text: string; own?: string; reply?: string };
const ear = () => { const heard: Heard[] = []; return { heard, listen: async (text: string, o: { own?: string; reply?: string }) => { heard.push({ text, own: o.own, reply: o.reply }); } }; };
const until = async (ok: () => boolean) => { for (const end = Date.now() + 30_000; !ok() && Date.now() < end; ) await Bun.sleep(10); expect(ok()).toBe(true); };
const sorted = (heard: Heard[]) => heard.map((h) => `${h.reply ?? "chat"}: ${h.own}`).sort();

test("over the local server", async () => {
  const { heard, listen } = ear();
  const server = startServer({ server: { host: "127.0.0.1", port: 0, token: "test" } } as Cfg, listen)!;
  try {
    for (const body of all) expect((await fetch(`http://127.0.0.1:${server.port}/api/messages`, { method: "POST", headers: { authorization: "Bearer test", "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(200);
    await until(() => heard.length === 3);
    expect(sorted(heard)).toEqual([`T-0005: ${words}`, `T-0116: ${words}`, `chat: ${words}`]);
  } finally { server.stop(true); }
});

test("over the Worker's inbox, where an MCP client's message is nobody's own words, whatever it sends along", async () => {
  mkdirSync(P("agents"), { recursive: true });
  const db = new Database(":memory:"), inbox: any[] = [];
  db.run("CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT)");
  const self = Object.assign(Object.create(Hub.prototype), {
    sql: { exec: (q: string, ...a: any[]) => { const rows = db.query(q).all(...a); return { toArray: () => rows }; } },
    machineIps: new Map(), level: () => "ok", hostOnline: () => true, who: async () => ({ email: "me" }), get: () => null, set: () => {}, mcp: { onChanged() {} },
    append: (e: any) => { const ev = { ...e, id: crypto.randomUUID(), ts: new Date().toISOString() }; db.query("INSERT INTO events (json) VALUES (?)").run(JSON.stringify(ev)); return ev; },
    toInbox: (it: any) => inbox.push({ ...it, seq: inbox.length + 1 }),
  });
  for (const body of all) {
    const r: Response = await Hub.prototype.handle.call(self, new Request("https://hub.test/api/messages", { method: "POST", body: JSON.stringify(body) }));
    expect(r.status).toBe(200);
  }
  const mcp = new Mcp({ sql: self.sql, status: () => ({}), events: () => [], enqueue: () => {}, say: (text: string, ref?: string) => self.ownerMessage(text, ref) });
  await mcp.store().act({ tool: "send_message", text: words, reply_to: "T-0006", thread: true, client_id: "local:9" });
  expect(inbox.length).toBe(4);
  const { heard, listen } = ear();
  setOwnerTask(listen);
  const server = Bun.serve({ port: 0, async fetch(req) {
    const u = new URL(req.url);
    return Response.json(u.pathname === "/api/host/inbox" ? { items: inbox.filter((it) => it.seq > Number(u.searchParams.get("after"))) } : { ok: true, watchers: 0 });
  } });
  startCloudBridge({ cloud: { url: `http://127.0.0.1:${server.port}`, poll_seconds: 600 }, server: { token: "t" } } as any);
  try {
    await until(() => heard.length === 4);
    expect(sorted(heard)).toEqual([`T-0005: ${words}`, `T-0006: undefined`, `T-0116: ${words}`, `chat: ${words}`]);
  } finally { server.stop(true); }
}, 90_000);

// The first words about a pull request make the task they are talked over in, so they go another way than a message.
const aboutPr = (id?: string, note = words) => ({ repo: "acme/app", number: 12, action: "custom", note, ...(id ? { client_id: id } : {}) });
test("words about a pull request that are sent again after a lost reply count once, over the local server", async () => {
  const notes: string[] = [];
  setPrDiscuss(async (pr) => { notes.push(pr.note); return "T-0300"; });
  const server = startServer({ server: { host: "127.0.0.1", port: 0, token: "test" } } as Cfg, async () => {})!;
  const post = (body: object) => fetch(`http://127.0.0.1:${server.port}/api/prs/action`, { method: "POST", headers: { authorization: "Bearer test", "content-type": "application/json" }, body: JSON.stringify(body) });
  try {
    expect((await post({ ...aboutPr("local:5"), number: 0 })).ok).toBe(false); // refused: the next one is no repeat
    for (const r of await Promise.all([post(aboutPr("local:5")), post(aboutPr("local:5"))])) expect(await r.json()).toMatchObject({ ok: true, taskId: "T-0300" });
    await post(aboutPr("local:6")); // the same words, meant as a second message
    await post(aboutPr()); // an app that gives no id
    expect(notes).toEqual([words, words, words]);
  } finally { server.stop(true); setPrDiscuss(null); }
});

test("words about a pull request that are sent again after a lost reply count once, over the Worker", async () => {
  const inbox: any[] = [], kv = new Map<string, string>();
  const self = Object.assign(Object.create(Hub.prototype), {
    machineIps: new Map(), level: () => "ok", hostOnline: () => true, who: async () => ({ email: "me" }), get: (k: string) => JSON.parse(kv.get(k) ?? "null"), set: (k: string, v: unknown) => kv.set(k, JSON.stringify(v)), toInbox: (it: any) => inbox.push(it),
  });
  const post = async (body: object) => (await Hub.prototype.handle.call(self, new Request("https://hub.test/api/prs/action", { method: "POST", body: JSON.stringify(body) }))).json();
  const first = await post(aboutPr("local:5"));
  await Bun.sleep(2);
  expect(await post(aboutPr("local:5"))).toEqual(first);
  await post(aboutPr("local:6"));
  await post(aboutPr());
  expect(inbox.map((it) => it.note)).toEqual([words, words, words]);
  for (let i = 0; i < 40; i++) await post(aboutPr(`local:more-${i}`));
  expect(JSON.parse(kv.get("pr_said")!).length).toBe(20);
});
