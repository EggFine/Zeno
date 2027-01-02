// The bar at a phone's foot belongs to the first page: a page opened from a tab goes over both, and back shows both.
import { expect, test } from "nsh/test";
import { open } from "./open";

const STORAGE = { "hub.lang": "en", "hub.url": "http://demo", "hub.token": "demo" };
const PHONE = { width: 390, height: 844, safeArea: { top: 59, bottom: 34, left: 0, right: 0 } } as const;

type Node = { type: string; testID?: string | null; frame: { x: number; y: number; width: number; height: number }; children: Node[] };
/** The view `id`, also one that a page covers (a selector finds only what is on the page on top). */
function view(nodes: Node[], id: string): Node | undefined {
  for (const n of nodes) { const at = n.testID === id ? n : view(n.children, id); if (at) return at; }
}
/** The lowest edge of any text in `n`. */
const lowest = (n: Node): number => Math.max(n.type === "text" ? n.frame.y + n.frame.height : 0, ...n.children.map(lowest));

async function start(size: Record<string, unknown> = {}) {
  const app = await open("../App.tsx", { network: {}, storage: STORAGE, ...PHONE, ...size });
  await app.waitFor("id:tabs"); await app.wait(600);
  const box = (id: string) => { const f = view(app.layoutTree() as Node[], id)?.frame; return f ? [f.y, f.height] : null; };
  return { app, box };
}

for (const platform of ["android", "ios"]) {
  test(`${platform}: a page opened from a tab goes over the bar, and back uncovers it as it was`, async () => {
    const { app, box } = await start({ platform });
    const both = () => [box("tab-pager"), box("tabs")], before = both();
    expect(before[1]![0]! + before[1]![1]!).toBe(844);
    // in the page itself, so it moves with it: beside the stack it went at once, and the page grew as another came over it
    expect(app.count("id:pages >> id:page-today >> id:tabs")).toBe(1);
    for (const [link, sign] of [["machine-studio", "machine-page"], ["today-prs", "prs-page"], ["today-reports", "reports"]] as const) {
      await app.press(`id:${link}`); await app.waitFor(`id:${sign}`);
      expect([link, app.shows("id:tabs"), view(app.layoutTree() as Node[], "pages")!.frame.height]).toEqual([link, false, 844]);
      await app.back(); await app.waitFor(`id:${sign}`, { state: "gone" });
      expect([link, app.shows("id:tabs"), both()]).toEqual([link, true, before]);
    }
    app.dispose();
  });
}

test("the keyboard goes over the bar, and the page ends right above the keyboard", async () => {
  const { app, box } = await start({ platform: "android" });
  await app.press("id:page-chat-open"); await app.wait(600);
  const bar = box("tabs")!, foot = () => { const [y, h] = box("tab-pager")!; return y! + h!; };
  expect(foot()).toBe(bar[0]!);
  await app.type("id:composer", "a");
  await app.setKeyboardHeight(336); await app.wait(300);
  expect([foot(), box("tabs")]).toEqual([844 - 336, bar]);
  const read = () => JSON.stringify(app.accessibility()).includes('"Settings"');
  expect(read()).toBe(false);
  await app.setKeyboardHeight(0); await app.wait(300);
  expect([foot(), box("tabs"), read()]).toEqual([bar[0]!, bar, true]);
  app.dispose();
});

test("a narrow window on a desktop with a touch screen: the bar makes way for the keyboard, and the message box stands on it", async () => {
  const { app } = await start({ platform: "web", safeArea: undefined });
  await app.press("id:page-chat-open"); await app.waitFor("id:composer"); await app.wait(400);
  const foot = () => { const { y, height } = app.layout("id:composer")!; return y + height; };
  expect([app.count("id:page-channel >> id:tabs"), app.count("id:tabs")]).toEqual([0, 1]);
  await app.setKeyboardHeight(336); await app.wait(300);
  expect(app.count("id:tabs")).toBe(0);
  expect(foot()).toBeLessThanOrEqual(844 - 336);
  expect(foot()).toBeGreaterThan(844 - 336 - 40);
  app.dispose();
});

/** Each page a tab opens, by how it is opened, and the view that scrolls in it. */
const OPENED: [string, string[], string][] = [
  ["a machine", ["id:machine-studio"], "machine-page"],
  ["the search of the conversation", ["id:today-search"], "chat-search"],
  ["pull requests", ["id:today-prs"], "prs-list"],
  ["a section of the settings", ["id:page-team-open", "id:settings-section-parallel"], "phone-settings-parallel"],
  ["a member", ["id:page-team-open", "id:settings-section-members", "id:member-lead"], "phone-member"],
  ["notifications", ["id:page-team-open", "id:settings-notify"], "phone-notify"],
  ["the rules", ["id:page-team-open", "id:settings-rules"], "rules"],
];
/** Scrolled to the end, the last text of the page is in sight above the home indicator. */
async function endsClear(app: any, scroll: string, height: number) {
  await app.waitFor(`id:${scroll}`); await app.wait(600);
  await app.scroll(`id:${scroll}`, 20_000); await app.wait(400);
  const end = lowest(view(app.layoutTree() as Node[], scroll)!);
  expect(end).toBeGreaterThan(height / 3);
  expect(end).toBeLessThanOrEqual(height - 34);
}
for (const [name, path, scroll] of OPENED) {
  test(`${name}: the page scrolls to its end, clear of the home indicator`, async () => {
    // a short screen, so that there is something to scroll
    const height = scroll === "prs-list" ? 300 : 480, { app } = await start({ platform: "android", height });
    for (const step of path) { await app.waitFor(step); await app.press(step); await app.wait(400); }
    if (scroll === "chat-search") { await app.type("id:chat-search-field", "the"); await app.submit("id:chat-search-field"); await app.waitFor("id:chat-hit >> nth=0"); }
    await endsClear(app, scroll, height);
    app.dispose();
  });
}

test("reports: the page scrolls to its end, clear of the home indicator", async () => {
  const url = "https://hub.test", events = Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, ts: new Date(Date.now() - (i + 1) * 60_000).toISOString(), from: "lead@studio", kind: "notice", text: "Done", attachments: [`/media/report-${i}.md`] }));
  const app = await open("../App.tsx", { ...PHONE, height: 480, platform: "android", storage: { "hub.lang": "en", "hub.url": url, "hub.token": "t" }, network: {
    [`GET ${url}/api/feed`]: { body: { events } }, [`GET ${url}/api/feed?*`]: { body: { events } },
    [`GET ${url}/api/status`]: { body: { hosts: [], active: [], recent: [], decisions: [] } },
    [`GET ${url}/api/settings`]: { body: { current: {}, effective: { agents: [], routines: [] }, options: {} } },
    [`GET ${url}/media/*`]: { body: "# A report" },
  } } as any);
  await app.waitFor("id:today-reports"); await app.press("id:today-reports");
  await endsClear(app, "reports-list", 480);
  app.dispose();
});

test("a task: the message box stands clear of the home indicator, and right above the keyboard", async () => {
  const { app } = await start({ platform: "android" });
  await app.press("id:page-tasks-open"); await app.waitFor("text:Fix the flaky login test >> nth=0"); await app.press("text:Fix the flaky login test >> nth=0");
  await app.waitFor("id:task-composer"); await app.wait(600);
  const foot = () => { const { y, height } = app.layout("id:task-composer")!; return y + height; };
  expect(foot()).toBeLessThanOrEqual(844 - 34);
  await app.setKeyboardHeight(336); await app.wait(300);
  expect(foot()).toBeLessThanOrEqual(844 - 336);
  expect(foot()).toBeGreaterThan(844 - 336 - 40);
  app.dispose();
});
