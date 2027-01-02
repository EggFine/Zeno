/** A picture goes up in parts, so that a poor connection gets it through; what stays behind says why. */
import { expect, test } from "nsh/test";
import { openChat } from "./open-chat";
import { ATTACH_MAX_BYTES, ATTACH_PART_BYTES } from "../src/state/hub";
import { MAX_UPLOAD, UPLOAD_PART } from "../backend/cloud/src/uploads";

const URL = "http://hub.test:8787", PATH = "/media/1798803690986-523a70f0-10490.jpg";
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };
const PHONE = { width: 390, height: 844, platform: "android" } as const;
const P = ATTACH_PART_BYTES, SIZE = P * 2 + 10;
/** Bytes that say where they belong: no two parts are alike. */
const letter = (i: number) => 97 + ((i * 7 + Math.floor(i / 1000)) % 26);
/** The same bytes, a thousand at a time: one by one, 3 MB of them took longer on a busy machine than the runtime lets a step compute. */
const LINES = Array.from({ length: 26 }, (_, s) => new Uint8Array(1000).map((_, j) => 97 + ((j * 7 + s) % 26)));
const photo = (size: number) => {
  const out = new Uint8Array(size);
  for (let k = 0; k * 1000 < size; k++) out.set(LINES[(k * 7001) % 26]!.subarray(0, size - k * 1000), k * 1000);
  return out;
};
const text = (from: number, to: number) => { let t = ""; for (let i = from; i < to; i++) t += String.fromCharCode(letter(i)); return t; };

/** A hub whose part route answers as `part` says. */
function server(log: ReturnType<typeof newLog>, part: (n: number, tries: number) => object, message: (tries: number) => object | null) {
  const tries = new Map<number, number>();
  return {
    [`GET ${URL}/api/feed`]: { body: { events: [{ id: "e1", ts: new Date(Date.now() - 60_000).toISOString(), from: "owner", kind: "owner", text: "hello" }] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, decisions: [], hosts: [], active: [], recent: [] } },
    [`POST ${URL}/api/uploads/part?*`]: (r: { url: string; body?: string | null }) => {
      const q = new URLSearchParams(r.url.split("?")[1]), n = Number(q.get("n")), t = (tries.get(n) ?? 0) + 1;
      tries.set(n, t); log.parts.push(`${n}/${q.get("of")}${q.get("id") ? ` ${q.get("id")}` : ` ${q.get("name")} ${q.get("type")}`}`);
      log.bytes.push(r.body ?? "");
      return part(n, t);
    },
    [`POST ${URL}/api/uploads`]: () => { log.whole++; return { body: { url: PATH } }; },
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => { const b = JSON.parse(r.body!); log.posts.push(b); return message(log.posts.length) ?? { body: { id: `m${log.posts.length}`, ts: new Date().toISOString(), from: "owner", kind: "owner", text: b.text, client_id: b.client_id, attachments: b.attachments } }; },
  };
}
const newLog = () => ({ parts: [] as string[], bytes: [] as string[], whole: 0, posts: [] as any[] });
async function sending(log: ReturnType<typeof newLog>, part: (n: number, tries: number) => object, size = SIZE, message: (tries: number) => object | null = () => null) {
  const app = await openChat("../App.tsx", { storage: STORAGE, network: server(log, part, message), clock: {}, ...PHONE });
  await app.waitFor("id:composer");
  app.onPick(() => [{ name: "10490.jpg", type: "image/jpeg", data: photo(size) }]);
  await app.press("id:attach"); await app.press("id:attach-photos");
  await app.waitFor("id:attachment");
  await app.type("id:composer", "Look at this");
  await app.press("id:send");
  return app;
}
const ID = PATH.slice(7), took = () => ({ body: { url: PATH } });

test("the app and the server cut files the same way", () => {
  expect([ATTACH_PART_BYTES, ATTACH_MAX_BYTES]).toEqual([UPLOAD_PART, MAX_UPLOAD]);
});

test("a part that is cut off is sent again by itself, and the message follows the last one", async () => {
  const log = newLog();
  const app = await sending(log, (n, t) => (n === 1 && t === 1 ? { error: "connection reset" } : took()));
  await app.waitUntil(() => log.posts.length === 1, { timeout: 15000 });
  expect(log.parts).toEqual(["0/3 10490.jpg image/jpeg", `1/3 ${ID}`, `1/3 ${ID}`, `2/3 ${ID}`]);
  // it went fast, so the second request took all that was left; after the cut it goes in small steps again
  expect(log.bytes.map((b) => b.length)).toEqual([P, P + 10, P, 10]);
  expect([text(0, P), text(P, SIZE), text(P, P * 2), text(P * 2, SIZE)].map((t, i) => t === log.bytes[i])).toEqual([true, true, true, true]);
  expect(log.posts[0]).toMatchObject({ text: "Look at this", attachments: [PATH] });
  expect(log.whole).toBe(0);
  app.dispose();
});

test("a connection that turns slow in the middle still gets the picture through", async () => {
  const log = newLog();
  // one part takes 25 seconds from then on, so what had four times that to go is cut off after a minute
  const app = await sending(log, (n) => (n === 0 ? took() : log.bytes.at(-1)!.length > P ? { error: "timed out", delay: 61_000 } : { ...took(), delay: 25_000 }), P * 5);
  await app.waitUntil(() => log.posts.length === 1, { timeout: 300_000 });
  expect(log.bytes.map((b) => b.length / P)).toEqual([1, 2, 1, 1, 1, 1]);
  expect(log.parts.map((p) => p[0])).toEqual(["0", "1", "1", "2", "3", "4"]);
  app.dispose();
});

test("on a fast connection requests grow to 1 MB and no further", async () => {
  const log = newLog();
  const app = await sending(log, took, P * 100);
  await app.waitUntil(() => log.posts.length === 1, { timeout: 20_000 });
  expect(log.bytes.map((b) => b.length / P)).toEqual([1, 2, 4, 8, 16, 32, 32, 5]);
  app.dispose();
});

test("a picture gets through at 2 KB a second", async () => {
  const log = newLog();
  const app = await sending(log, () => { const ms = log.bytes.at(-1)!.length / 2; return ms < 60_000 ? { ...took(), delay: ms } : { error: "timed out", delay: 60_000 }; }, 160 * 1024);
  await app.waitUntil(() => log.posts.length === 1, { timeout: 300_000 });
  expect(log.bytes.map((b) => b.length)).toEqual([P, P, P, P, P]); // never more than one at a time
  app.dispose();
});

test("a server from before parts gets the picture whole, and a small one always goes whole", async () => {
  for (const size of [P * 2, P]) {
    const log = newLog();
    const app = await sending(log, () => ({ status: 404, body: { error: "not found" } }), size);
    await app.waitUntil(() => log.posts.length === 1, { timeout: 8000 });
    expect([log.parts.length, log.whole]).toEqual([size > P ? 1 : 0, 1]);
    app.dispose();
  }
});

test("a picture that stays behind says why, and Retry goes on where it stopped", async () => {
  const log = newLog();
  let through = false;
  const app = await sending(log, (n) => (n === 1 && !through ? { status: 413, body: { error: "file too large" } } : took()));
  await app.waitFor("id:send-why", { timeout: 8000 });
  expect(app.texts("id:send-why").join("")).toBe("Couldn’t upload 10490.jpg (413)");
  expect(app.shows("Look at this")).toBe(true);
  through = true;
  await app.press("label:Retry sending");
  await app.waitUntil(() => log.posts.length === 1, { timeout: 4000 });
  expect(log.parts.map((p) => p[0])).toEqual(["0", "1", "1", "2"]);
  await app.waitUntil(() => app.count("id:send-why") === 0);
  app.dispose();
});

test("a server that lost the beginning gets the picture from the start", async () => {
  const log = newLog();
  const app = await sending(log, (n, t) => (n === 1 && t === 1 ? { status: 409, body: { error: "upload not found" } } : took()));
  await app.waitFor("id:send-why", { timeout: 8000 });
  await app.press("label:Retry sending");
  await app.waitUntil(() => log.posts.length === 1, { timeout: 4000 });
  expect(log.parts.map((p) => p[0])).toEqual(["0", "1", "0", "1"]);
  app.dispose();
  const back = newLog(); // and whole when it was replaced by one from before parts
  const old = await sending(back, (n) => (n ? { status: 404, body: { error: "not found" } } : took()));
  await old.waitUntil(() => back.posts.length === 1, { timeout: 8000 });
  expect([back.parts.length, back.whole]).toEqual([2, 1]);
  old.dispose();
});

test("a refused message sends its picture anew only when the picture may be why", async () => {
  for (const [status, parts] of [[400, ["0", "1", "0", "1"]], [503, ["0", "1"]]] as const) {
    const log = newLog();
    const app = await sending(log, took, SIZE, (t) => (t === 1 ? { status, body: { error: "no" } } : null));
    await app.waitFor("id:send-why", { timeout: 8000 });
    expect(app.texts("id:send-why").join("")).toBe(`Send failed (${status})`);
    await app.press("label:Retry sending");
    await app.waitUntil(() => log.posts.length === 2, { timeout: 4000 });
    expect(log.parts.map((p) => p[0])).toEqual([...parts]);
    app.dispose();
  }
});
