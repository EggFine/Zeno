/** What moves: only what changes while it is looked at, nothing with reduced motion, and never in the way of the next press. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";
const ts = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const card = (ref: string, min: number, text: string, options: string[]) => ({ id: ref, ts: ts(min), from: "hub", kind: "decision", ref, text, options });
const cards = [card("D-0000", 40, "Move the server?\n\nRecommended: A", ["A: Move", "B: Stay"]), card("D-0001", 30, "Upgrade now?\n\nIt changes the lock file. Recommended: B", ["A: Later", "B: Upgrade"]), card("D-0002", 20, "Which name?\n\nBoth are free. Recommended: A", ["A: Zeno", "B: Zenon"])];
const active = (at: number) => [{ id: "T-0007", title: "Draft the post", agent: "dev", host: "studio", state: "active", started: ts(5), activity: { at: ts(0), step: "Write: post.md", steps: 3, plan: ["Outline", "Write", "Check"].map((text, i) => ({ text, state: i < at ? "done" : i === at ? "active" : "todo" })) } }];

async function start(reducedMotion = false, clock?: object) {
  const posts: any[] = [], now = { at: 0 };
  const status = () => ({ tasks: {}, active: active(now.at), decisions: cards.map((c) => ({ id: c.ref, kind: "decision", question: c.text, held: true })), recent: [], hosts: [] });
  const app = await open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, width: 390, height: 844, platform: "ios", reducedMotion, ...(clock ? { clock } : {}),
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: cards } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } }, [`GET ${URL}/api/status`]: () => ({ body: status() }),
      [`GET ${URL}/api/settings`]: { status: 500 }, [`GET ${URL}/api/tasks?*`]: { body: { tasks: [], total: 0 } },
      [`POST ${URL}/api/messages`]: (r: any) => { const m = JSON.parse(r.body); posts.push(m); return { body: { id: `o${m.client_id}`, ts: ts(0), from: "owner", kind: "owner", text: m.text, client_id: m.client_id } }; },
    },
  } as any);
  await app.waitFor("id:ask-card-D-0002");
  return { app, posts, /** The team got to a step; without a socket the app reads it at its next slow poll. */ reach: (at: number) => { now.at = at; app.clock!.pause(); return app.clock!.fastForward(121_000); } };
}

test("the bar of steps is there as it is, and fills only as a step is reached", async () => {
  const { app, reach } = await start(false, {});
  expect(app.count("id:step-fill")).toBe(0);
  await reach(1);
  await app.waitFor("text:/dev, Write/");
  await app.clock!.runFor(120); // half the way
  expect(app.count("id:step-fill")).toBe(1);
  await app.clock!.runFor(200);
  expect(app.count("id:step-fill")).toBe(0);
});

test("the card that comes takes its answer while it still fades in, and the one that goes takes none", async () => {
  const { app, posts } = await start();
  await app.wait(450);
  await app.press("id:opt-D-0002-A");
  await app.waitUntil(() => app.count("id:opt-D-0001-B") === 1);
  expect(app.count("id:opt-D-0002-A")).toBe(0);
  await app.press("id:focus-next"); // at once, and not lost
  await app.waitFor("id:ask-card-D-0000");
  await app.wait(450);
  await app.press("id:opt-D-0000-A");
  await app.waitUntil(() => posts.length === 2);
  expect(posts.map((p) => p.text)).toEqual(["D-0002 A", "D-0000 A"]);
});

test("with reduced motion all of it is simply there, and simply gone", async () => {
  const { app, reach } = await start(true, {});
  await reach(1);
  await app.waitFor("text:/dev, Write/");
  expect(app.count("id:step-fill")).toBe(0);
  app.clock!.resume();
  await app.press("id:focus-next");
  expect(app.texts("id:focus-title")).toEqual(["Upgrade now?"]);
  await app.wait(450);
  await app.press("id:opt-D-0001-B");
  await app.waitFor("id:today-undo");
  await app.press("id:today-undo-press");
  expect(app.count("id:today-undo")).toBe(0);
});
