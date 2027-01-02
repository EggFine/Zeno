/** What is picked looks one way: a thumb among a few, a wash in a list; and picking moves nothing. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const WIDE = { width: 1280, height: 820, platform: "macos" } as const, NARROW = { width: 640, height: 820, platform: "macos" } as const;
const tasks = [{ id: "T-0008", title: "Fix the login page", agent: "lead", state: "inbox", updated: at(8) }];
const link = (id: string, state: string) => ({ id, title: id, state, agent: "lead" });
const pr = (n: number) => ({
  id: `acme/web#${n}`, repo: "acme/web", number: n, title: `Change ${n}`, author: "ada", url: `https://github.com/acme/web/pull/${n}`, headSha: `c${n}`, createdAt: at(99), updatedAt: at(n), commentsCount: 0,
  baseRef: "main", headRef: `fix-${n}`, body: "What it does", additions: 1, deletions: 1, changedFiles: 1, allowedMethods: ["merge"],
  ci: { passing: 3, failing: 0, pending: 0, total: 3 }, mergeable: "MERGEABLE", reviewStatus: "changes_requested", risks: {}, linkedTasks: [link("T-0008", "active"), link("T-0009", "done")],
});
const start = (size: object = WIDE) => open("../App.tsx", {
  storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": "en" }, ...size,
  network: {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
    [`GET ${URL}/api/settings`]: { body: { current: {}, effective: { agents: [], routines: [] }, options: { clis: [["claude"]], autonomy: [], models: { claude: ["opus"], efforts: { claude: ["low"] } } } } },
    [`GET ${URL}/api/prs`]: { body: { items: [pr(1), pr(2)], repos: ["acme/web"], updatedAt: at(1), ops: [] } },
    [`GET ${URL}/api/tasks?*`]: { body: { tasks, total: 1 } },
    [`GET ${URL}/api/tasks/get?*`]: { body: { ...tasks[0], request: "Please", runs: [], decisions: [], events: [] } },
  },
} as any);
type App = Awaited<ReturnType<typeof start>>;
const FILTERS = ["all", "active", "blocked", "waiting", "done", "failed"];
const places = (app: App, ids: string[]) => ids.map((id) => { const b = app.layout(`id:${id}`)!; return [id, Math.round(b.x * 10) / 10, Math.round(b.width * 10) / 10]; });
const picked = (app: App, ids: string[]) => ids.filter((id) => app.accessibility(`id:${id}`)?.selected);

test("picking a task filter moves none of them, and one is picked at a time", async () => {
  const app = await start(), ids = FILTERS.map((f) => `task-filter-${f}`);
  await app.waitFor("id:page-tasks-open"); await app.press("id:page-tasks-open"); await app.waitFor("id:task-row >> nth=0");
  const before = places(app, ids);
  expect(picked(app, ids)).toEqual(["task-filter-all"]);
  expect(app.accessibility("id:task-filter-all")?.label).toBe("All"); // once, though its width is held by a second, unseen one
  for (const id of ids) { await app.press(`id:${id}`); await app.wait(400); expect([id, picked(app, ids), places(app, ids)]).toEqual([id, [id], before]); }
  app.dispose();
});

test("in a narrow window the filters stay on one line, and the one picked comes into sight", async () => {
  const app = await start({ ...NARROW, width: 420 });
  await app.waitFor("id:page-tasks-open"); await app.press("id:page-tasks-open"); await app.waitFor("id:task-row >> nth=0"); await app.wait(300);
  const box = (f: string) => app.layout(`id:task-filter-${f}`)!;
  expect(new Set(FILTERS.map((f) => box(f).y)).size).toBe(1);
  expect(box("failed").x).toBeGreaterThan(420);
  await app.press("id:task-filter-waiting"); await app.waitUntil(() => box("done").x + box("done").width <= 420);
  app.dispose();
});

test("the picked pull request keeps its size and its title's weight", async () => {
  const app = await start(), ids = ["pr-row-acme-web-1", "pr-row-acme-web-2"];
  await app.waitFor("id:page-prs-open"); await app.press("id:page-prs-open");
  if (!app.shows("id:pr-row-acme-web-1")) await app.press("id:prs-filter-changes");
  for (const id of ids) await app.waitFor(`id:${id}`);
  const before = places(app, ids), was = picked(app, ids)[0]!, other = ids.find((id) => id !== was)!;
  await app.press(`id:${other}`); await app.wait(300);
  expect([picked(app, ids), places(app, ids)]).toEqual([[other], before]);
  app.dispose();
});

test("the tasks of a pull request are picked from like any few", async () => {
  const app = await start(), ids = ["pr-chat-task-T-0008", "pr-chat-task-T-0009"];
  await app.waitFor("id:page-prs-open"); await app.press("id:page-prs-open");
  if (!app.shows("id:pr-row-acme-web-1")) await app.press("id:prs-filter-changes");
  if (app.count("id:pr-tab-chat")) await app.press("id:pr-tab-chat");
  await app.waitFor(`id:${ids[1]}`);
  const before = places(app, ids);
  expect(before.every(([, , width]) => (width as number) > 30)).toBe(true);
  await app.press(`id:${ids[1]}`); await app.wait(300);
  expect([picked(app, ids), places(app, ids)]).toEqual([[ids[1]], before]);
  expect(app.shows("id:pr-chat-open-task")).toBe(true);
  app.dispose();
});

test("a count stays clear of its label where there is little room", async () => {
  const app = await open("./fixtures/segments.tsx", { width: 320, height: 500, platform: "android" });
  await app.waitFor("id:count-ready");
  for (const id of ["ready", "conflicts"]) {
    const label = app.layout(`id:count-${id} >> text:${id === "ready" ? "Approved" : "Conflicts"} >> nth=1`)!, count = app.layout(`id:count-${id} >> text:12`)!;
    expect([id, count.x - (label.x + label.width) >= 4]).toEqual([id, true]);
    expect(app.accessibility(`id:count-${id}`)?.label).toContain(", 12");
  }
  app.dispose();
});

test("a row the owner scrolled stays there while its labels change, and comes back for what is picked", async () => {
  const app = await open("./fixtures/segments.tsx", { width: 320, height: 500, platform: "android" });
  await app.waitFor("id:T-0001"); await app.wait(600);
  const x = () => app.layout("id:T-0001")!.x, start = x();
  await app.drag("id:tasks", { x: -200, y: 0 }); await app.wait(800);
  const scrolled = x();
  expect(scrolled).toBeLessThan(start - 100);
  await app.press("id:busy"); await app.wait(800); // its spinner goes: every tab after it moves
  expect(x()).toBe(scrolled);
  await app.press("id:T-0006"); await app.wait(800);
  const picked = app.layout("id:T-0006")!;
  expect(Math.abs(picked.x + picked.width / 2 - 160)).toBeLessThan(40);
  await app.press("id:chinese"); await app.wait(800); // every label is longer now: the picked one is still in sight
  const longer = app.layout("id:T-0006")!;
  expect(longer.width).toBeGreaterThan(picked.width + 20);
  expect(Math.abs(longer.x + longer.width / 2 - 160)).toBeLessThan(40);
  app.dispose();
});
