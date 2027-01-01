import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { MAX_UPLOAD, UPLOAD_PART, uploadPart } from "../cloud/src/uploads";
import type { Cfg } from "../src/core";
import { MEDIA, startServer } from "../src/server";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

type Call = (path: string, body?: Uint8Array) => Promise<Response>;
/** The Worker's request handler over an in-memory database, without Cloudflare's runtime. */
function cloud(): { call: Call; stop: () => void; rows?: (id: string) => number[] } {
  const db = new Database(":memory:");
  db.run("CREATE TABLE media (id TEXT, n INTEGER, type TEXT, data BLOB, PRIMARY KEY (id, n))");
  const self = Object.assign(Object.create(Hub.prototype), {
    sql: { exec: (q: string, ...args: any[]) => { const rows = db.query(q).all(...args) as any[]; return { toArray: () => rows, one: () => rows[0] }; } },
    machineIps: new Map(), credential: () => "", who: async () => ({ email: "me" }),
  });
  return { call: (path, body) => Hub.prototype.handle.call(self, new Request(`https://hub.test${path}`, body ? { method: "POST", body } : {})), stop: () => db.close(),
    rows: (id) => (db.query("SELECT n FROM media WHERE id = ? ORDER BY n").all(id) as { n: number }[]).map((r) => r.n) };
}
function local(): ReturnType<typeof cloud> {
  const server = startServer({ server: { host: "127.0.0.1", port: 0, token: "test" } } as Cfg, async () => {})!;
  return { call: (path, body) => fetch(`http://127.0.0.1:${server.port}${path}`, { headers: { authorization: "Bearer test" }, ...(body ? { method: "POST", body } : {}) }), stop: () => void server.stop(true) };
}

const picture = new Uint8Array(UPLOAD_PART * 2 + 1000).map((_, i) => (i * 31) % 251);
picture.set([0xff, 0xd8, 0xff]);
const part = (n: number) => picture.slice(n * UPLOAD_PART, (n + 1) * UPLOAD_PART);

for (const [where, open] of [["the cloud", cloud], ["the local server", local]] as const)
  test(`${where} puts a file together from its parts, and takes one again`, async () => {
    const { call, stop, rows } = open(), made: string[] = [];
    try {
      const first = await call("/api/uploads/part?n=0&of=3&name=10490.jpg&type=application/octet-stream", part(0));
      expect(first.status).toBe(200);
      const { url } = (await first.json()) as { url: string }, id = encodeURIComponent(url.slice(7));
      made.push(url);
      expect(url).toMatch(/^\/media\/\d{13}-[0-9a-f]{8}-10490\.jpg$/);
      expect((await call(`/api/uploads/part?n=2&of=3&id=${id}`, part(2))).status).toBe(409); // one is missing in between
      for (const n of [1, 1, 2, 2, 1]) expect(await (await call(`/api/uploads/part?n=${n}&of=3&id=${id}`, part(n))).json()).toEqual({ url }); // a late one changes nothing
      const back = await call(url);
      expect(back.headers.get("content-type")).toBe("image/jpeg");
      expect(Buffer.compare(Buffer.from(await back.arrayBuffer()), Buffer.from(picture))).toBe(0);
      const { url: whole } = (await (await call("/api/uploads/part?n=0&of=3&name=a.jpg", picture)).json()) as { url: string }; // all in one request
      made.push(whole);
      expect((await call(`/api/uploads/part?n=1&of=3&id=${encodeURIComponent(whole.slice(7))}`, picture.slice(UPLOAD_PART))).status).toBe(200);
      const same = await call(whole);
      expect([same.headers.get("content-type"), Buffer.compare(Buffer.from(await same.arrayBuffer()), Buffer.from(picture))]).toEqual(["image/jpeg", 0]);
      expect((await call("/api/uploads/part?n=1&of=3&id=1798803690986-523a70f0-gone.jpg", part(1))).status).toBe(409);
      if (rows) expect([rows(url.slice(7)), rows(whole.slice(7))]).toEqual([[0, 1, 2], [0]]); // rows are billed: one for a request, none for what came again
      const { url: mixed } = (await (await call("/api/uploads/part?n=0&of=3&name=b.jpg", picture.slice(0, UPLOAD_PART * 2))).json()) as { url: string }; // two of them, then a request that starts inside
      made.push(mixed);
      expect((await call(`/api/uploads/part?n=1&of=3&id=${encodeURIComponent(mixed.slice(7))}`, picture.slice(UPLOAD_PART))).status).toBe(200);
      expect(Buffer.compare(Buffer.from(await (await call(mixed)).arrayBuffer()), Buffer.from(picture))).toBe(0);
    } finally { stop(); for (const u of made) rmSync(join(MEDIA, u.slice(7)), { force: true }); }
  });

test("the cloud keeps a request of many parts in rows its database takes", async () => {
  const { call, stop, rows } = cloud(), big = new Uint8Array(UPLOAD_PART * 70 + 5).map((_, i) => (i * 31) % 251);
  const { url } = (await (await call("/api/uploads/part?n=0&of=71&name=big.bin", big)).json()) as { url: string };
  expect(rows!(url.slice(7))).toEqual([0, 32, 64]); // 1 MB each: 2 MB is the most
  expect(Buffer.compare(Buffer.from(await (await call(url)).arrayBuffer()), Buffer.from(big))).toBe(0);
  stop();
});

test("a part says where it belongs, and no file gets past the limit", () => {
  const ask = (q: string, size = UPLOAD_PART) => { const r = uploadPart(new URLSearchParams(q), size); return "error" in r ? r.status : r.n; };
  const id = "id=1798803690986-523a70f0-a.jpg", most = MAX_UPLOAD / UPLOAD_PART;
  expect(ask("n=0&of=2&name=a.jpg")).toBe(0);
  expect(ask(`n=${most - 1}&of=${most}&${id}`)).toBe(most - 1);
  expect(ask(`n=0&of=${most + 1}&name=a.jpg`)).toBe(413);
  expect(ask("n=0&of=2&name=a.jpg", 10)).toBe(400); // only the last is short
  expect(ask(`n=1&of=2&${id}`, 10)).toBe(1);
  expect(ask(`n=1&of=2&${id}`, 0)).toBe(400);
  expect(ask(`n=1&of=2&${id}`, UPLOAD_PART + 1)).toBe(400);
  expect([ask(`n=1&of=4&${id}`, UPLOAD_PART * 2), ask(`n=1&of=4&${id}`, UPLOAD_PART * 2 + 1), ask(`n=1&of=3&${id}`, UPLOAD_PART * 2 + 1), ask(`n=1&of=4&${id}`, UPLOAD_PART * 2 - 1)]).toEqual([1, 1, 400, 400]);
  for (const q of ["n=2&of=2", "n=-1&of=2", "n=1", "n=1&of=2&id=../../x", "n=1&of=2&id=1798803690986-523a70f0-../x", "n=1&of=2&id=1798820402777-report.md"]) expect(ask(q)).toBe(400);
});
