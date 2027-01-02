// An owner's message always ends in something they see (server.ts `ownerSaid`), also while a codex run works beside it.
import { afterEach, beforeAll, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Model } from "../src/brain";
import { ownerChat } from "../src/cli";
import { type Cfg, DATA, P, readDoc, writeDoc } from "../src/core";
import { createDiscussions } from "../src/discuss";
import { appendEvent, feed, ownerSaid, recentChat, setOwnerTask, startServer } from "../src/server";

const FEED = join(DATA, "..", "feed");
/** What codex's Linux sandbox keeps in every folder it may write to, as long as the run works (codex-cli 0.180). */
const SANDBOX = [".agents", ".aws", ".codex", ".git"];
const T = "T-9850";
beforeAll(() => { for (const d of ["journal", "tasks/blocked"]) mkdirSync(P(d), { recursive: true }); writeDoc(P("tasks", "blocked", `${T}.md`), { id: T, title: "Plan", agent: "lead" }, "> Plan it\n"); });
afterEach(() => { for (const d of SANDBOX) rmSync(join(FEED, d), { recursive: true, force: true }); setOwnerTask(async () => {}); });
const silent: Model = { open: async () => ({ send: async () => '{"calls":[],"reply":"Hi"}', close: () => {} }) };
const to = (id: string) => feed("", 2000).filter((e) => e.re === id);

test("a question on a task and a chat message are answered while a codex run keeps its folders in the feed", async () => {
  appendEvent({ from: "lead@pc", kind: "notice", ref: T, text: "The plan is ready" });
  for (const d of SANDBOX) mkdirSync(join(FEED, d), { recursive: true });
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: silent, discuss: async () => ({ mode: "reply", text: "Yes, by two hours." }) });
  setOwnerTask(chat.onMessage);
  await ownerSaid("Can it be quicker?", T, { thread: true, key: "un-q1" });
  expect(to("un-q1").map((e) => [e.text, !!e.failed])).toEqual([["Yes, by two hours.", false]]);
  expect(readDoc(P("tasks", "blocked", `${T}.md`)).body).toContain("> Yes, by two hours.");
  await ownerSaid("Hello", undefined, { key: "un-q2" });
  expect(feed("", 1)[0]!.text).toBe("Hi");
  expect(recentChat("").some((l) => l.includes("The plan is ready"))).toBe(true);
});

test("a line cut short costs that one event, not the whole feed", () => {
  const before = appendEvent({ from: "hub", kind: "notice", text: "before" });
  appendFileSync(join(FEED, `${new Date().toLocaleDateString("sv-SE")}.jsonl`), '{"id":"cut","ts":"2027-\n');
  const after = appendEvent({ from: "hub", kind: "notice", text: "after" });
  expect(feed("", 2).map((e) => e.id)).toEqual([before.id, after.id]);
});

test("whatever fails on the way, the owner is told where they wrote it", async () => {
  setOwnerTask(async () => { throw new Error("disk full"); });
  await ownerSaid("Can it be quicker?", T, { thread: true, key: "un-f1" });
  expect(to("un-f1")).toMatchObject([{ from: "hub", failed: true, assistant: true, ref: T, thread: true }]);
  expect(to("un-f1")[0]!.text).not.toContain("disk full"); // the reason is for the log
  await ownerSaid("Hello", undefined, { key: "un-f2" });
  expect(to("un-f2")[0]).toMatchObject({ failed: true });
  expect(to("un-f2")[0]!.ref ?? to("un-f2")[0]!.thread).toBeUndefined(); // in the main chat
  // as does what goes wrong before anybody is asked, a file of the message for one
  await ownerSaid("See this", T, { thread: true, key: "un-f3", paths: ["media/1-a.png"], fetch: (() => { throw new Error("no"); }) as never });
  expect(to("un-f3")).toMatchObject([{ failed: true, ref: T }]);
});

test("the server takes the message and the page hears of the failure", async () => {
  const server = startServer({ server: { host: "127.0.0.1", port: 0, token: "test" } } as Cfg, async () => { throw new Error("no"); })!;
  try {
    for (const more of [{ reply_to: T, thread: true }, {}]) {
      const r = await fetch(`http://127.0.0.1:${server.port}/api/messages`, { method: "POST", headers: { authorization: "Bearer test", "content-type": "application/json" }, body: JSON.stringify({ text: "Why?", ...more }) });
      expect(r.status).toBe(200);
      const { id } = await r.json() as { id: string };
      for (let i = 0; i < 200 && !to(id).length; i++) await Bun.sleep(5);
      expect(to(id)).toMatchObject([{ failed: true, ...(more.thread ? { ref: T } : {}) }]);
    }
  } finally { server.stop(true); }
});

test("the same for a pull request's conversation and a question from the main chat", async () => {
  const broken = () => Promise.reject(new Error("no"));
  const talks = createDiscussions({ host: "pc", chat: broken, inOrder: (w) => w(), followUp: async () => "", newTask: async () => "T-1", unanswered: broken, think: broken, prFacts: async () => "" });
  const tid = await talks.onPr({ id: "acme/app#7", repo: "acme/app", title: "Fix", url: "https://github.com/acme/app/pull/7", note: "Why?", existing: T } as never);
  const told = () => feed("", 2000).filter((e) => e.failed && e.ref === tid);
  const n = told().length;
  for (let i = 0; i < 200 && told().length === n; i++) await Bun.sleep(5);
  expect(told().at(-1)).toMatchObject({ thread: true });
  await talks.inChat({ question: "Why?", task: T }, { text: "Why?", id: "un-c1" });
  for (let i = 0; i < 200 && !to("un-c1").some((e) => e.failed); i++) await Bun.sleep(5);
  expect(to("un-c1").filter((e) => !e.thinking)).toMatchObject([{ failed: true, ref: T }]);
});

test("an answer that could not be written down is still the answer, and a yes after a failure keeps the step it agrees to", async () => {
  const chats: string[] = [], file = P("tasks", "blocked", `${T}.md`), was = readFileSync(file);
  let broken = false;
  const talks = createDiscussions({ host: "pc", chat: async (t, said) => { if (broken) throw new Error("no"); chats.push(`${t} + ${said.added}`); }, inOrder: (w) => w(), followUp: async () => "", newTask: async () => "T-1", unanswered: async () => ({ note: "" }),
    think: async (_, t) => {
      if (/^ok/.test(t)) return { mode: "work", text: "" };
      rmSync(file); mkdirSync(file); // from here on the record cannot be written
      return { mode: "reply", text: "Split it.", proposal: "Split the PR in two" };
    }, prFacts: async () => "" });
  setOwnerTask((t, o) => talks.onTask(t, { ...o, reply: o.reply! }));
  try { await ownerSaid("Too big?", T, { thread: true, key: "un-k1" }); } finally { rmSync(file, { recursive: true }); writeFileSync(file, was); }
  expect(to("un-k1").map((e) => [e.text, !!e.failed])).toEqual([["Split it.", false]]);
  broken = true;
  await ownerSaid("ok, do it", T, { thread: true, key: "un-k2" });
  expect(to("un-k2").map((e) => !!e.failed)).toEqual([true]);
  broken = false;
  await ownerSaid("ok, do it", T, { thread: true, key: "un-k3" });
  expect(chats.at(-1)).toContain("Split the PR in two");
});
