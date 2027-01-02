// A phone's tabs stand side by side: a swipe turns to the next one, one picked in the bar comes from its own side.
import { expect, test } from "nsh/test";
import { open } from "./open";

const STORAGE = { "hub.lang": "en", "hub.url": "http://demo", "hub.token": "demo" };
const PHONE = { width: 390, height: 844 } as const;

async function start(size: Record<string, unknown>) {
  const app = await open("../App.tsx", { network: {}, storage: STORAGE, ...PHONE, ...size });
  await app.waitFor("id:tabs");
  // the tabs beside the first are made once it is there
  await app.waitFor("id:settings-section-account");
  /** Where the four tabs are, in screens from the one in view: [0, 1, 2, 3] shows the first. */
  const places = () => [0, 1, 2, 3].map((i) => Math.round((app.layout(`id:tab-page-${i}`)!.x / app.layout("id:tab-pager")!.width) * 100) / 100);
  const swipe = async (x: number, y = 0, on = "id:tab-pager") => { await app.drag(on, { x, y }); await app.wait(600); };
  const pick = async (tab: string) => { await app.press(`id:page-${tab}-open`); await app.wait(600); };
  return { app, places, swipe, pick };
}

for (const platform of ["android", "ios"]) {
  test(`${platform}: a swipe turns to the tab beside, and stops at the first and the last`, async () => {
    const { app, places, swipe } = await start({ platform });
    expect(places()).toEqual([0, 1, 2, 3]);
    await swipe(250);
    expect([places(), app.shows("id:page-today")]).toEqual([[0, 1, 2, 3], true]);
    for (const [i, name] of [[1, "channel"], [2, "tasks"], [3, "team"]] as const) {
      await swipe(-250);
      expect([places(), app.shows(`id:page-${name}`), app.count("id:tabs")]).toEqual([[0, 1, 2, 3].map((n) => n - i), true, 1]);
    }
    await swipe(-250);
    expect(places()).toEqual([-3, -2, -1, 0]);
    // the row under the finger is not pressed by a swipe that goes nowhere
    await swipe(-120, 0, "id:settings-section-routines");
    expect([places(), app.count("id:page-settings"), app.count("id:tabs")]).toEqual([[-3, -2, -1, 0], 0, 1]);
    await swipe(250);
    expect([places(), app.shows("id:page-tasks")]).toEqual([[-2, -1, 0, 1], true]);
    app.dispose();
  });

  test(`${platform}: a tab picked in the bar is on its own side, and keeps what it held`, async () => {
    const { app, places, pick } = await start({ platform });
    await pick("tasks");
    expect([places(), app.shows("id:page-tasks")]).toEqual([[-2, -1, 0, 1], true]);
    await app.type("id:task-search", "login");
    await pick("today");
    expect([places(), app.shows("id:page-today")]).toEqual([[0, 1, 2, 3], true]);
    await pick("tasks");
    expect([places(), app.value("id:task-search")]).toEqual([[-2, -1, 0, 1], "login"]);
    app.dispose();
  });

  test(`${platform}: up and down scrolls the page, and a short drag comes back`, async () => {
    const { app, places, swipe, pick } = await start({ platform });
    await pick("team");
    await swipe(20, -300);
    expect([places(), app.shows("id:page-team")]).toEqual([[-3, -2, -1, 0], true]);
    await swipe(40);
    expect([places(), app.shows("id:page-team")]).toEqual([[-3, -2, -1, 0], true]);
    app.dispose();
  });

  test(`${platform}: a page opened from a tab lies over the tabs, and back shows the same one`, async () => {
    const { app, places, pick } = await start({ platform });
    await pick("team");
    await app.press("id:settings-section-members");
    await app.waitFor("id:page-settings");
    expect(app.count("id:tabs")).toBe(0);
    await app.back();
    await app.waitFor("id:page-settings", { state: "gone" });
    expect([app.count("id:tabs"), places(), app.shows("id:page-team")]).toEqual([1, [-3, -2, -1, 0], true]);
    app.dispose();
  });
}

test("only the tab in view is there for a screen reader", async () => {
  const { app, pick } = await start({ platform: "android" });
  const pages = () => JSON.stringify(app.accessibility()).includes("In progress") && JSON.stringify(app.accessibility()).includes("Queued or waiting");
  expect(pages()).toBe(false);
  await pick("tasks");
  expect(pages()).toBe(true);
  app.dispose();
});

const URL = "https://hub.test";
/** A server with one task, counting how often the tasks are asked for. */
function server(asked: string[], events: unknown[] = []) {
  return {
    [`GET ${URL}/api/tasks?*`]: (r: { url: string }) => { asked.push(r.url); return { body: { tasks: [{ id: "T-0001", title: "Fix it", state: "done", updated: "2026-12-01T10:00:00Z" }], total: 1 } }; },
    [`GET ${URL}/api/feed`]: { body: { events } }, [`GET ${URL}/api/feed?*`]: { body: { events } },
    [`GET ${URL}/api/status`]: { body: { hosts: [], active: [], recent: [], decisions: [] } },
    [`GET ${URL}/api/settings`]: { body: { current: {}, effective: { agents: [], routines: [] }, options: {} } },
  } as any;
}
const SIGNED_IN = { "hub.lang": "en", "hub.url": URL, "hub.token": "t" };

test("the tasks are read each time their tab comes up, not before", async () => {
  const asked: string[] = [];
  const app = await open("../App.tsx", { ...PHONE, platform: "android", storage: SIGNED_IN, network: server(asked) });
  await app.waitFor("id:settings-section-account");
  expect(asked.length).toBe(0);
  await app.press("id:page-tasks-open"); await app.waitFor("text:Fix it");
  expect(asked.length).toBe(1);
  await app.press("id:page-team-open"); await app.wait(600);
  await app.press("id:page-tasks-open"); await app.wait(600);
  expect([asked.length, app.count("text:Fix it")]).toEqual([2, 1]);
  app.dispose();
});

test("a phone turned keeps the tab and the search in it, also where it is wide enough for the column of pages", async () => {
  const asked: string[] = [];
  const app = await open("../App.tsx", { ...PHONE, platform: "android", storage: SIGNED_IN, network: server(asked) });
  await app.waitFor("id:settings-section-account");
  await app.press("id:page-tasks-open"); await app.waitFor("text:Fix it");
  await app.type("id:task-search", "login");
  await app.setViewport(700, 390); await app.wait(600);
  expect([Math.round(app.layout("id:tab-page-2")!.x), app.shows("id:page-tasks"), app.value("id:task-search")]).toEqual([0, true, "login"]);
  await app.setViewport(915, 412); await app.wait(600);
  expect([app.count("id:tab-pager"), app.count("id:tabs"), app.shows("id:page-tasks"), app.value("id:task-search")]).toEqual([0, 0, true, "login"]);
  await app.setViewport(412, 915); await app.wait(600);
  expect([app.count("id:tabs"), app.shows("id:page-tasks"), app.value("id:task-search")]).toEqual([1, true, "login"]);
  expect(Math.round(app.layout("id:tab-page-2")!.x)).toBe(0);
  // the tasks just shown are not read again
  expect(asked.length).toBe(1);
  // turned on another tab, the one with the search is made anew later: a search nobody sees does not come back
  await app.press("id:page-today-open"); await app.wait(600);
  await app.setViewport(915, 412); await app.wait(600);
  await app.setViewport(412, 915); await app.wait(600);
  await app.press("id:page-tasks-open"); await app.wait(600);
  expect([asked.length, app.value("id:task-search")]).toEqual([2, ""]);
  app.dispose();
});

test("a phone turned keeps the reader's place in the conversation, and the message being written", async () => {
  const events = Array.from({ length: 60 }, (_, i) => ({ id: `e${i}`, ts: new Date(Date.now() - (60 - i) * 60_000).toISOString(), from: "lead@studio", kind: "notice", text: `Message ${i}\n\nwith a second line` }));
  const app = await open("../App.tsx", { ...PHONE, platform: "android", storage: SIGNED_IN, network: server([], events) });
  // the list keeps some rows it has scrolled away: only those on screen count
  const seen = () => {
    const list = app.layout("id:timeline")!;
    return events.map((_, i) => i).filter((i) => {
      const row = i > 9 ? app.layout(`text:Message ${i}`) : null;
      return !!row && row.y + row.height > list.y && row.y < list.y + list.height;
    });
  };
  await app.waitFor("id:page-chat-open");
  await app.press("id:page-chat-open"); await app.wait(900);
  await app.waitUntil(() => seen().includes(59));
  await app.type("id:composer", "half a");
  await app.scroll("id:timeline", -3000); await app.wait(600);
  await app.waitUntil(() => seen().length > 0 && !seen().includes(59));
  const before = seen();
  await app.setViewport(915, 412); await app.wait(900);
  await app.waitUntil(() => seen().length > 0 && !seen().includes(59));
  expect([app.count("id:tabs"), app.value("id:composer"), seen().some((n) => before.includes(n))]).toEqual([0, "half a", true]);
  app.dispose();
});

test("with the keyboard up the conversation ends above it", async () => {
  const { app, pick } = await start({ platform: "android" });
  await pick("chat");
  await app.type("id:composer", "a");
  await app.setKeyboardHeight(336);
  const bottom = () => { const b = app.layout("id:composer")!; return b.y + b.height; };
  await app.waitUntil(() => bottom() <= 844 - 336);
  expect(bottom()).toBeGreaterThan(844 - 336 - 120);
  await app.setKeyboardHeight(0);
  await app.waitUntil(() => app.count("id:tabs") === 1);
  app.dispose();
});

test("a narrow desktop window has a page for each tab, as before: no pager, and nothing of the others to reach", async () => {
  const app = await open("../App.tsx", { network: {}, storage: STORAGE, ...PHONE, platform: "macos" });
  await app.waitFor("id:tabs"); await app.wait(2000);
  await app.press("id:page-chat-open"); await app.waitFor("id:timeline");
  expect([app.count("id:tab-pager"), app.count("id:today"), app.shows("id:page-channel")]).toEqual([0, 0, true]);
  app.dispose();
});
