// The chat's own box: what Undo puts back into it, and what a saved command typed there sends.
import { expect, open, test } from "nsh/test";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const start = (network: object = {}) => open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.lang": "en" }, width: 1200, height: 800, platform: "macos", network: {
  [`GET ${URL}/api/feed`]: { body: { events: [{ id: "e1", ts: at(-1), from: "lead@studio", kind: "notice", text: "Hello" }] } },
  [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
  ...network,
} } as never);

test("Undo puts a message back above what was typed since", async () => {
  const app = await start();
  await app.waitFor("text:Hello");
  await app.type("id:composer", "Release it today");
  await app.submit("id:composer");
  await app.waitFor("id:recall-send");
  await app.type("id:composer", "And tell the customers");
  await app.press("id:recall-send");
  await app.waitUntil(() => !app.shows("id:recall-send"));
  expect(app.value("id:composer")).toBe("Release it today\nAnd tell the customers");
});

/** The team's settings with one saved command, which another device can change. */
function saved(text: string) {
  const s = { text, reads: 0, slow: 0, down: false, posts: [] as string[] };
  return { s, network: {
    [`GET ${URL}/api/settings`]: async () => {
      s.reads++;
      if (s.down) return { status: 500, body: {} };
      const body = { current: { commands: [{ name: "release", text: s.text }] }, effective: { agents: [], autonomy: "onboarding", routines: [], max_parallel: 2 }, options: { clis: [], autonomy: [] } };
      if (s.slow) await new Promise((done) => setTimeout(done, s.slow));
      return { body };
    },
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => { const m = JSON.parse(r.body!); s.posts.push(m.text); return { body: { id: `o${s.posts.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, client_id: m.client_id } }; },
  } };
}
for (const [name, slow] of [["", 0], [", also when it is sent before they are read", 400]] as const) test(`a command sends the words it has now, not those it had when the app first read it${name}`, async () => {
  const { s, network } = saved("Release to everyone"), app = await start(network);
  await app.waitFor("text:Hello");
  await app.type("id:composer", "/rel");
  await app.waitFor("text:/release");
  await app.clear("id:composer");
  s.text = "Release to the testers only"; // on the phone
  s.slow = slow;
  const reads = s.reads;
  await app.type("id:composer", "/release");
  await app.waitUntil(() => s.reads > reads);
  if (!slow) await app.wait(300);
  await app.submit("id:composer");
  await app.waitUntil(() => s.posts.length === 1, { timeout: 9000 });
  expect(s.posts).toEqual(["Release to the testers only"]);
  expect(s.reads).toBe(reads + 1); // once as the list opens, not with every letter
});

test("a command whose words cannot be read anew sends those the app has", async () => {
  const { s, network } = saved("Release to everyone"), app = await start(network);
  await app.waitFor("text:Hello");
  await app.type("id:composer", "/rel");
  await app.waitFor("text:/release");
  await app.clear("id:composer");
  s.down = true;
  await app.type("id:composer", "/release");
  await app.submit("id:composer");
  await app.waitUntil(() => s.posts.length === 1, { timeout: 9000 });
  expect(s.posts).toEqual(["Release to everyone"]);
});
