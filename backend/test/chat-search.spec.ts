// Looking for something said: a bounded step back per request, on the Worker and on the local server.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { SEARCH_HITS, SEARCH_ROWS, says, searchStep, searchWords } from "../../src/state/chat-search";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);
const said = (i: number, text: string, o: object = {}) => ({ id: `e${i}`, ts: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(), from: "lead@studio", kind: "notice", text, ...o });

test("every word counts, in any order and case; files by name; sign-in links and quiet lines never", () => {
  expect(searchWords("  Login  登录 login ")).toEqual(["login", "登录"]);
  expect(says(said(1, "修好了 Login 测试"), searchWords("测试 login"))).toBe(true);
  expect(says(said(1, "修好了登录"), searchWords("登录 发布"))).toBe(false);
  expect(says(said(1, "", { attachments: ["/media/报价单.xlsx"] }), ["报价单"])).toBe(true);
  expect([says(said(1, "login", { kind: "login" }), ["login"]), says(said(1, "login", { quiet: true }), ["login"]), says(said(1, "x"), [])]).toEqual([false, false, false]);
});

test("the Worker walks back by key, a step at a time, and stops reading once it has enough", async () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, json TEXT)");
  const put = db.prepare("INSERT INTO events (ts, json) VALUES (?, ?)");
  for (let i = 1; i <= 2500; i++) { const e = said(i, i === 3 ? "最早的报价" : i > 2400 ? "每日报告" : "别的"); put.run(e.ts, JSON.stringify(e)); }
  let read = 0;
  const self = Object.assign(Object.create(Hub.prototype), { env: {}, machineIps: new Map(), mem: new Map(), level: () => "ok", mcp: { onChanged() {} },
    sql: { exec: (q: string, ...a: any[]) => { const rows = db.query(q).all(...a) as any[]; return { toArray: () => rows, *[Symbol.iterator]() { for (const r of rows) { read++; yield r; } } }; } },
    get: () => null, set: () => {}, who: async (r: Request) => ({ owner: { session: "s", scope: "owner" }, mcp: { session: "m", scope: "mcp" } } as any)[r.headers.get("x-as") ?? ""] ?? null });
  const get = async (q: string, before = "", as = "owner") => {
    read = 0;
    const r: Response = await Hub.prototype.handle.call(self, new Request(`https://hub.test/api/feed/search?q=${encodeURIComponent(q)}&before=${before}`, { headers: { "x-as": as } }));
    return { status: r.status, ...(await r.json() as any) };
  };
  const first = await get("报告");
  expect([first.events.length, first.events[0].id, read]).toEqual([SEARCH_HITS, "e2500", SEARCH_HITS]);
  expect((await get("报告", first.next)).events[0].id).toBe(`e${2500 - SEARCH_HITS}`);
  const a = await get("报价"), b = await get("报价", a.next), c = await get("报价", b.next);
  expect([a.events.length, b.events.length, c.events.map((e: any) => e.id), c.next]).toEqual([0, 0, ["e3"], null]);
  expect([a.back, read]).toEqual([said(1501, "").ts, 500]);
  expect([(await get("报价", "", "mcp")).status, (await get("报价", "", "")).status]).toEqual([403, 401]);
  expect(SEARCH_ROWS).toBe(1000);
});

test("nothing to look for finds nothing and reads nothing", () => {
  expect(searchStep((function* () { throw new Error("read"); yield { at: "1", event: said(1, "x") }; })(), "  ")).toEqual({ events: [], next: null });
});
