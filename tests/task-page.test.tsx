// What the owner writes on a task's page, and the result it shows while it is open.
import { signal } from "nsh";
import { expect, test } from "nsh/test";
import { open } from "./open";
import { createDrafts } from "../src/state/drafts";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const WIDE = { width: 1200, height: 800, platform: "macos" }, WORDS = "Leave the login page alone";
const first = { ts: at(-20), host: "pc", cli: "claude", status: "needs_decision", summary: "Waiting for your word on the release" };
const last = { ts: at(-1), host: "pc", cli: "claude", status: "failed", summary: "The release failed: no access" };
const task = { id: "T-0007", title: "Check the gallery", agent: "lead", host: "pc", state: "active", started: at(-15), created: at(-30), runs: [first] };
const other = { ...task, id: "T-0008", title: "Write the guide", runs: [] };

/** The app and its server, which takes a message with a known id as the same one. `reply`: what becomes of each POST. */
async function start(reply: (n: number) => "ok" | "lost" | "refused" | Promise<"refused"> = () => "ok", o: object = {}, now: any = task, said: any[] = []) {
  const s = { stored: [] as any[], posts: 0, now };
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.lang": "en" }, ...WIDE, ...o, network: {
    [`GET ${URL}/api/feed`]: { body: { events: [
      { id: "e1", ts: at(-19), from: "lead@pc", kind: "decision", ref: "D-0101", text: "Release it now?", options: ["A: Yes", "B: No"] },
      { id: "e2", ts: at(-16), from: "owner", kind: "owner", text: "D-0101 A", ref: "D-0101" },
      ...said,
    ] } },
    [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: () => ({ body: { tasks: {}, decisions: [], hosts: [], active: s.now.state === "active" ? [s.now, other] : [other], recent: s.now.state === "active" ? [] : [s.now] } }),
    [`GET ${URL}/api/tasks/get?*`]: (r: { url: string }) => ({ body: r.url.includes("T-0008") ? other : { ...s.now, decisions: ["D-0101"] } }),
    [`POST ${URL}/api/messages`]: async (r: { body?: string | null }) => {
      const m = JSON.parse(r.body!), how = await reply(++s.posts);
      if (how === "refused") return { status: 500, body: {} };
      if (!s.stored.some((x) => x.client_id && x.client_id === m.client_id)) s.stored.push(m);
      if (how === "lost") return { error: "response lost" };
      return { body: { id: `o-${m.client_id}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, thread: true, client_id: m.client_id } };
    },
  } } as never);
  await app.waitFor("id:doing-T-0007");
  await app.press("id:doing-T-0007");
  await app.waitFor("id:task-composer");
  return { app, s };
}
type App = Awaited<ReturnType<typeof start>>["app"];
const leave = async (app: App) => { await app.press("id:page-today-open"); await app.waitFor("id:task-composer", { state: "gone" }); };
const back = async (app: App, id = "T-0007") => { await app.press(`id:doing-${id}`); await app.waitFor("id:task-composer"); };
const box = (app: App) => app.value("id:task-composer");

test("what is typed on a task's page and not sent is still there after a look at another page, and only there", async () => {
  const { app } = await start();
  await app.type("id:task-composer", WORDS);
  await leave(app);
  await back(app, "T-0008");
  expect(box(app)).toBe("");
  await leave(app);
  await back(app);
  expect(box(app)).toBe(WORDS);
});

test("a message that could not be sent after its task's page was left is told of, and back in the box", async () => {
  let fail!: () => void;
  const held = new Promise<"refused">((done) => (fail = () => done("refused")));
  const { app, s } = await start(() => held);
  await app.type("id:task-composer", WORDS);
  await app.press("id:task-send");
  await app.waitUntil(() => s.posts === 1);
  expect(box(app)).toBe(""); // reads as sent
  await leave(app);
  fail();
  await app.waitFor("text:/Couldn’t send what you said about “Check the gallery”/");
  await back(app);
  expect(box(app)).toBe(WORDS);
});

test("a message sent again after a lost reply counts once; the same words said anew count again", async () => {
  const { app, s } = await start((n) => (n === 1 ? "lost" : "ok"));
  await app.type("id:task-composer", WORDS);
  await app.press("id:task-send");
  await app.waitUntil(() => s.posts === 1 && box(app) === WORDS);
  await leave(app); // the page may be another one by then
  await back(app);
  await app.press("id:task-send");
  await app.waitUntil(() => s.posts === 2 && app.count(`text:${WORDS}`) === 1);
  expect(s.stored.map((m) => m.text)).toEqual([WORDS]);
  expect(box(app)).toBe("");
  await app.type("id:task-composer", WORDS);
  await app.press("id:task-send");
  await app.waitUntil(() => s.posts === 3);
  expect(s.stored.length).toBe(2);
});

test("a message changed, or emptied out of the box, after it failed is another one", async () => {
  const { app, s } = await start((n) => (n < 3 ? "lost" : "ok"));
  const send = async (words: string, n: number) => { await app.clear("id:task-composer"); await app.type("id:task-composer", words); await app.press("id:task-send"); await app.waitUntil(() => s.posts === n); };
  await send("Go on", 1);
  await app.waitUntil(() => box(app) === "Go on");
  await send("Go on, but slowly", 2);
  await app.waitUntil(() => box(app) === "Go on, but slowly");
  await send("Go on", 3);
  expect(s.stored.map((m) => m.text)).toEqual(["Go on", "Go on, but slowly", "Go on"]);
});

const agreed = { id: "e3", ts: at(-2), from: "lead@pc", kind: "notice", ref: "T-0007", text: "A retry would help", proposal: "Add a retry" };
test("an agreed step leaves what was being written on the task's page as it was, sent or dropped", async () => {
  const { app, s } = await start((n) => (n === 1 ? "refused" : "ok"), {}, task, [agreed]);
  await app.type("id:task-composer", WORDS);
  await leave(app);
  await app.press("id:act-e3"); // in the main chat, which opens the task's page
  await app.waitFor("id:act-hint");
  expect(box(app)).toBe("Add a retry");
  await app.press("id:task-send");
  await app.waitUntil(() => s.posts === 1 && box(app) === "Add a retry"); // it did not get through, and is still a step by itself
  expect(app.shows("id:act-hint")).toBe(true);
  await app.press("id:act-cancel");
  await app.waitUntil(() => box(app) === WORDS);
  expect(app.shows("id:act-hint")).toBe(false);
  await app.press("id:act-e3");
  await app.waitFor("id:act-hint");
  await app.press("id:task-send");
  await app.waitUntil(() => s.posts === 2 && box(app) === WORDS);
  expect(app.shows("id:act-hint")).toBe(false);
  expect(s.stored.map((m) => [m.text, m.act])).toEqual([["Add a retry", true]]);
});

test("a step and other words never join in a box, with what is attached to each", () => {
  const drafts = createDrafts(() => ({ list: signal<string[]>([]) })), files = drafts.files("k");
  const now = () => [drafts.of("k")?.text ?? "", !!drafts.of("k")?.act, files.list()];
  const failed = (text: string, act: boolean, f: string[] = []) => drafts.giveBack("k", { id: text, text, act, files: f });
  const sent = () => { files.list.set([]); drafts.set("k", ""); };
  drafts.set("k", "Words");
  files.list.set(["a.png"]);
  drafts.step("k", "Step");
  drafts.step("k", "Step"); // pressed twice
  expect(now()).toEqual(["Step", true, []]);
  failed("Earlier words", false, ["b.png"]); // sent before the step was pressed
  expect(now()).toEqual(["Step", true, []]);
  sent();
  expect(now()).toEqual(["Earlier words\nWords", false, ["b.png", "a.png"]]);
  failed("Step", true);
  expect(now()).toEqual(["Step", true, []]);
  drafts.step("k", "Next step"); // what is written by then is not lost either
  sent();
  sent();
  expect(now()).toEqual(["Earlier words\nWords", false, ["b.png", "a.png"]]);
  sent();
  expect(now()).toEqual(["", false, []]);
  files.list.set(["c.png"]); // a file without a word
  drafts.step("k", "Step");
  drafts.set("k", " ");
  drafts.set("k", "");
  expect(now()).toEqual(["", false, ["c.png"]]);
});

// a task has the last five of its runs only, so that a sixth does not make them more
for (const [name, before] of [["", [first]], [" after many runs", Array.from({ length: 5 }, (_, i) => ({ ...first, ts: at(i - 60), summary: `Waiting for your word ${i}` }))]] as const) test(`a task that ends${name} while its page is open shows the last run's result, not an earlier one's`, async () => {
  const { app, s } = await start(undefined, { clock: {} }, { ...task, runs: before });
  await app.waitFor("id:task-decisions");
  expect(app.shows("id:task-result")).toBe(false); // it runs: no result yet
  s.now = { ...task, state: "failed", finished: at(-1), updated: at(-1), runs: [...before, last].slice(-5) };
  await app.clock!.fastForward(121_000); // no socket in a test: the status is read every two minutes instead
  await app.waitFor("id:task-result");
  await app.waitFor("id:task-result >> text:/no access/");
  expect(app.shows("id:task-result >> text:/Waiting for your word/")).toBe(false);
});
