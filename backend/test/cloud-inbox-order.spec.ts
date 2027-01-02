// What the owner does in the app reaches this machine one item after another. The chat thinks for a while: what comes behind
// a message does not wait for its answer, and the messages themselves are still answered one by one, in order, each once.
import { beforeEach, expect, onTestFinished, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Model } from "../src/brain";
import { closeTask, handleReplies, ownerChat } from "../src/cli";
import { startCloudBridge } from "../src/cloud";
import { HOME_DIR, P, inflight, list, readDoc, writeDoc } from "../src/core";
import { resetPrCacheForTest, setPrRunners } from "../src/prs";
import { ackInbound, feed, holdChat, onAnswer, pendingInbound, setApplyOp, setCancelTask, setOwnerTask } from "../src/server";

beforeEach(() => { for (const d of [P("agents"), P("journal"), P("tasks", "inbox"), HOME_DIR]) mkdirSync(d, { recursive: true }); });
const until = async (ok: () => boolean) => { for (const end = Date.now() + 40_000; !ok() && Date.now() < end; ) await Bun.sleep(10); expect(ok()).toBe(true); };
const held = () => { let free = () => {}; const wait = new Promise<void>((ok) => { free = ok; }); return { wait, free: () => free() }; };

/** The owner's Worker, with the daemon connected to it. */
async function cloud() {
  const inbox: { seq: number }[] = [], sockets: Bun.ServerWebSocket<unknown>[] = [], media = held();
  const server = Bun.serve({
    port: 0,
    async fetch(req, s) {
      const u = new URL(req.url);
      if (u.pathname === "/api/host/stream") return s.upgrade(req, { data: undefined }) ? undefined : new Response("", { status: 400 });
      if (u.pathname === "/api/host/inbox") return Response.json({ items: inbox.filter((it) => it.seq > Number(u.searchParams.get("after"))) });
      if (u.pathname.startsWith("/media/")) { await media.wait; return new Response("a file"); }
      return Response.json({ ok: true, watchers: 0 });
    },
    websocket: { open: (ws) => void sockets.push(ws), message() {} },
  });
  const press = (item: object) => { inbox.push({ seq: inbox.length + 1, ...item }); for (const ws of sockets) ws.send('{"type":"inbox"}'); };
  const say = (text: string, more: object = {}) => { const id = crypto.randomUUID(); press({ type: "message", event: { id, ts: new Date().toISOString(), from: "owner", kind: "owner", text, ...more } }); return id; };
  const start = async () => {
    const n = sockets.length;
    startCloudBridge({ cloud: { url: `http://127.0.0.1:${server.port}`, poll_seconds: 600 }, server: { token: "t" } } as any);
    await until(() => sockets.length > n);
  };
  onTestFinished(() => { media.free(); holdChat(false); onAnswer(() => {}); setApplyOp(async () => null); void server.stop(true); ackInbound(pendingInbound().length); }); // shared with the other files
  await start();
  return { press, say, start, media };
}
/** The real chat with a stand-in for the model: `turns` has its answers, the first one given once `free` is called. */
function chat(...turns: ((prompt: string) => string)[]) {
  const first = held(), prompts: string[] = [];
  onTestFinished(first.free);
  const model: Model = { open: async () => ({ close: () => {}, send: async (prompt) => {
    prompts.push(prompt);
    const n = prompts.length;
    if (n === 1) await first.wait;
    return turns[n - 1]?.(prompt) ?? '{"calls":[],"reply":"Done."}';
  } }) };
  const c = ownerChat({}, "pc", { startSoon: () => {}, model });
  setOwnerTask(c.onMessage);
  setCancelTask((id, done) => closeTask("pc", id, done));
  setApplyOp(c.onOp);
  onAnswer(() => void handleReplies({}, "pc"));
  return { prompts, free: first.free, over: () => until(() => inflight.size === 0) };
}
/** What the daemon has written down for the next one. */
const file = () => JSON.parse(readFileSync(join(HOME_DIR, "cloud-inbox.json"), "utf8"));
const act = (tool: string, args: object) => () => JSON.stringify({ calls: [{ tool, args }], reply: "" });
const answersTo = (id: string) => feed("", 5000).filter((e) => e.answers === id).map((e) => e.text);
const card = (n: number) => {
  writeDoc(P("decisions", "open", `D-000${n}.md`), { id: `D-000${n}`, task: `T-000${n}`, question: "Which port?", options: "A: 80 | B: 90" }, "ctx");
  writeDoc(P("tasks", "blocked", `T-000${n}.md`), { id: `T-000${n}`, title: "Port", agent: "dev", decision: `D-000${n}` }, "> Pick a port\n");
};
const answerOf = (n: number) => readDoc(P("decisions", "closed", `D-000${n}.md`)).meta.answer;

test("a cancel and an answer on a card count while the chat is still thinking", async () => {
  const { press, say } = await cloud(), thinking = held(), asked: string[] = [], canceled: string[] = [];
  setOwnerTask(async (text) => { asked.push(text); await thinking.wait; });
  setCancelTask(async (id) => { canceled.push(id); return ""; });
  say("Is the seventh pull request safe to merge?");
  await until(() => asked.length > 0);
  press({ type: "cancel", id: "T-0007" });
  say("D-0009 A");
  say("And the eighth?");
  await until(() => canceled.length > 0 && pendingInbound().length > 0);
  expect(canceled).toEqual(["T-0007"]);
  expect(pendingInbound().map((r) => [r.id, r.answer])).toEqual([["D-0009", "A"]]);
  expect(asked).toEqual(["Is the seventh pull request safe to merge?"]);
  thinking.free();
  await until(() => asked.length > 1);
  expect(asked[1]).toBe("And the eighth?");
});

test("what comes behind a refresh of the pull requests does not wait for GitHub, and keeps its order", async () => {
  const { press, say } = await cloud(), github = held(), heard: string[] = [];
  onTestFinished(() => { github.free(); setPrRunners({}); resetPrCacheForTest(); });
  resetPrCacheForTest();
  let reads = 0;
  setPrRunners({ gh: async () => { reads++; await github.wait; return { code: 1, out: "", err: "HTTP 502" }; } });
  setOwnerTask(async (text) => { heard.push(text); });
  setCancelTask(async (id) => { heard.push(id); return ""; });
  press({ type: "pr_refresh", force: true, repo: "acme/web" });
  await until(() => reads === 1);
  press({ type: "cancel", id: "T-0007" });
  say("Is it safe to merge?");
  press({ type: "pr_refresh", force: true, repo: "acme/web" });
  press({ type: "cancel", id: "T-0008" });
  await until(() => heard.length === 3);
  expect(heard).toEqual(["T-0007", "Is it safe to merge?", "T-0008"]);
  expect(file().after).toBe(5);
  expect(reads).toBe(1);
}, 60_000);

test("a message that waits for its turn is answered after a restart, once, and a stop waits for the turn that runs", async () => {
  const { press, say, start, media } = await cloud(), { prompts, free, over } = chat();
  media.free();
  const m1 = say("What is new?");
  await until(() => prompts.length > 0);
  const m2 = say("Write the changelog", { attachments: ["/media/a.txt"], channel: "news" });
  const m3 = say("And the release notes");
  press({ type: "cancel", id: "T-0005" });
  await until(() => file().after === 4);
  // all a daemon that is killed now leaves behind; the fields of the version before this one are as they were
  expect(file()).toMatchObject({ after: 4, waiting: [{ begun: true, event: { id: m1 } }, { settled: ["T-0005"], event: { id: m2, text: "Write the changelog", attachments: ["/media/a.txt"], channel: "news" } }, { event: { id: m3 } }] });
  expect(file().seen.slice(-3)).toEqual([m1, m2, m3]);
  expect(inflight.size).toBe(1);

  holdChat(); free(); await over(); // cli.ts `drainAndExit`
  await Bun.sleep(50);
  expect([prompts.length, answersTo(m1), file().waiting.length]).toEqual([1, ["Done."], 2]);
  holdChat(false);

  const next = await restarted(start);
  expect(next.map((p) => p.split("message:\n").at(-1)!.split("\n")[0])).toEqual(["Write the changelog", "And the release notes"]);
  expect([file().waiting, file().after]).toEqual([[], 4]);
  await start(); await Bun.sleep(100);
  expect(next.length).toBe(2);
});
async function restarted(start: () => Promise<void>) {
  const { prompts, free, over } = chat();
  free();
  await start();
  await until(() => prompts.length > 1);
  await over();
  return prompts;
}

test("a message with a file is heard before the reply to a task that comes after it", async () => {
  const { say, media } = await cloud(), asked: string[] = [];
  setOwnerTask(async (text) => { asked.push(text.split("\n")[0]!); });
  say("Here is the new logo", { attachments: ["/media/logo.txt"] });
  say("Use it here", { ref: "T-0007" });
  await Bun.sleep(200);
  expect(asked).toEqual([]);
  media.free();
  await until(() => asked.length > 1);
  expect(asked).toEqual(["Here is the new logo", "Use it here"]);
});

test("the message after one that answered a card may change that answer", async () => {
  card(1);
  const { say } = await cloud(), { prompts, free, over } = chat(act("answer_decision", { id: "D-0001", answer: "A" }));
  say("The first port is fine");
  await until(() => prompts.length > 0);
  say("No wait, the other one");
  await until(() => feed("", 5000).some((e) => e.text === "No wait, the other one"));
  free();
  await until(() => prompts.length > 1);
  expect(prompts[1]).toContain("The owner answered D-0001 a few minutes ago");
  await over();
});

/** The owner writes `words`, presses something while the chat thinks, and then the chat does `turns`. What they hear of the message. */
async function pressedAfter(words: string, pressed: object | string, ...turns: (() => string)[]) {
  const { press, say } = await cloud(), { prompts, free, over } = chat(...turns), id = say(words);
  await until(() => prompts.length > 0);
  if (typeof pressed === "string") say(pressed, { ref: pressed.split(" ")[0] }); else press(pressed);
  await until(() => file().after === 2 && !pendingInbound().length);
  await handleReplies({}, "pc");
  free();
  await over();
  await handleReplies({}, "pc");
  return { prompts, heard: answersTo(id) };
}
const silent = () => '{"calls":[],"reply":""}';
const task = (id: string, more: object = {}, dir = "waiting") => writeDoc(P("tasks", dir, `${id}.md`), { id, title: "Import", agent: "dev", ...more }, "> Import the rows\n");
/** Where a task is, and its details. */
const state = (id: string) => { const dir = ["inbox", "active", "waiting", "blocked", "done", "rejected"].find((d) => list(P("tasks", d)).some((f) => f.endsWith(`${id}.md`)))!; return { ...readDoc(P("tasks", dir, `${id}.md`)).meta, dir } as Record<string, string> & { dir: string }; };
const made = () => list(P("tasks", "inbox")).map((f) => readDoc(f)).filter((t) => t.meta.source === "owner@chat");

test("an answer pressed after a message stands, whatever the chat makes of that message", async () => {
  card(2);
  const { prompts, heard } = await pressedAfter("The first port is fine", "D-0002 B", act("answer_decision", { id: "D-0002", answer: "A" }), () => '{"calls":[],"reply":"You chose 90 since."}');
  expect(prompts[1]).toContain("the owner has answered or closed D-0002 in the app, and that stands; leave it");
  expect([answerOf(2), heard]).toEqual(["B", ["You chose 90 since."]]);
});

for (const [name, id, pressed, dir] of [["marked done", "T-0003", { type: "cancel", done: true }, "done"], ["cancelled", "T-0004", { type: "cancel" }, "rejected"],
  ["paused", "T-0006", { type: "op", op: { tool: "control_task", id: "T-0006", action: "pause" } }, "waiting"]] as const)
  test(`a task ${name} after a message about it stays so`, async () => {
    task(id, {}, "inbox");
    const { heard } = await pressedAfter("Cover the docs too", { id, ...pressed }, act("amend_task", { id, text: "Cover the docs too" }), silent);
    expect(state(id).dir).toBe(dir);
    expect(made()).toEqual([]); // and no new task for it, although the model said nothing
    expect(heard).toEqual([expect.stringContaining(id)]);
  });

test("a task closed after a message takes its sub-tasks and its cards along", async () => {
  card(7);
  task("T-0008");
  writeDoc(P("tasks", "blocked", "T-0007.md"), { ...state("T-0007"), dir: undefined, children: "T-0008" }, "> Pick a port\n");
  await pressedAfter("The first port is fine, and cover the docs", { type: "cancel", id: "T-0007", done: true },
    () => JSON.stringify({ calls: [{ tool: "answer_decision", args: { id: "D-0007", answer: "A" } }, { tool: "amend_task", args: { id: "T-0008", text: "Cover the docs" } }], reply: "" }), silent);
  expect([state("T-0007").dir, state("T-0008").dir]).toEqual(["done", "done"]);
  expect(answerOf(7)).not.toBe("A");
});

test("a priority and a member chosen after a message stay, and the task still takes the message", async () => {
  task("T-0011");
  for (const name of ["dev", "writer"]) { mkdirSync(P("agents", name), { recursive: true }); writeDoc(P("agents", name, "profile.md"), { name }, "x"); }
  const op = (o: object) => ({ type: "op", op: { id: "T-0011", ...o } });
  await pressedAfter("It matters, and cover the docs", op({ tool: "set_priority", priority: "low" }), act("set_priority", { id: "T-0011", priority: "high" }), silent);
  expect(state("T-0011").priority).toBe("low");
  await pressedAfter("Let dev do it", op({ tool: "reassign_task", agent: "writer" }), act("reassign_task", { id: "T-0011", agent: "dev" }), silent);
  expect(state("T-0011").agent).toBe("writer");
  await pressedAfter("Cover the docs", op({ tool: "set_priority", priority: "high" }), act("amend_task", { id: "T-0011", text: "Cover the docs" }));
  const { dir, priority } = state("T-0011");
  expect([priority, readDoc(P("tasks", dir, "T-0011.md")).body.includes("Cover the docs")]).toEqual(["high", true]);
});

test("a message for which the chat only looked up a task that was closed since still becomes work", async () => {
  task("T-0012");
  const look = act("get_task", { id: "T-0012" });
  await pressedAfter("Write the release notes as in the import", { type: "cancel", id: "T-0012" }, look, look, look, look, look, look);
  expect(made().map((t) => t.body.includes("Write the release notes as in the import"))).toEqual([true]);
  rmSync(list(P("tasks", "inbox"))[0]!);
});

test("what is pressed after a message on a task's page stands as well", async () => {
  task("T-0021", {}, "inbox");
  const { press, say } = await cloud(), { prompts, free, over } = chat(act("amend_task", { id: "T-0021", text: "Cover the docs too" }), silent, silent);
  const id = say("Please cover the docs too", { ref: "T-0021", thread: true });
  await until(() => prompts.length > 0);
  press({ type: "cancel", id: "T-0021", done: true });
  await until(() => state("T-0021").dir === "done");
  free(); await over();
  expect(state("T-0021").dir).toBe("done");
  expect(feed("", 5000).filter((e) => e.re === id).map((e) => e.text)).toEqual([expect.stringContaining("T-0021")]); // said once, without an "On it."
});

test("a message whose turn a crash cut off is named to the owner, once, and not handled again", async () => {
  const { say, start } = await cloud(), { prompts } = chat(), failed = (id: string) => feed("", 5000).filter((e) => e.failed && e.re === id);
  const id = say("Publish the release", { channel: "news" });
  await until(() => prompts.length > 0);
  await start(); // the next daemon, while this one will never finish
  await until(() => failed(id).length > 0);
  expect(failed(id)[0]).toMatchObject({ channel: "news", assistant: true });
  await start(); await Bun.sleep(100);
  expect([failed(id).length, prompts.length, file().waiting]).toEqual([1, 1, []]);
});

test("while the daemon leaves, a message is kept for the next one, with what is pressed after it", async () => {
  task("T-0013");
  const { press, say } = await cloud(), { prompts } = chat();
  holdChat();
  say("Cover the docs in the import");
  say("And this page?", { ref: "T-0013", thread: true });
  await until(() => file().after === 2);
  await Bun.sleep(50);
  press({ type: "cancel", id: "T-0013" });
  await until(() => file().after === 3);
  expect(prompts).toEqual([]);
  expect(file().waiting).toMatchObject([{ settled: ["T-0013"], event: { text: "Cover the docs in the import" } }, { event: { text: "And this page?", thread: true } }]);
  expect(file().waiting.some((m: { begun?: boolean }) => m.begun)).toBe(false);
});
