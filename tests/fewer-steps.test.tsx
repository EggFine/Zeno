/** Fewer steps, and the same ones on a phone and at a desk: search, appearance, a task's menu, where a page belongs, what a finger held finds. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";
const ts = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const WIDE = { width: 1280, height: 820, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "android" } as const;
const host = { host: "studio", caps: ["os:macos"], primary: true, seen: ts(0), busy: 1, clis: ["claude"], accounts: [{ cli: "claude", name: "default", state: "ok" }], running: [], recent: [] };
const running = { id: "T-0007", title: "Draft the post", agent: "dev", host: "studio", state: "active", started: ts(5), updated: ts(5) };
const tasks = [running, { id: "T-0008", title: "Fix the login page", agent: "lead", state: "inbox", updated: ts(8) }, { id: "T-0009", title: "Release notes", agent: "lead", state: "done", updated: ts(9) }];

type Log = { asked: string[]; ended: unknown[] };
const newLog = (): Log => ({ asked: [], ended: [] });
function start(o: { size?: object; events?: object[]; log?: Log; lang?: string; net?: object } = {}) {
  const log = o.log ?? newLog(), events = o.events ?? [];
  return open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": o.lang ?? "en" }, ...(o.size ?? WIDE),
    network: {
      [`GET ${URL}/api/feed`]: { body: { events } }, [`GET ${URL}/api/feed?*`]: { body: { events } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [running], decisions: [], recent: [], hosts: [host] } },
      [`GET ${URL}/api/settings`]: { body: { current: {}, effective: { agents: [{ id: "lead", clis: ["claude"] }, { id: "dev", clis: ["claude"] }], routines: [] }, options: { clis: [["claude"]], autonomy: [], models: { claude: ["opus"], efforts: { claude: ["low"] } } } } },
      [`GET ${URL}/api/files/list?*`]: { body: { files: [{ path: "memory/owner.md", size: 1, updated: ts(1) }] } },
      [`GET ${URL}/api/files/read?*`]: { body: { path: "memory/owner.md", content: "# Me\n\n- Be plain.", size: 1, updated: ts(1), version: 1 } },
      [`GET ${URL}/api/tasks?*`]: (r: { url: string }) => {
        log.asked.push(r.url);
        const q = /[?&]q=([^&]*)/.exec(r.url)![1]!, state = /[?&]state=([^&]*)/.exec(r.url)![1]!;
        const found = state === "blocked" ? [] : q ? [{ id: "T-0001", title: `Old ${q}`, state: "done", updated: ts(900) }] : tasks;
        return { body: { tasks: found, total: q || state ? found.length : 90 } };
      },
      [`GET ${URL}/api/tasks/get?*`]: { body: { ...running, request: "Write a launch post", runs: [] } },
      [`POST ${URL}/api/tasks/cancel`]: (r: { body?: string | null }) => { log.ended.push(JSON.parse(r.body!)); return { body: { ok: true } }; },
      ...o.net,
    },
  } as any);
}
type App = Awaited<ReturnType<typeof open>>;
const said = (id: string, min: number, text: string, over = {}) => ({ id, ts: ts(min), from: "lead@studio", kind: "notice", text, ...over });

for (const [layout, size, way] of [["wide", WIDE, "page-search-open"], ["phone", PHONE, "today-search"]] as const) test(`${layout}: the search page is ready to type in, and says what it finds`, async () => {
  const app = await start({ size });
  await app.waitFor(`id:${way}`); await app.press(`id:${way}`);
  await app.waitFor("id:chat-search-about");
  await app.wait(500);
  await app.keyboard.press("a");
  expect(app.value("id:chat-search-field")).toBe("a");
  app.dispose();
});

test("typing narrows the tasks already here and asks the server nothing; Return asks it for all of them", async () => {
  const log = newLog(), app = await start({ log });
  await app.waitFor("id:page-tasks-open"); await app.press("id:page-tasks-open");
  await app.waitFor("text:Release notes");
  const before = log.asked.length, rows = () => app.count("id:task-row");
  for (const [q, left] of [["lo", 1], ["login", 1], ["t-000", 3], ["LEAD", 2], ["nothing like it", 0]] as const) { await app.clear("id:task-search"); await app.type("id:task-search", q); expect([q, rows()]).toEqual([q, left]); }
  expect(app.texts("id:task-search-here").join("")).toContain("None of the 3 tasks shown here.");
  await app.clear("id:task-search"); await app.type("id:task-search", "login");
  expect(app.texts("id:task-search-here").join("")).toContain("1 of the 3 tasks shown here.");
  expect([app.count("id:task-more"), log.asked.length]).toEqual([0, before]);
  await app.submit("id:task-search");
  await app.waitFor("text:Old login");
  expect([log.asked.length, app.count("id:task-search-here")]).toEqual([before + 1, 0]);
  app.dispose();
});

test("a filter that finds nothing says so once", async () => {
  const app = await start();
  await app.waitFor("id:page-tasks-open"); await app.press("id:page-tasks-open"); await app.waitFor("id:task-row >> nth=0");
  await app.press("id:task-filter-blocked");
  await app.waitFor("text:No needs your decision tasks");
  expect(app.count("text:No tasks yet")).toBe(0);
  app.dispose();
});

for (const platform of ["android", "web", "ios"] as const) test(`${platform}: a phone's settings have the appearance too`, async () => {
  const app = await start({ size: { ...PHONE, platform }, lang: "zh" });
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open");
  await app.waitFor("id:settings-section-general");
  expect(app.texts("id:settings-section-general").join("")).toContain("外观与语言");
  await app.press("id:settings-section-general"); await app.waitFor("id:settings-appearance-system");
  expect(["system", "light", "dark"].map((t) => app.accessibility(`id:settings-appearance-${t}`)?.label)).toEqual(["跟随系统", "浅色", "深色"]);
  const ground = () => app.viewStyle("id:grouped-page")?.backgroundColor;
  const light = ground();
  await app.press("id:settings-appearance-dark");
  await app.waitUntil(() => ground() !== light);
  expect(Object.entries(app.storage()).find(([k]) => k.endsWith("hub.theme"))?.[1]).toBe("dark");
  await app.press("id:settings-appearance-system");
  await app.waitUntil(() => ground() === light);
  app.dispose();
});

for (const platform of ["android", "ios"] as const) test(`${platform}: a task's corner is one button, and its menu says what each thing does`, async () => {
  const log = newLog(), app = await start({ size: { ...PHONE, platform }, log });
  app.onDialog(() => "Cancel task");
  await app.waitFor("id:doing-T-0007"); await app.press("id:doing-T-0007");
  await app.waitFor("id:task-title"); await app.wait(400);
  expect([app.count("id:finish-task"), app.count("id:cancel-task")]).toEqual([0, 0]);
  await app.press("id:task-menu");
  await app.waitFor("id:cancel-task");
  expect([app.texts("id:control-task").join(""), app.texts("id:finish-task").join(""), app.texts("id:cancel-task").join("")]).toEqual(["Pause", "Mark as done", "Cancel task"]);
  await app.press("id:cancel-task");
  await app.waitUntil(() => log.ended.length === 1);
  expect(log.ended[0]).toEqual({ id: "T-0007" });
  app.dispose();
});

test("a task has the same menu on Today and on the tasks page, and one that ended has none", async () => {
  const app = await start();
  const rows = () => ["pause", "resume", "done", "cancel"].flatMap((a) => ["T-0007", "T-0008", "T-0009"].flatMap((t) => app.texts(`id:side-${a}-${t}`)));
  await app.waitFor("id:doing-T-0007"); await app.rightClick("id:doing-T-0007"); await app.waitFor("id:side-cancel-T-0007");
  const today = rows();
  expect(today).toEqual(["Pause", "Mark as done", "Cancel task"]);
  await app.keyboard.press("escape");
  await app.press("id:page-tasks-open"); await app.waitFor("text:Release notes");
  await app.rightClick("id:task-row >> nth=0"); await app.waitFor("id:side-cancel-T-0007");
  expect(rows()).toEqual(today);
  await app.keyboard.press("escape"); await app.waitUntil(() => !rows().length);
  // the status does not hold this one: its state is the list's
  await app.rightClick("id:task-row >> nth=1"); await app.waitFor("id:side-cancel-T-0008");
  await app.keyboard.press("escape"); await app.waitUntil(() => !rows().length);
  await app.rightClick("id:task-row >> nth=2"); await app.wait(300);
  expect(rows()).toEqual([]);
  app.dispose();
});

test("phone: a finger held on a task of the tasks page opens its menu", async () => {
  const app = await start({ size: PHONE });
  await app.waitFor("id:page-tasks-open"); await app.press("id:page-tasks-open"); await app.waitFor("id:task-row >> nth=1"); await app.wait(600);
  await app.longPress("id:task-row >> nth=1");
  await app.waitFor("id:side-cancel-T-0008");
  expect(app.shows("id:page-tasks")).toBe(true);
  app.dispose();
});

test("the column marks the page a task was opened from, and back says that page's title", async () => {
  const app = await start();
  const marked = () => ["today", "tasks", "prs", "search"].filter((p) => app.accessibility(`id:page-${p}-open`)?.selected);
  await app.waitFor("id:doing-T-0007"); await app.press("id:doing-T-0007"); await app.waitFor("id:task-title");
  expect([marked(), app.shows("label:Back to Today")]).toEqual([["today"], true]);
  await app.press("id:page-tasks-open"); await app.waitFor("id:task-row >> nth=0");
  const title = app.texts("id:page-title").at(-1);
  await app.press("id:task-row >> nth=0"); await app.waitFor("id:task-title");
  expect([marked(), title, app.shows(`label:Back to ${title}`)]).toEqual([["tasks"], "Tasks", true]);
  app.dispose();
});

test("Escape, or a press beside the message box, folds the send options away and keeps what was picked", async () => {
  const app = await start();
  await app.waitFor("id:send-options"); await app.press("id:send-options"); await app.waitFor("id:ask-agent");
  await app.press("id:ask-agent"); await app.press("id:ask-agent-dev");
  expect(app.count("id:send-choices")).toBe(1);
  // the list of choices is Escape's first, then the options
  await app.press("id:ask-agent"); await app.waitFor("id:ask-agent-lead");
  await app.keyboard.press("escape"); await app.waitUntil(() => !app.shows("id:ask-agent-lead"));
  expect(app.count("id:send-choices")).toBe(1);
  await app.keyboard.press("escape"); await app.waitUntil(() => !app.shows("id:send-choices"));
  expect(app.texts("id:send-options-summary").join("")).toBe("dev");
  // typing the message is no press beside it
  await app.press("id:send-options"); await app.waitFor("id:send-choices");
  await app.drag("id:composer-box", { x: 1, y: 0 }); await app.wait(200);
  expect(app.count("id:send-choices")).toBe(1);
  await app.drag("id:today", { x: 1, y: 0 }); await app.waitUntil(() => !app.shows("id:send-choices"));
  expect(app.texts("id:send-options-summary").join("")).toBe("dev");
  // its own button opens and folds it, once each
  await app.press("id:send-options"); await app.waitFor("id:send-choices");
  await app.press("id:send-options"); await app.waitUntil(() => !app.shows("id:send-choices"));
  app.dispose();
});

test("phone: a message's actions are behind a held finger; only the team's last words keep Copy", async () => {
  const events = [said("e1", 9, "The draft is ready", { ref: "T-0007" }), { id: "o1", ts: ts(8), from: "owner", kind: "owner", text: "Thanks" }, said("e2", 7, "The links are checked", { ref: "T-0007" }), { id: "o2", ts: ts(6), from: "owner", kind: "owner", text: "Good" }];
  const app = await start({ size: PHONE, events });
  await app.waitFor("id:page-chat-open"); await app.press("id:page-chat-open"); await app.waitFor("text:The links are checked"); await app.wait(600);
  const shown = () => ["copy", "reply", "discuss", "toggle-read"].flatMap((a) => ["e1", "e2", "o1", "o2"].filter((e) => app.count(`id:${a}-${e}`)).map((e) => `${a}-${e}`));
  expect(shown()).toEqual(["copy-e2"]);
  await app.longPress("id:msg-e1"); await app.waitFor("id:reply-e1");
  expect(["copy", "reply", "discuss", "toggle-read"].map((a) => app.texts(`id:${a}-e1`).join(""))).toEqual(["Copy", "Reply", "Discuss in its task", "Mark as unread"]);
  await app.press("id:copy-e1");
  await app.waitUntil(() => app.clipboard() === "The draft is ready");
  await app.longPress("text:Thanks"); await app.waitFor("id:copy-o1"); await app.press("id:copy-o1");
  await app.waitUntil(() => app.clipboard() === "Thanks");
  await app.longPress("id:msg-e1"); await app.press("id:reply-e1");
  await app.waitFor("id:reply-chip >> text:The draft is ready");
  app.dispose();
});

test("the settings window shows the rules and memory at once, and comes back to them", async () => {
  const app = await start();
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open");
  await app.press("id:settings-tab-rules"); await app.waitFor("id:rule-memory/owner.md");
  expect([app.texts("id:settings-page-title")[0], app.shows("id:settings-nav")]).toEqual(["Rules & memory", true]);
  await app.press("id:rule-memory/owner.md >> nth=0"); await app.waitFor("text:Be plain.");
  await app.press("label:Back to Settings");
  await app.waitFor("id:settings-window >> id:rule-memory/owner.md");
  app.dispose();
});

for (const platform of ["android", "ios"] as const) test(`${platform}: the task filters are one line that scrolls by itself, the one picked in sight`, async () => {
  const app = await start({ size: { ...PHONE, platform } });
  await app.waitFor("id:page-tasks-open"); await app.press("id:page-tasks-open"); await app.waitFor("id:task-row >> nth=0"); await app.wait(600);
  const at = (id: string) => app.layout(`id:task-filter-${id}`)!;
  expect(new Set(["all", "active", "blocked", "waiting", "done", "failed"].map((f) => at(f).y)).size).toBe(1);
  expect(at("failed").x).toBeGreaterThan(390);
  const inSight = (id: string) => at(id).x >= 0 && at(id).x + at(id).width <= 390;
  await app.press("id:task-filter-waiting"); await app.waitUntil(() => inSight("done"));
  // to its end, and on at its end: the page beside stays there
  for (const x of [-250, -250, -250, 250, 250, 250]) { await app.drag("id:task-filters", { x, y: 0 }); await app.wait(500); expect([x, app.shows("id:page-tasks"), Math.round(app.layout("id:tab-page-2")!.x)]).toEqual([x, true, 0]); }
  app.dispose();
});
