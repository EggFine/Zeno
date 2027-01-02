// The card of an AI account's sign-in takes the code from the page, done or cancel. A question about it goes to the assistant, and the
// card stays. The hub never lists a sign-in among its open cards, so that list says nothing about it.
import { expect, test } from "nsh/test";
import { open } from "./open";
import { answeredIds, type HubEvent } from "../src/state/hub";

const URL = "http://hub.test:8787", CODE = "Zk3vTq8mWb1xYd6n#p4Rs9LhG2c";
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const said = (text: string, ref?: string) => ({ id: text, ts: at(-5), from: "owner", kind: "owner", text, ...(ref ? { ref } : {}) }) as HubEvent;

test("only the code, done or cancel settle a sign-in, whatever the hub's list of open cards says", () => {
  for (const list of [[], [{ id: "D-0007" }], undefined]) {
    const ids = (e: HubEvent) => [...answeredIds([e], list)];
    for (const question of ["Which account is this?", "L-0007: which account is this?", "L-0007 I am done with work for today"]) expect([question, ids(said(question, "L-0007"))]).toEqual([question, []]);
    for (const reply of [`L-0007 ${CODE}`, "L-0007 done", "L-0007: cancel", "L-0007 好了"]) expect([reply, ids(said(reply))]).toEqual([reply, ["L-0007"]]);
    expect(ids(said(CODE, "L-0007"))).toEqual(["L-0007"]);
    const byItself: HubEvent = { id: "h1", ts: "2027-01-01T10:00:00Z", from: "hub", kind: "notice", text: "L-0007 finishes by itself once the device code is entered on the page." };
    expect([...answeredIds([said("done", "L-0007"), byItself], list)]).toEqual(["L-0007"]);
    expect(ids({ ...said("done", "L-0007"), attachments: ["/media/page.png"] })).toEqual(["L-0007"]); // a picture next to it changes nothing
  }
});

const STILL = "L-0007 still waits for the code from the sign-in page: reply with the code alone (`L-0007 <code>`), or `L-0007 cancel`";
const hub = (text: string) => ({ id: text, ts: at(-4), from: "hub@pc", kind: "notice", text }) as HubEvent;

test("the hub says that it still waits: the sign-in is open again until another reply", () => {
  const ids = (...events: HubEvent[]) => [...answeredIds(events, [])], done = said("L-0007 done"), still = hub(STILL);
  expect(ids(done, still)).toEqual([]);
  expect(ids(done, hub("L-0007 还在等登录页给出的授权码：请只回复授权码"))).toEqual([]);
  expect(ids(done, still, said("done", "L-0007"))).toEqual([]); // the hub does not look at the same words again
  expect(ids(done, still, said(`L-0007 ${CODE}`))).toEqual(["L-0007"]);
  expect(ids(done, still, said("L-0007 cancel"))).toEqual(["L-0007"]);
  expect(ids(done, { ...still, from: "owner", kind: "owner" }, hub("L-0008 still waits for the code from the sign-in page"))).toEqual(["L-0007"]);
  expect(ids(done, still, { ...hub("L-0007 was withdrawn"), ref: "L-0007", withdrawn: "signed in" })).toEqual(["L-0007"]);
});

/** The app with a sign-in waiting. */
async function start() {
  const posts: { text: string; reply_to?: string }[] = [];
  const events: any[] = [{ id: "l1", ts: at(-20), from: "hub", kind: "login", ref: "L-0007", text: "🔑 *L-0007*: an account needs to log in again\n1. Open: https://login.example.com\n2. Put the code here, or reply `L-0007 <code>`" }];
  const feed = (r: { url: string }) => { const since = decodeURIComponent(r.url.match(/since=([^&]*)/)?.[1] ?? ""); return { body: { events: events.filter((e) => e.ts > since) } }; };
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, width: 1200, height: 900, platform: "macos", network: {
    [`GET ${URL}/api/feed`]: feed, [`GET ${URL}/api/feed?*`]: feed,
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], recent: [], decisions: [], hosts: [{ host: "pc", caps: [], primary: true, clis: ["claude"], accounts: [{ cli: "claude", name: "work", state: "ok" }] }] } },
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => {
      const m = JSON.parse(r.body!), mine = { id: `o${events.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, client_id: m.client_id };
      posts.push(m); events.push(mine);
      return { body: mine };
    },
  } });
  await app.waitFor("id:other-L-0007");
  return { app, posts, events };
}

test("a question about a sign-in leaves its card open, and the code after it goes through and closes it", async () => {
  const { app, posts } = await start();
  await app.press("id:other-L-0007"); // "I have another idea"
  await app.type("id:composer", "Which account is this?"); await app.submit("id:composer");
  await app.waitUntil(() => posts.length === 1, { timeout: 15_000 });
  await app.wait(300);
  expect(app.count("id:login-code-L-0007")).toBeGreaterThan(0);
  await app.type("id:login-code-L-0007 >> nth=0", CODE);
  await app.press("id:login-send-L-0007 >> nth=0");
  await app.waitUntil(() => !app.count("id:login-code-L-0007"));
  await app.waitUntil(() => posts.length === 2, { timeout: 15_000 });
  expect(posts.map((p) => [p.text, p.reply_to])).toEqual([["Which account is this?", "L-0007"], [`L-0007 ${CODE}`, undefined]]);
});

test("\"done\" closes it", async () => {
  const { app, posts } = await start();
  await app.type("id:composer", "L-0007 done"); await app.submit("id:composer");
  await app.waitUntil(() => !app.count("id:login-code-L-0007"));
  await app.waitUntil(() => posts.length === 1, { timeout: 15_000 });
  expect(app.count("id:login-code-L-0007")).toBe(0);
});

test("\"done\" too early: the card comes back with the hub's answer, and takes the code", async () => {
  const { app, posts, events } = await start();
  await app.type("id:composer", "L-0007 done"); await app.submit("id:composer");
  await app.waitUntil(() => posts.length === 1 && !app.count("id:login-code-L-0007"), { timeout: 15_000 });
  events.push({ ...hub(STILL), ts: new Date(Date.now() + 1000).toISOString() });
  await app.waitFor("id:login-code-L-0007 >> nth=0", { timeout: 15_000 });
  await app.type("id:login-code-L-0007 >> nth=0", CODE);
  await app.press("id:login-send-L-0007 >> nth=0");
  await app.waitUntil(() => posts.length === 2, { timeout: 15_000 });
  await app.waitUntil(() => !app.count("id:login-code-L-0007"));
  expect(posts[1]!.text).toBe(`L-0007 ${CODE}`);
});
