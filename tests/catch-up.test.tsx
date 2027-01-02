// The app catches up with what reached the server since its last look, also when it carries an earlier time: the clock of the
// computer that wrote it was slow, or the message was held up on its way.
import { expect, test } from "nsh/test";
import { openChat } from "./open-chat";

const URL = "http://hub.test:8787";
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

test("an answer stamped before the question shows without starting the app again", async () => {
  const events = [{ id: "e1", ts: at(-600_000), from: "lead@pc", kind: "notice", text: "Earlier message" }];
  const feed = (r: { url: string }) => { // as the Worker answers it
    const q = new URLSearchParams(r.url.split("?")[1] ?? ""), after = q.get("after"), since = q.get("since") ?? "";
    return { body: { events: after ? events.slice(Number(after)) : events.filter((e) => e.ts > since), seq: events.length } };
  };
  const network = {
    [`GET ${URL}/api/feed`]: feed, [`GET ${URL}/api/feed?*`]: feed,
    [`GET ${URL}/api/status`]: { body: { tasks: { proposed: 0, inbox: 0, active: 0, blocked: 0, failed: 0, done: 0 }, active: [], decisions: [], recent: [], hosts: [{ host: "pc", caps: ["cli:claude"], clis: ["claude"], accounts: [{ cli: "claude", name: "default", state: "ok" }] }] } },
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => {
      const m = JSON.parse(r.body!), mine = { id: "q1", ts: at(0), from: "owner", kind: "owner", text: m.text, client_id: m.client_id };
      events.push(mine);
      events.push({ id: "a1", ts: at(-60_000), from: "hub", kind: "notice", text: "All tests are green" }); // by a clock a minute behind
      return { body: mine };
    },
  };
  const app = await openChat("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok" }, network, width: 1200, height: 800, platform: "macos" });
  await app.waitFor("text:Earlier message");
  await app.type("id:composer", "Are the tests green?");
  await app.submit("id:composer");
  // no socket opens in a test, so the app catches up every 3 s
  await app.waitFor("text:All tests are green", { timeout: 15_000 });
  expect(app.count("text:Are the tests green?")).toBe(1);
});
