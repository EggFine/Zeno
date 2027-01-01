// The owner's messages in the daemon (cli.ts `ownerChat`): each is handled with its own words and place, whatever else is being
// handled beside it. The writes are the real ones; the models are stand-ins.
import { afterEach, beforeAll, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import type { Model } from "../src/brain";
import { ownerChat } from "../src/cli";
import { P, list, readDoc, writeDoc } from "../src/core";
import type { Talk } from "../src/discuss";
import { applyOp, setApplyOp } from "../src/server";

beforeAll(() => { for (const d of ["journal", "tasks/inbox"]) mkdirSync(P(d), { recursive: true }); });
afterEach(() => { for (const d of ["inbox", "active", "done"]) for (const f of list(P("tasks", d))) rmSync(f, { force: true }); });
const inbox = () => list(P("tasks", "inbox")).map((f) => readDoc(f));
const turn = (tool: string, args: object) => JSON.stringify({ calls: [{ tool, args }], reply: "" });
const until = async (ok: () => boolean) => { for (let i = 0; i < 400 && !ok(); i++) await Bun.sleep(5); expect(ok()).toBe(true); };
/** A chat brain that answers by the message it was sent; what it holds back is let go with `free`. */
const brain = (answer: (message: string) => string | Promise<string>): Model => ({ open: async () => ({ send: async (t) => (/→ (ok|\{|ERROR)/.test(t) ? '{"calls":[],"reply":""}' : answer(t)), close: () => {} }) });
const held = () => { let free = () => {}; const wait = new Promise<void>((ok) => { free = ok; }); return { wait, free: () => free() }; };
const LONG = `Why does the nightly import skip rows with an empty city column, ${"and what else does it skip, ".repeat(4)}and since when?\nThe second line matters too.`;

test("a question no model could discuss becomes work whole, with its own words, while another message is in the brain", async () => {
  const no = held(), other = held();
  let busy = false;
  const chat = ownerChat({}, "pc", { startSoon: () => {}, discuss: async () => { await no.wait; throw new Error("quota"); },
    model: brain(async (t) => { if (t.includes("nightly import")) return turn("start_discussion", { question: "why?" }); busy = true; await other.wait; return '{"calls":[],"reply":"Hi"}'; }) });
  await chat.onMessage(LONG, { id: "q1" });
  const second = chat.onMessage("Say hi to the team", { id: "q2" });
  await until(() => busy);
  no.free(); await Bun.sleep(20); other.free();
  await second;
  await until(() => inbox().length === 1);
  const { meta, body } = inbox()[0]!;
  expect(meta.source).toBe("owner@chat");
  expect(body).toContain("> The second line matters too.");
  expect(body.split("and since when?").length).toBe(2);
  expect(body).not.toContain("MCP");
});

test("the same on a task's page goes to that task, whole", async () => {
  writeDoc(P("tasks", "active", "T-9801.md"), { id: "T-9801", title: "Import", agent: "dev", claimed_by: "other" }, "> Import the rows\n");
  let asked = 0; // the page's own verdict is "work", and the brain then opens a discussion after all
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain(() => turn("start_discussion", { question: "why?" })),
    discuss: async (): Promise<Talk> => { if (asked++) throw new Error("quota"); return { mode: "work", text: "" }; } });
  await chat.onMessage(LONG, { id: "p1", reply: "T-9801", thread: true });
  await until(() => readDoc(P("tasks", "active", "T-9801.md")).body.includes("> The second line matters too."));
  expect(inbox()).toEqual([]);
});

test("a write over MCP beside a page's message makes its own task, and the page's message arrives once", async () => {
  writeDoc(P("tasks", "active", "T-9802.md"), { id: "T-9802", title: "Import", agent: "dev", claimed_by: "other" }, "> Import the rows\n");
  const inBrain = held(), go = held();
  const chat = ownerChat({}, "pc", { startSoon: () => {}, discuss: async () => ({ mode: "work", text: "" }),
    model: brain(async () => { inBrain.free(); await go.wait; return turn("create_task", { title: "Use the new column" }); }) });
  const page = chat.onMessage("Use the new column", { id: "p2", reply: "T-9802", thread: true });
  await inBrain.wait;
  expect(await chat.onOp({ tool: "create_task", title: "Write the changelog" })).toMatchObject({ ok: true });
  go.free();
  await page;
  expect(inbox().map((t) => [t.meta.title, t.meta.source])).toEqual([["Write the changelog", "owner@mcp"]]);
  expect(readDoc(P("tasks", "active", "T-9802.md")).body.split("> Use the new column").length).toBe(2);
});

test("making one changes nothing for the rest of the process until the daemon has it listen", async () => {
  setApplyOp(async () => "the one before");
  try {
    ownerChat({}, "pc", { model: brain(() => "") });
    expect(await applyOp({ tool: "list_tasks" })).toBe("the one before");
  } finally { setApplyOp(async () => null); }
});
