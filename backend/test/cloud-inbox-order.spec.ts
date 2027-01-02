// What the owner does in the app reaches this machine one item after another. The chat thinks for a while: what comes behind
// a message does not wait for its answer, and the messages themselves are still answered one by one, in order, each once.
import { beforeEach, expect, onTestFinished, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Model } from "../src/brain";
import { closeTask, handleReplies, ownerChat } from "../src/cli";
import { startCloudBridge } from "../src/cloud";
import { HOME_DIR, P, inflight, list, readDoc, writeDoc } from "../src/core";
import { ackInbound, feed, holdChat, onAnswer, pendingInbound, setCancelTask, setOwnerTask } from "../src/server";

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
  onTestFinished(() => { media.free(); holdChat(false); onAnswer(() => {}); void server.stop(true); ackInbound(pendingInbound().length); }); // shared with the other files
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
  onAnswer(() => void handleReplies({}, "pc"));
  return { prompts, free: first.free, over: () => until(() => inflight.size === 0) };
}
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

test("a message that waits for its turn is answered after a restart, once, and a stop waits for the turn that runs", async () => {
  const { press, say, start, media } = await cloud(), { prompts, free, over } = chat(), file = () => JSON.parse(readFileSync(join(HOME_DIR, "cloud-inbox.json"), "utf8"));
  media.free();
  const m1 = say("What is new?");
  await until(() => prompts.length > 0);
  const m2 = say("Write the changelog", { attachments: ["/media/a.txt"], channel: "news" });
  const m3 = say("And the release notes");
  press({ type: "cancel", id: "T-0005" });
  await until(() => file().after === 4);
  // all a daemon that is killed now leaves behind; the fields of the version before this one are as they were
  expect(file()).toMatchObject({ after: 4, waiting: [{ settled: ["T-0005"], event: { id: m2, text: "Write the changelog", attachments: ["/media/a.txt"], channel: "news" } }, { event: { id: m3 } }] });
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

test("an answer pressed after a message stands, whatever the chat makes of that message", async () => {
  card(2);
  const { say } = await cloud(), { prompts, free, over } = chat(act("answer_decision", { id: "D-0002", answer: "A" }), () => '{"calls":[],"reply":"You chose 90 since."}');
  const m1 = say("The first port is fine");
  await until(() => prompts.length > 0);
  say("D-0002 B", { ref: "D-0002" });
  await until(() => !list(P("decisions", "open")).some((f) => f.includes("D-0002")));
  free();
  await until(() => answersTo(m1).length > 0);
  await over();
  expect(prompts[1]).toContain("the owner has answered D-0002 in the app; leave it");
  expect([answerOf(2), answersTo(m1)]).toEqual(["B", ["You chose 90 since."]]);
});

for (const done of [true, false]) test(`a task ${done ? "marked done" : "cancelled"} after a message about it stays closed`, async () => {
  const id = done ? "T-0003" : "T-0004", open = () => ["inbox", "waiting", "active"].flatMap((d) => list(P("tasks", d))).map((f) => readDoc(f).meta).filter((t) => t.id === id || t.source === "owner@chat");
  writeDoc(P("tasks", "waiting", `${id}.md`), { id, title: "Import", agent: "dev" }, "> Import the rows\n");
  const { press, say } = await cloud(), { prompts, free, over } = chat(act("amend_task", { id, text: "Cover the docs too" }), () => '{"calls":[],"reply":""}');
  const m1 = say("Cover the docs too");
  await until(() => prompts.length > 0);
  press({ type: "cancel", id, done });
  await until(() => !open().length);
  free();
  await until(() => answersTo(m1).length > 0);
  await over();
  expect(open()).toEqual([]); // not reopened, and no new task for it although the model said nothing
  expect(answersTo(m1)).toEqual([expect.stringContaining(id)]);
});
