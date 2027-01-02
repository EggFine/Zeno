// A proposals card takes item numbers, all or none. Words go to the assistant, and the card stays until the team's list has it no more.
import { expect, open as openApp, test } from "nsh/test";
import { answeredIds, type HubEvent } from "../src/state/hub";

const open = async (...args: Parameters<typeof openApp>) => { const app = await openApp(...args); await app.waitUntil(() => app.texts().length > 0); return app; }; // the first paint can come after open returns

const said = (text: string, ref?: string) => ({ id: text, ts: "2027-01-01T10:00:00Z", from: "owner", kind: "owner", text, ...(ref ? { ref } : {}) }) as HubEvent;

test("words settle a proposals card only once the hub has it no more; a pick does at once", () => {
  const open = [{ id: "P-0002" }, { id: "D-0007" }], ids = (e: HubEvent, list = open) => [...answeredIds([e], list)];
  expect(ids(said("What is number 2 about?", "P-0002"))).toEqual([]);
  expect(ids(said("P-0002: just the docs one"))).toEqual([]);
  expect(ids(said("P-0002: just the docs one"), [])).toEqual(["P-0002"]);
  expect([...answeredIds([said("What is number 2 about?", "P-0002")], undefined)]).toEqual(["P-0002"]); // the hub's list is not here yet
  for (const pick of ["P-0002 1,2", "P-0002: all", "P-0002 none"]) expect(ids(said(pick))).toEqual(["P-0002"]);
  for (const words of ["All right, but what does 2 remove?", "None of these are clear, what is 2 about?", "all but 2", ",1"]) expect([words, ids(said(words, "P-0002"))]).toEqual([words, []]);
  const card = { id: "c", ts: "2027-01-01T09:00:00Z", from: "hub", kind: "proposals", ref: "P-0002", text: "To approve", options: ["all", "none", "1", "2"] } as HubEvent;
  expect(["7", "2,7", "2"].map((n) => [...answeredIds([card, said(n, "P-0002")], open)])).toEqual([[], ["P-0002"], ["P-0002"]]); // a number that is not on the card
  expect(ids({ ...said("all", "P-0002"), attachments: ["/media/plan.pdf"] })).toEqual([]); // read together with the file
  expect(ids(said("Keep the old name", "D-0007"))).toEqual(["D-0007"]); // a decision takes words
});

test("a question about a proposals card leaves it to be answered", async () => {
  const URL = "http://hub.test:8787", at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  const card = { id: "P-0002", kind: "proposals", question: "What to do next?", held: false }, decisions = [card];
  const events: any[] = [{ id: "p1", ts: at(-20), from: "hub", kind: "proposals", ref: "P-0002", text: "To approve:\n1. Write the tests (lead)\n2. Tidy the thresholds (lead)", options: ["1 Write the tests", "2 Tidy the thresholds", "all", "none"] }];
  const feed = (r: { url: string }) => { const since = decodeURIComponent(r.url.match(/since=([^&]*)/)?.[1] ?? ""); return { body: { events: events.filter((e) => e.ts > since) } }; };
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok" }, width: 1200, height: 800, platform: "macos", network: {
    [`GET ${URL}/api/feed`]: feed, [`GET ${URL}/api/feed?*`]: feed,
    [`GET ${URL}/api/status`]: () => ({ body: { tasks: { proposed: 2, inbox: 0, active: 0, blocked: 0, failed: 0, done: 3 }, active: [], recent: [], decisions, hosts: [{ host: "pc", caps: ["cli:claude"], clis: ["claude"], accounts: [{ cli: "claude", name: "default", state: "ok" }] }] } }),
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => {
      const m = JSON.parse(r.body!), mine = { id: `o${events.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, client_id: m.client_id };
      events.push(mine, { id: "a1", ts: at(0.01), from: "hub", kind: "notice", text: "It removes three numbers nobody reads." });
      return { body: mine };
    },
  } });
  await app.waitFor("id:other-P-0002");
  await app.press("id:other-P-0002"); // "I have another idea"
  await app.waitFor("id:reply-chip");
  await app.type("id:composer", "What is number 2 about?");
  await app.submit("id:composer");
  await app.waitFor("text:It removes three numbers nobody reads.", { timeout: 15_000 });
  expect(app.shows("id:ask-card-P-0002")).toBe(true);
});
