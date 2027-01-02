/** The fourth batch in the app: what a new team still needs, why work waits, what is wrong with the connection, searching
 *  what was said, ending a task in words, updates and repairs as switches, and letters for avatars. */
import { expect, open as openApp, test } from "nsh/test";

/** The page can come after `open` and the data after the page: every press waits for what it presses. */
const open = async (...args: Parameters<typeof openApp>) => {
  const app = await openApp(...args), press = app.press.bind(app);
  app.press = async (...on: Parameters<typeof press>) => { await app.waitFor(on[0]).catch(() => {}); return press(...on); }; // then press says what is on screen
  return app;
};

const URL = "http://hub.test:8787";
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };
const WIDE = { width: 1200, height: 900, platform: "windows" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;
const ts = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ok = { cli: "claude", name: "work", state: "ok" };
const host = (o: object = {}) => ({ host: "studio", caps: [], primary: true, clis: ["claude"], accounts: [ok], ...o });
const status = (o: object = {}) => ({ tasks: {}, active: [], decisions: [], recent: [], hosts: [host()], ...o });
const net = (st: object | number, events: unknown[] = [], more: object = {}) => ({
  [`GET ${URL}/api/feed`]: { body: { events } }, [`GET ${URL}/api/feed?*`]: { body: { events } },
  [`GET ${URL}/api/status`]: typeof st === "number" ? { status: st, body: {} } : { body: st }, [`GET ${URL}/api/settings`]: { status: 500 }, ...more,
});
const start = (network: object, size: object = WIDE) => open("../App.tsx", { storage: STORAGE, network, ...size } as any);

test("a new team sees what is missing, one step after the other", async () => {
  const none = await start(net(status({ hosts: [] })));
  await none.waitFor("id:setup-steps");
  expect([none.count("id:setup-machine-go"), none.count("id:setup-cli-go"), none.count("id:setup-account-go"), none.count("id:starter-0")]).toEqual([0, 0, 0, 0]);
  expect(none.shows("text:/team is on it|works in the background/")).toBe(false); // nobody is at work here
  none.dispose();
  const cli = await start(net(status({ hosts: [host({ clis: ["gh"], accounts: [] })] })));
  await cli.waitFor("id:setup-cli-go");
  expect(cli.shows("text:Online: studio")).toBe(true);
  cli.dispose();
  for (const size of [WIDE, PHONE]) {
    const app = await start(net(status({ hosts: [host({ accounts: [{ ...ok, state: "login" }] })] })), size);
    await app.press("id:setup-account-go");
    await app.waitFor("text:AI accounts >> nth=0");
    app.dispose();
  }
});

test("a team that is ready offers a way to begin, which fills the box and sends nothing", async () => {
  const app = await start(net(status()));
  await app.press("id:starter-1");
  expect(app.value("id:composer")).toMatch(/dependencies/);
  expect(app.count("id:setup-steps")).toBe(0);
  app.dispose();
});

test("queued work that stands still says why, on Today and on its page", async () => {
  const task = { id: "T-0031", title: "Tidy the docs", agent: "lead", state: "inbox", created: ts(5), updated: ts(5) };
  const app = await start(net(status({ recent: [task], hosts: [host({ stall: "account", accounts: [] })] }), [], { [`GET ${URL}/api/tasks/get?*`]: { body: { ...task, runs: [], request: "Tidy the docs" } } }));
  await app.waitFor("id:side-queue-why");
  expect(app.shows("text:There is no AI account to work with. Add one and work starts.")).toBe(true);
  await app.press("id:queued-T-0031");
  await app.waitFor("id:task-queue-why");
  await app.press("id:task-queue-why-fix");
  await app.waitFor("text:AI accounts >> nth=0");
  app.dispose();
  const fine = await start(net(status({ recent: [task] })));
  await fine.waitFor("id:today-queued");
  expect(fine.count("id:side-queue-why")).toBe(0);
  fine.dispose();
});

test("a server that fails is told at once, not greeted over", async () => {
  const app = await start({ ...net(503), [`GET ${URL}/api/feed`]: { status: 503, body: { error: "over quota" } }, [`GET ${URL}/api/feed?*`]: { status: 503, body: {} } });
  await app.waitFor("id:connection-notice", { timeout: 2000 });
  expect(app.shows("text:/server has a problem \\(503\\)/")).toBe(true);
  expect(app.shows("text:The server has a problem")).toBe(true);
  expect(app.shows("text:/^Good /")).toBe(false);
  expect(app.shows("text:Nothing to decide")).toBe(false); // it does not know
  app.dispose();
});

test("ending a task is in words on a computer; no ✕ beside the window's own", async () => {
  const task = { id: "T-0032", title: "Write the post", agent: "lead", state: "active", host: "studio", started: ts(3) };
  const more = { [`GET ${URL}/api/tasks/get?*`]: { body: { ...task, runs: [], request: "Write the post" } } };
  const app = await start(net(status({ active: [task] }), [], more));
  await app.press("text:Write the post >> nth=0");
  await app.waitFor("id:cancel-task");
  expect([app.texts("id:cancel-task").join(""), app.texts("id:finish-task").join("")]).toEqual(["Cancel task", "Mark as done"]);
  app.dispose();
});

const said = (i: number, text: string, o: object = {}) => ({ id: `e${i}`, ts: ts(i), from: "lead@studio", kind: "notice", text, ...o });
for (const [layout, size] of [["wide", WIDE], ["phone", PHONE]] as const) test(`${layout}: what was said is found, step by step, and read in place`, async () => {
  const asked: string[] = [], here = said(1, "The login test is fixed in #42, **CI** is green"), old = said(90000, "Login page redesign notes", { ref: "T-0007" });
  const app = await start(net(status(), [here], { [`GET ${URL}/api/feed/search?*`]: (r: any) => {
    const u = new globalThis.URL(r.url); asked.push(`${u.searchParams.get("q")}|${u.searchParams.get("before") ?? ""}`);
    return { body: u.searchParams.get("before") ? { events: [old], next: null, back: old.ts } : { events: [here], next: "4000", back: ts(3000) } };
  } }), size);
  await app.press(layout === "phone" ? "id:today-search" : "id:page-search-open");
  await app.type("id:chat-search-field", "login"); await app.submit("id:chat-search-field");
  await app.waitFor("id:chat-hit-e1");
  expect(app.shows("text:The login test is fixed in #42, CI is green")).toBe(true);
  expect(app.shows("text:/^Searched back to /")).toBe(true);
  await app.press("id:chat-search-more");
  await app.waitFor("id:chat-hit-e90000");
  expect(asked).toEqual(["login|", "login|4000"]);
  expect(app.shows("text:That is all of it")).toBe(true);
  await app.press("id:chat-hit-e90000");
  expect([app.count("id:chat-task-e90000"), app.count("id:chat-show-e90000")]).toEqual([1, 0]); // too old for the chat on this device
  await app.press("id:chat-hit-e1"); await app.press("id:chat-show-e1");
  await app.waitFor("id:composer");
  expect(app.count("id:chat-search")).toBe(layout === "phone" ? 0 : 1); // wide, the results stay beside the conversation
  app.dispose();
});

test("an older server says that it cannot search yet", async () => {
  const app = await start(net(status(), [], { [`GET ${URL}/api/feed/search?*`]: { status: 404, body: {} } }));
  await app.press("id:page-search-open");
  await app.type("id:chat-search-field", "x"); await app.submit("id:chat-search-field");
  await app.waitFor("text:/older Zeno/");
  app.dispose();
});

test("updates and repairs are switches; an older primary shows none", async () => {
  const puts: any[] = [], work = { timeout_minutes: 90, work_dirs: [], judge: true, idle: { enabled: false, after_minutes: 20 }, blocked: [] };
  let current: any = {};
  const view = (w: object) => ({ current, effective: { agents: [], autonomy: "assisted", routines: [], language: "en", work: w }, options: { clis: [], autonomy: [] } });
  const app = await start(net(status(), [], { [`GET ${URL}/api/settings`]: () => ({ body: view({ ...work, update: { auto: true }, medic: { enabled: true, push: false } }) }),
    [`PUT ${URL}/api/settings`]: (r: any) => { const p = JSON.parse(r.body); puts.push(p); current = { ...current, ...p, medic: { ...current.medic, ...p.medic } }; return { body: view({ ...work, update: { auto: true }, medic: { enabled: true, push: false } }) }; } }));
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-version");
  await app.press("id:care-update"); await app.press("id:care-push"); await app.press("id:care-repair");
  await app.waitUntil(() => puts.length === 3 && !app.count("id:care-push"));
  expect(puts).toEqual([{ update: { auto: false } }, { medic: { push: true } }, { medic: { enabled: false } }]);
  app.dispose();
  const older = await start(net(status(), [], { [`GET ${URL}/api/settings`]: { body: view(work) } }));
  await older.press("id:user-menu"); await older.press("id:settings"); await older.press("id:settings-tab-version");
  await older.waitFor("id:update-fleet");
  expect(older.count("id:care-update")).toBe(0);
  older.dispose();
});

test("the demo can be searched too", async () => {
  const app = await open("../App.tsx", { storage: { "hub.notifyAsked": "1" }, ...WIDE } as any);
  await app.press("text:Try the demo"); await app.waitFor("id:today");
  await app.press("id:page-search-open");
  await app.type("id:chat-search-field", "PR"); await app.submit("id:chat-search-field");
  await app.waitFor("id:chat-hit >> nth=0");
  app.dispose();
});

test("a machine's tasks go by their titles, not by numbers", async () => {
  const running = [{ id: "T-0041", title: "Write the post", agent: "lead", started: ts(3) }], recent = [{ id: "T-0040", title: "Tidy the docs", state: "done", finished: ts(60) }];
  const app = await start(net(status({ hosts: [host({ running, recent })] }), [], { [`GET ${URL}/api/tasks/get?*`]: { body: { id: "T-0040", title: "Tidy the docs", agent: "lead", state: "done", runs: [], request: "Tidy the docs" } } }));
  await app.press("text:studio >> nth=0");
  await app.waitFor("id:machine-task-T-0041");
  expect(app.shows("text:/T-004/")).toBe(false);
  await app.press("id:machine-task-T-0040");
  await app.waitFor("id:task-page");
  app.dispose();
});
