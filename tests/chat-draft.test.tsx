// The chat's own box: what Undo puts back into it, and what a saved command typed there sends.
import { expect, test } from "nsh/test";
import { open } from "./open";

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

const RESULT = (n: number) => `Result number ${n}`;
for (const [name, first, then] of [["a message while a reply is being written", 0, 1], ["a reply while a message is being written", 1, 0], ["a reply while one to somebody else is being written", 1, 2], ["a reply while another to the same is being written", 1, 1]] as const)
  test(`Undo of ${name} gives each its own words`, async () => {
    const posts: [string, string?][] = [];
    const app = await start({
      [`GET ${URL}/api/feed`]: { body: { events: [1, 2].map((n) => ({ id: `n${n}`, ts: at(n - 9), from: "lead@studio", kind: "notice", ref: `T-000${n}`, text: RESULT(n) })) } },
      [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => { const m = JSON.parse(r.body!); posts.push([m.text, m.reply_to]); return { body: { id: `o${posts.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, client_id: m.client_id } }; },
    });
    const write = async (words: string, to: number) => {
      if (to) { await app.hover(`id:msg-n${to}`); await app.waitFor(`id:reply-n${to}`); await app.press(`id:reply-n${to}`); await app.waitFor("id:reply-chip"); }
      await app.type("id:composer", words);
    };
    const box = () => [app.value("id:composer"), app.texts("id:reply-chip >> text:/Result/").join()], holds = (words: string, to: number) => app.waitUntil(() => box().join("|") === `${words}|${to ? RESULT(to) : ""}`);
    await app.waitFor(`text:${RESULT(2)}`);
    await write("Not today", first);
    await app.submit("id:composer");
    await app.waitFor("id:recall-send");
    await write("And tell the customers", then);
    await app.press("id:recall-send");
    if (first === then) return holds("Not today\nAnd tell the customers", first);
    await holds("Not today", first);
    await app.clear("id:composer"); // thought better of it
    await holds("And tell the customers", then);
    await app.submit("id:composer");
    await app.waitFor("id:recall-send");
    await write("Or tomorrow", first);
    await app.press("id:recall-send");
    await holds("And tell the customers", then);
    await app.submit("id:composer");
    await holds("Or tomorrow", first);
    await app.submit("id:composer");
    await app.waitUntil(() => posts.length === 2, { timeout: 9000 });
    expect(posts.map(([text, to]) => [text, to ?? ""])).toEqual([["And tell the customers", then ? `T-000${then}` : ""], ["Or tomorrow", first ? `T-000${first}` : ""]]);
  });

const OLD_WORDS = "text:/Couldn’t read the newest words of “\\/release” in time/";
/** The team's settings with one saved command, which another device can change. */
function saved(text: string) {
  const s = { text, reads: 0, slow: 0, down: false, until: null as Promise<void> | null, posts: [] as string[] };
  return { s, network: {
    [`GET ${URL}/api/settings`]: async () => {
      s.reads++;
      if (s.down && !s.until) return { status: 500, body: {} };
      const body = { current: { commands: [{ name: "release", text: s.text }] }, effective: { agents: [], autonomy: "onboarding", routines: [], max_parallel: 2 }, options: { clis: [], autonomy: [] } };
      if (s.slow) await new Promise((done) => setTimeout(done, s.slow));
      if (s.until) { await s.until; return s.down ? { status: 500, body: {} } : { body }; }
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
  expect(app.shows(OLD_WORDS)).toBe(false);
  expect(s.reads).toBe(reads + 1); // once as the list opens, not with every letter
});

for (const [name, late] of [["cannot be read anew", false], ["are not read in time", true]] as const) test(`a command whose words ${name} sends those the app has, and says so`, async () => {
  const { s, network } = saved("Release to everyone"), app = await start(network);
  let read!: () => void;
  await app.waitFor("text:Hello");
  await app.type("id:composer", "/rel");
  await app.waitFor("text:/release");
  await app.clear("id:composer");
  s.text = "Release to the testers only";
  if (late) s.until = new Promise((done) => (read = done));
  else s.down = true;
  await app.type("id:composer", "/release");
  await app.submit("id:composer");
  if (!late) await app.waitFor(OLD_WORDS); // while Undo is still there
  await app.waitUntil(() => s.posts.length === 1, { timeout: 9000 });
  await app.waitFor(OLD_WORDS);
  read?.();
  await app.wait(300);
  expect(s.posts).toEqual(["Release to everyone"]);
});

test("a command taken back before its words were read says nothing of them", async () => {
  const { s, network } = saved("Release to everyone"), app = await start(network);
  let read!: () => void;
  await app.waitFor("text:Hello");
  await app.type("id:composer", "/rel");
  await app.waitFor("text:/release");
  await app.clear("id:composer");
  s.until = new Promise((done) => (read = done));
  s.down = true;
  await app.type("id:composer", "/release");
  await app.submit("id:composer");
  await app.waitFor("id:recall-send");
  await app.press("id:recall-send");
  await app.waitUntil(() => app.value("id:composer") === "Release to everyone");
  read();
  await app.wait(300);
  expect([app.value("id:composer"), app.shows(OLD_WORDS), s.posts]).toEqual(["Release to everyone", false, []]);
});
