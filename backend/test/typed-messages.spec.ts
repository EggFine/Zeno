// The owner's own words reach a discussion as theirs (`own`) from everywhere they type, over the local server and over the
// Worker's inbox, and an MCP client's words do not. The bodies are those the app sends: tests/typed-messages.test.tsx.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { startCloudBridge } from "../src/cloud";
import { type Cfg, P } from "../src/core";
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
