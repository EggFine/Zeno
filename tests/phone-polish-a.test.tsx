/** A phone's pages: what a header says, one look for a page's headings, and what keeps clear of what.
 *  Hit areas are not here: headless, a press goes to the view it names wherever it lands. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";
const ts = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
/** Noon of the day `n` days back: the same day everywhere, whatever the hour the test runs at. */
const noon = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(12, 5, 0, 0); return d.toISOString(); };
/** Headless, the web is always a desktop's browser, so the header of a phone's browser (the arrow alone) is not to be seen here. */
const WEB = { width: 390, height: 844, platform: "web" } as const;
const PHONE = { width: 390, height: 844, platform: "ios" } as const;
const running = { id: "T-0007", title: "Draft the post", agent: "dev", host: "studio", state: "active", started: ts(5), updated: ts(0), activity: { at: ts(0), step: "Write: post.md", steps: 3, plan: [{ text: "Outline", state: "done" }, { text: "Draft", state: "active" }] } };
const host = { host: "studio", caps: ["os:macos"], primary: true, seen: ts(0), busy: 1, stats: { loadRatio: 0.3, cores: 8, memFreePct: 40, diskFreeGB: 90, diskFreePct: 50 }, clis: ["claude"], accounts: [{ cli: "claude", name: "default", state: "ok" }], running: [running], recent: [{ id: "T-0005", title: "Sort the inbox", state: "done", finished: ts(50) }] };
const tasks = [
  running,
  { id: "T-0008", title: "Fix the login page", agent: "lead", state: "done", updated: noon(1) },
  { id: "T-0009", title: "Write the notes", agent: "lead", state: "done", updated: noon(4) },
];
const said = (id: string, min: number, text: string, over = {}) => ({ id, ts: ts(min), from: "lead@studio", kind: "notice", text, ...over });
const card = { id: "D-0001", ts: ts(30), from: "hub", kind: "decision", ref: "D-0001", text: "Upgrade now?\n\nIt is a small change.\n\nRecommended: A", options: ["A: Upgrade", "B: Later"] };
const offer = { id: "P-0002", ts: ts(20), from: "hub", kind: "proposals", ref: "P-0002", text: "Pick what you want\n1. [dev] Check the links\n2. [lead] Sum up the week", options: ["all", "none"] };

function start(size: object, o: { events?: any[]; decisions?: any[]; storage?: object } = {}) {
  return open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": "en", ...o.storage }, ...size,
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: o.events ?? [said("n1", 3, "The links are fine.")] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [running], decisions: o.decisions ?? [], recent: [], hosts: [host] } },
      [`GET ${URL}/api/settings`]: { status: 500 }, [`GET ${URL}/api/tasks?*`]: { body: { tasks, total: tasks.length } },
      [`GET ${URL}/api/tasks/get?*`]: { body: { ...running, request: "Write a launch post", runs: [] } },
      [`POST ${URL}/api/messages`]: (r: any) => { const m = JSON.parse(r.body); return { body: { id: `o${m.client_id}`, ts: ts(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, client_id: m.client_id } }; },
    },
  } as any);
}
type App = Awaited<ReturnType<typeof start>>;
const box = (app: App, id: string) => app.layout(`id:${id}`)!;
const mid = (b: { y: number; height: number }) => b.y + b.height / 2;

test("a desktop's window keeps the name of the page it goes back to, however narrow", async () => {
  const app = await start(WEB);
  await app.waitFor("id:doing-T-0007"); await app.press("id:doing-T-0007"); await app.waitFor("id:task-page");
  expect(app.texts("id:back-title")).toEqual(["Today"]);
  app.dispose();
});

test("the number on a tab stays clear of the line over the bar", async () => {
  const app = await start(PHONE, { events: [card], decisions: [{ id: "D-0001", kind: "decision", question: "Upgrade now?", held: true }] });
  await app.waitFor("id:page-today-count");
  expect(box(app, "page-today-count").y - box(app, "tabs").y).toBeGreaterThanOrEqual(4);
  app.dispose();
});

test("tasks under a day say the time only", async () => {
  const app = await start(PHONE);
  await app.waitFor("id:page-tasks-open"); await app.press("id:page-tasks-open"); await app.waitFor("text:Fix the login page");
  const all = app.texts(), rows = all.slice(all.lastIndexOf("Failed or cancelled"));
  expect(rows.filter((t) => /\d\d:\d\d/.test(t))).toEqual(["12:05", "12:05"]);
  app.dispose();
});

test("a machine's page: its name leads the page and not the header too, and its headings stand on the cards' edge", async () => {
  const app = await start(WEB);
  await app.waitFor("id:machine-studio"); await app.press("id:machine-studio"); await app.waitFor("id:machine-page");
  expect(app.texts("id:page-title")).toEqual(["Computer"]);
  const left = box(app, "machine-resources").x;
  for (const title of ["Resources", "AI", "Running", "Recent"]) expect([title, app.layout(`id:machine-page >> text:${title}`)!.x]).toEqual([title, left]);
  expect(app.spanStyle("id:machine-page >> text:Resources")!.color).toBe(app.spanStyle("text:Online, 1 running")!.color);
  app.dispose();
});

test("where the new messages start is said in ink: red is for what failed", async () => {
  const app = await start(PHONE, { events: [said("n0", 40, "An older word."), said("n1", 3, "The links are fine.")], storage: { "hub.lastSeen": ts(20) } });
  await app.waitFor("id:page-chat-open"); await app.press("id:page-chat-open"); await app.waitFor("text:New messages");
  const ink = app.spanStyle("text:An older word.")!.color;
  expect(app.spanStyle("text:New messages")!.color).toBe(ink);
  app.dispose();
});

test("an answer to a list of proposals reads as an answer while it can be taken back", async () => {
  const app = await start({ ...PHONE, width: 360 }, { events: [offer], decisions: [{ id: "P-0002", kind: "proposals", question: "Pick what you want", held: true }] });
  await app.waitFor("id:opt-P-0002-all"); await app.wait(450);
  await app.press("id:opt-P-0002-all"); await app.waitFor("id:today-undo");
  expect(app.texts("id:today-undo")[0]).toBe("Chose “Approve all”Undo");
  const pill = box(app, "today-undo");
  expect([pill.x >= 16, pill.x + pill.width <= 344]).toEqual([true, true]);
  app.dispose();
});

test("the + of a task's message box is level with its words", async () => {
  const app = await start(PHONE);
  await app.waitFor("id:doing-T-0007"); await app.press("id:doing-T-0007"); await app.waitFor("id:task-composer");
  expect(mid(box(app, "task-attach"))).toBeCloseTo(mid(box(app, "task-composer")), 0);
  app.dispose();
});
