/** What a page shows when a read failed: one sentence and Retry, and one try by itself once the connection is back. */
import { expect, open, test } from "nsh/test";

const URL = "http://hub.test:8787";
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };
const settings = { current: { github: { repos: ["acme/one", "acme/two", "acme/three"] } }, effective: { agents: [], autonomy: "assisted", routines: [], max_parallel: 2 }, options: { clis: [], autonomy: [] } };
const server = (more: Record<string, unknown>) => ({
  [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
  [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
  [`GET ${URL}/api/settings`]: { body: settings }, ...more,
});
const WIDE = { width: 1200, height: 900, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;

test("it tries again on a press, and once each time the connection is back", async () => {
  const app = await open("./fixtures/load-error.tsx", { width: 700, height: 500, platform: "macos" });
  const reads = () => app.texts("id:reads")[0];
  await app.press("id:load-error-retry");
  expect(reads()).toBe("1");
  await app.press("id:up");
  await app.waitUntil(() => reads() === "2");
  await app.wait(300);
  expect(reads()).toBe("2");
  await app.press("id:down"); await app.press("id:up");
  await app.waitUntil(() => reads() === "3");
  // nothing failed: nothing is read again
  await app.press("id:clear"); await app.press("id:down"); await app.press("id:up");
  await app.wait(100);
  expect(reads()).toBe("3");
  expect([app.shows("id:gone"), app.count("id:gone-retry")]).toEqual([true, 0]);
});

test("the tasks page reads again on Retry", async () => {
  let calls = 0;
  const app = await open("../App.tsx", { storage: STORAGE, ...WIDE, network: server({
    [`GET ${URL}/api/tasks?*`]: () => (++calls === 1 ? { status: 500, body: {} } : { body: { total: 1, tasks: [{ id: "T-0001", title: "Fix the login", agent: "dev", state: "done", updated: "2026-12-30T00:00:00Z" }] } }),
  }) });
  await app.waitFor("id:page-tasks-open");
  await app.press("id:page-tasks-open");
  await app.waitFor("id:task-history-error >> text:Couldn’t load (500)");
  await app.press("id:task-history-error-retry");
  await app.waitFor("text:Fix the login");
  expect([calls, app.count("id:task-history-error")]).toEqual([2, 0]);
});

for (const size of [WIDE, PHONE]) test(`${size.platform}: settings that could not be read say so and read again on Retry`, async () => {
  let down = true;
  const app = await open("../App.tsx", { storage: STORAGE, ...size, network: server({ [`GET ${URL}/api/settings`]: () => (down ? { status: 500, body: {} } : { body: settings }) }) });
  if (size === PHONE) { await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); }
  else { await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members"); }
  await app.waitFor("id:settings-load-error");
  expect(app.count("id:settings-note")).toBe(0);
  down = false;
  await app.press("id:settings-load-error-retry");
  await app.waitUntil(() => app.count("id:settings-load-error") === 0);
});

test("a repository taken off the list goes without a question, and Undo puts it back where it was", async () => {
  const puts: any[] = [];
  let repos = settings.current.github.repos;
  const view = () => ({ ...settings, current: { github: { repos } } });
  const app = await open("../App.tsx", { storage: STORAGE, ...WIDE, network: server({
    [`GET ${URL}/api/settings`]: () => ({ body: view() }),
    [`PUT ${URL}/api/settings`]: (r: { body?: string | null }) => { const p = JSON.parse(r.body!); puts.push(p); repos = p.github.repos; return { body: view() }; },
    [`POST ${URL}/api/prs/refresh`]: { body: { queued: true } }, [`GET ${URL}/api/prs`]: { body: { items: [], repos: [], updatedAt: "" } },
  }) });
  await app.waitFor("id:user-menu");
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-github");
  await app.waitFor("id:github-repo-remove-acme/two");
  await app.press("id:github-repo-remove-acme/two");
  await app.waitFor("id:settings-toast >> text:Removed");
  expect([app.dialogs().length, puts[0]]).toEqual([0, { github: { repos: ["acme/one", "acme/three"] } }]);
  await app.press("id:settings-toast-undo");
  await app.waitUntil(() => puts.length === 2);
  expect(puts[1]).toEqual({ github: { repos: ["acme/one", "acme/two", "acme/three"] } });
  await app.waitFor("id:settings-toast >> text:Put back");
  expect(app.count("id:settings-toast-undo")).toBe(0);
});
