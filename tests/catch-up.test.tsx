// The app catches up with what reached the server since its last look, also when it carries an earlier time: the clock of the
// computer that wrote it was slow, or the message was held up on its way.
import { expect, test } from "nsh/test";
import { openChat } from "./open-chat";

const URL = "http://hub.test:8787";
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

/** A server with one earlier message. What the owner says is kept there, and then `said` runs. */
function server(said: (events: { id: string; ts: string; from: string; kind: string; text: string }[]) => void, up = () => true) {
  const events = [{ id: "e1", ts: at(-600_000), from: "lead@pc", kind: "notice", text: "Earlier message" }];
  const feed = (r: { url: string }) => { // as the Worker answers it
    if (!up()) return { status: 503, body: {} };
    const q = new URLSearchParams(r.url.split("?")[1] ?? ""), after = q.get("after"), since = q.get("since") ?? "";
    return { body: { events: after ? events.slice(Number(after)) : events.filter((e) => e.ts > since), seq: events.length } };
  };
  return {
    [`GET ${URL}/api/feed`]: feed, [`GET ${URL}/api/feed?*`]: feed,
    [`GET ${URL}/api/status`]: { body: { tasks: { proposed: 0, inbox: 0, active: 0, blocked: 0, failed: 0, done: 0 }, active: [], decisions: [], recent: [], hosts: [{ host: "pc", caps: ["cli:claude"], clis: ["claude"], accounts: [{ cli: "claude", name: "default", state: "ok" }] }] } },
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => {
      const m = JSON.parse(r.body!), mine = { id: "q1", ts: at(0), from: "owner", kind: "owner", text: m.text, client_id: m.client_id };
      events.push(mine);
      said(events);
      return { body: mine };
    },
  };
}
const start = (network: ReturnType<typeof server>) =>
  openChat("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok" }, network, width: 1200, height: 800, platform: "macos" });

// no socket opens in a test, so the app catches up every 3 s
test("an answer stamped before the question shows without starting the app again", async () => {
  const app = await start(server((events) => events.push({ id: "a1", ts: at(-60_000), from: "hub", kind: "notice", text: "All tests are green" }))); // by a clock a minute behind
  await app.waitFor("text:Earlier message");
  await app.waitFor("id:composer");
  await app.type("id:composer", "Are the tests green?");
  await app.submit("id:composer");
  await app.waitFor("text:All tests are green", { timeout: 15_000 });
  await app.waitUntil(() => JSON.parse(app.storage()[`hub.read:${URL}`] ?? "{}").ids?.includes("a1") === true); // on screen, so read, though above the question
  expect(app.count("text:Are the tests green?")).toBe(1);
});

test("the history shows once the server answers, also when something was said before it did", async () => {
  let up = false;
  const app = await start(server(() => { up = true; }, () => up));
  await app.waitFor("id:composer");
  await app.type("id:composer", "Are the tests green?");
  await app.submit("id:composer");
  await app.waitFor("text:Earlier message", { timeout: 15_000 });
  expect(app.count("text:Are the tests green?")).toBe(1);
});
