/** A picture goes up in parts, so that a poor connection gets it through; what stays behind says why. */
import { expect, test } from "nsh/test";
import { openChat } from "./open-chat";
import { ATTACH_MAX_BYTES, ATTACH_PART_BYTES } from "../src/state/hub";
import { MAX_UPLOAD, UPLOAD_PART } from "../backend/cloud/src/uploads";

const URL = "http://hub.test:8787", PATH = "/media/1798803690986-523a70f0-10490.jpg";
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };
const PHONE = { width: 390, height: 844, platform: "android" } as const;
const photo = (size: number) => { const b = new Uint8Array(size); b.set([0xff, 0xd8, 0xff]); return b; };

/** A hub whose part route answers as `part` says. */
function server(log: { parts: string[]; whole: number; posts: any[] }, part: (n: number, tries: number) => object) {
  const tries = new Map<number, number>();
  return {
    [`GET ${URL}/api/feed`]: { body: { events: [{ id: "e1", ts: new Date(Date.now() - 60_000).toISOString(), from: "owner", kind: "owner", text: "hello" }] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, decisions: [], hosts: [], active: [], recent: [] } },
    [`POST ${URL}/api/uploads/part?*`]: (r: { url: string }) => {
      const q = new URLSearchParams(r.url.split("?")[1]), n = Number(q.get("n")), t = (tries.get(n) ?? 0) + 1;
      tries.set(n, t); log.parts.push(`${n}/${q.get("of")}${q.get("id") ? ` ${q.get("id")}` : ` ${q.get("name")} ${q.get("type")}`}`);
      return part(n, t);
    },
    [`POST ${URL}/api/uploads`]: () => { log.whole++; return { body: { url: PATH } }; },
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => { const b = JSON.parse(r.body!); log.posts.push(b); return { body: { id: `m${log.posts.length}`, ts: new Date().toISOString(), from: "owner", kind: "owner", text: b.text, client_id: b.client_id, attachments: b.attachments } }; },
  };
}
const newLog = () => ({ parts: [] as string[], whole: 0, posts: [] as any[] });
async function sending(log: ReturnType<typeof newLog>, part: (n: number, tries: number) => object, size = ATTACH_PART_BYTES * 2 + 10) {
  const app = await openChat("../App.tsx", { storage: STORAGE, network: server(log, part), ...PHONE });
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
  expect(log.posts[0]).toMatchObject({ text: "Look at this", attachments: [PATH] });
  expect(log.whole).toBe(0);
  app.dispose();
});

test("a server from before parts gets the picture whole, and a small one always goes whole", async () => {
  for (const size of [ATTACH_PART_BYTES * 2, ATTACH_PART_BYTES]) {
    const log = newLog();
    const app = await sending(log, () => ({ status: 404, body: { error: "not found" } }), size);
    await app.waitUntil(() => log.posts.length === 1, { timeout: 8000 });
    expect([log.parts.length, log.whole]).toEqual([size > ATTACH_PART_BYTES ? 1 : 0, 1]);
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
