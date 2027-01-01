// A phone's tabs stand side by side: a swipe turns to the next one, one picked in the bar comes from its own side.
import { expect, open, test } from "nsh/test";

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

test("the tasks are read each time their tab comes up, not before", async () => {
  const at: string[] = [];
  const json = (body: unknown) => ({ body }) as any;
  const URL = "https://hub.test";
  const app = await open("../App.tsx", { ...PHONE, platform: "android", storage: { "hub.lang": "en", "hub.url": URL, "hub.token": "t" }, network: {
    [`GET ${URL}/api/tasks?*`]: (r: { url: string }) => { at.push(r.url); return json({ tasks: [{ id: "T-0001", title: "Fix it", state: "done", updated: "2026-12-01T10:00:00Z" }], total: 1 }); },
    [`GET ${URL}/api/feed`]: json({ events: [] }), [`GET ${URL}/api/feed?*`]: json({ events: [] }),
    [`GET ${URL}/api/status`]: json({ hosts: [], active: [], recent: [], decisions: [] }),
    [`GET ${URL}/api/settings`]: json({ current: {}, effective: { agents: [], routines: [] }, options: {} }),
  } } as any);
  await app.waitFor("id:phone-settings");
  expect(at.length).toBe(0);
  await app.press("id:page-tasks-open"); await app.waitFor("text:Fix it");
  expect(at.length).toBe(1);
  await app.press("id:page-today-open"); await app.wait(600);
  await app.press("id:page-tasks-open"); await app.wait(600);
  expect([at.length, app.count("text:Fix it")]).toEqual([2, 1]);
  app.dispose();
});

test("a phone turned or a window widened keeps the tab", async () => {
  const { app, places, pick } = await start({ platform: "android" });
  await pick("tasks");
  await app.setViewport(600, 380); await app.wait(600);
  expect([places(), app.shows("id:page-tasks")]).toEqual([[-2, -1, 0, 1], true]);
  await app.setViewport(1200, 800); await app.wait(600);
  expect([app.count("id:tab-pager"), app.count("id:tabs"), app.shows("id:page-tasks")]).toEqual([0, 0, true]);
  await app.setViewport(PHONE.width, PHONE.height); await app.wait(600);
  expect(app.shows("id:page-tasks")).toBe(true);
  app.dispose();
});

test("a narrow desktop window picks its tabs at once and has no swipe", async () => {
  const app = await open("../App.tsx", { network: {}, storage: STORAGE, ...PHONE, platform: "macos" });
  await app.waitFor("id:tabs");
  await app.press("id:page-chat-open");
  await app.waitFor("id:page-channel");
  expect(app.layout("id:tab-page-1")!.x).toBe(0);
  await app.drag("id:timeline", { x: -250, y: 0 }); await app.wait(600);
  expect([app.layout("id:tab-page-1")!.x, app.shows("id:page-channel")]).toEqual([0, true]);
  app.dispose();
});
