// The app catches up with GET /api/feed: by the order in which events came in, once it knows how far it got.
import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

function worker() {
  const db = new Database(":memory:");
  db.run("CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, json TEXT)");
  const hub = Object.assign(Object.create(Hub.prototype), { machineIps: new Map(), who: async () => ({ session: "s", scope: "owner" }), sql: { exec: (q: string, ...a: any[]) => { const rows = db.query(q).all(...a); return { toArray: () => rows }; } } });
  return {
    add: (text: string, ts: string) => db.run("INSERT INTO events (ts, json) VALUES (?, ?)", [ts, JSON.stringify({ text, ts })]),
    feed: async (query = "") => {
      const r = await (await Hub.prototype.handle.call(hub, new Request(`https://hub.test/api/feed${query}`))).json() as { events: { text: string }[]; seq: number; more?: number };
      return { texts: r.events.map((e) => e.text), seq: r.seq, ...(r.more ? { more: r.more } : {}) };
    },
    clear: (upTo: number) => db.run("DELETE FROM events WHERE seq <= ?", [upTo]),
    plan: (q: string, ...a: any[]) => (db.query(`EXPLAIN QUERY PLAN ${q}`).all(...a) as { detail: string }[]).map((r) => r.detail).join("; "),
  };
}

test("an event that came in late, or from a slow clock, is in the next answer", async () => {
  const w = worker();
  expect(await w.feed()).toEqual({ texts: [], seq: 0 });
  w.add("question", "2027-01-01T10:00:00Z");
  const first = await w.feed();
  expect(first).toEqual({ texts: ["question"], seq: 1 });
  w.add("held up on its way", "2027-01-01T09:58:00Z");
  w.add("in time", "2027-01-01T10:01:00Z");
  expect(await w.feed(`?since=2027-01-01T10:00:00Z&after=${first.seq}`)).toEqual({ texts: ["held up on its way", "in time"], seq: 3 });
  expect(await w.feed("?since=2027-01-01T10:01:00Z&after=3")).toEqual({ texts: [], seq: 3 });
});

test("a message in time is not pushed out by the old ones a machine uploads at once behind it", async () => {
  const w = worker();
  w.add("question", "2027-01-01T10:00:00Z");
  w.add("in time", "2027-01-01T10:05:00Z");
  for (let i = 0; i < 300; i++) w.add(`late ${i}`, `2027-01-01T09:00:00.${String(i).padStart(3, "0")}Z`);
  const { texts, seq } = await w.feed("?since=2027-01-01T10:00:00Z&after=1");
  expect([texts.length, texts[0], texts[1], texts.at(-1), seq]).toEqual([301, "in time", "late 0", "late 299", 302]);
});

test("by time without `after`, and when it is from another hub; never more than the newest 300", async () => {
  const w = worker();
  for (let i = 0; i < 400; i++) w.add(`m${i}`, `2027-01-01T10:00:00.${String(i).padStart(3, "0")}Z`);
  expect((await w.feed("?since=2027-01-01T10:00:00.397Z")).texts).toEqual(["m398", "m399"]);
  expect((await w.feed("?since=2027-01-01T10:00:00.397Z&after=9000")).texts).toEqual(["m398", "m399"]);
  const all = await w.feed("?since=2027-01-01T10:00:00.397Z&after=0");
  expect([all.texts.length, all.texts[0], all.texts.at(-1)]).toEqual([300, "m100", "m399"]);
});

test("more than one answer holds: the rest is there to ask for, 300 at a time by key, down to where the client was", async () => {
  const w = worker(), at = (i: number) => `2027-01-01T10:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z`;
  for (let i = 1; i <= 1000; i++) w.add(`m${i}`, at(i));
  const first = await w.feed(`?since=${at(100)}&after=100`);
  expect([first.texts.length, first.texts[0], first.texts.at(-1), first.seq, first.more]).toEqual([300, "m701", "m1000", 1000, 701]);
  const got: string[][] = [];
  for (let before = first.more; before; ) { const part = await w.feed(`?after=100&before=${before}`); got.push(part.texts); before = part.more; }
  expect(got.map((g) => [g.length, g[0], g.at(-1)])).toEqual([[300, "m401", "m700"], [300, "m101", "m400"]]);
  expect((await w.feed(`?since=${at(700)}&after=700`)).more).toBeUndefined(); // 300 exactly: all there
  expect((await w.feed()).more).toBeUndefined(); // the first look: the history goes on further back, nothing was missed
});

test("the rest is walked by key, whatever was cleared away meanwhile", async () => {
  const w = worker();
  for (let i = 1; i <= 700; i++) w.add(`m${i}`, "2027-01-01T10:00:00Z");
  w.clear(350);
  const part = await w.feed("?after=10&before=401");
  expect([part.texts.length, part.texts[0], part.texts.at(-1), part.more]).toEqual([50, "m351", "m400", undefined]);
  expect(w.plan("SELECT seq, json FROM events WHERE seq > ? AND seq < ? ORDER BY seq DESC LIMIT 300", 10, 401)).toMatch(/SEARCH events USING INTEGER PRIMARY KEY/);
});
