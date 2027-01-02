// The owner's messages in the daemon (cli.ts `ownerChat`): each is handled with its own words and place, whatever else is being
// handled beside it. The writes are the real ones; the models are stand-ins.
import { afterEach, beforeAll, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import type { Model } from "../src/brain";
import { awaitingReply } from "../../src/state/discuss";
import { closeTask, handleReplies, ownerChat } from "../src/cli";
import { P, list, readDoc, writeDoc } from "../src/core";
import type { Talk } from "../src/discuss";
import { answerFromChat, appendEvent, applyOp, feed, ownerCancels, ownerSaid, setApplyOp, setCancelTask, setOwnerTask } from "../src/server";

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

/** What the main chat shows for the message `id`. */
const answersTo = (id: string) => feed("", 5000).filter((e) => e.answers === id).map((e) => e.task ? `card ${e.task.title}` : e.text);
/** Whether the app shows that an answer to it is coming: by the events the daemon really writes. */
const waits = (id: string) => awaitingReply(feed("", 5000).filter((e) => !e.thread) as Parameters<typeof awaitingReply>[0], Date.now())?.event.id === id;

test("whatever comes of a message in the main chat names that message, so the app knows when its answer is there", async () => {
  writeDoc(P("tasks", "active", "T-9803.md"), { id: "T-9803", title: "Import", agent: "dev", claimed_by: "other" }, "> Import the rows\n");
  const turns: Record<string, string> = {
    "How many are left?": '{"calls":[],"reply":"Three."}',
    "Sort them by city": turn("create_task", { title: "Sort by city" }),
    "Skip empty rows too": turn("amend_task", { id: "T-9803", text: "Skip empty rows too" }),
    "Broken": "no json at all",
    "ok": '{"calls":[],"reply":""}',
  };
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain((t) => Object.entries(turns).find(([k]) => t.endsWith(`message:\n${k}`))?.[1] ?? "no json at all") });
  for (const [i, text] of Object.keys(turns).entries()) await chat.onMessage(text, { id: `re-${i}` });
  expect(answersTo("re-0")).toEqual(["Three."]);
  expect(answersTo("re-1")).toEqual(["card Sort by city"]);
  expect(answersTo("re-2")).toEqual([expect.stringMatching(/^(On it\.|收到，这就处理。)$/)]); // the work it changed says nothing by itself
  expect(feed("", 5000).find((e) => e.answers === "re-2")?.ref).toBe("T-9803");
  expect(answersTo("re-3").length).toBe(2); // the task it became, and that no model read it
  expect(answersTo("re-4")).toEqual([]); // the app does not wait for an answer to "ok"
});

test("a task takes the end of a long conversation along, the assistant all of it", async () => {
  for (let i = 0; i < 12; i++) appendEvent({ from: "owner", kind: "owner", text: `point ${i}: ${"z".repeat(1000)}` });
  let seen = "";
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain((t) => { seen ||= t; return turn("create_task", { title: "All points" }); }) });
  const ev = appendEvent({ from: "owner", kind: "owner", text: "Do all of that" });
  await chat.onMessage("Do all of that", { id: ev.id });
  expect([seen.includes("point 0: "), seen.includes("point 11: "), seen.split("Do all of that").length]).toEqual([true, true, 2]);
  const { body } = inbox()[0]!;
  expect([body.includes("point 11: "), body.includes("point 0: ")]).toEqual([true, false]);
  expect(body.length).toBeLessThan(10_000);
});

test("a card answered in words: one line says what came of it, as the answer to those words", async () => {
  for (const d of ["decisions/open", "decisions/closed", "tasks/blocked"]) mkdirSync(P(d), { recursive: true });
  const card = (n: number, task = true) => {
    writeDoc(P("decisions", "open", `D-980${n}.md`), { id: `D-980${n}`, task: `T-981${n}`, question: "Which port?", options: "A: 80 | B: 90", held: "yes" }, "ctx");
    if (task) writeDoc(P("tasks", "blocked", `T-981${n}.md`), { id: `T-981${n}`, title: "Port", agent: "dev", decision: `D-980${n}` }, "> Pick a port\n");
  };
  for (const n of [1, 2, 3, 4]) card(n);
  const turns: Record<string, string> = {
    "the first one is fine": turn("answer_decision", { id: "D-9801", answer: "A" }),
    "let it be": turn("answer_decision", { id: "D-9802", answer: "忽略" }),
    "use the other port": turn("amend_task", { id: "T-9813", text: "use the other port" }), // it waits on a card: these words answer it
    "the first one, as I said": turn("answer_decision", { id: "D-9804", answer: "A" }),
  };
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain((t) => Object.entries(turns).find(([k]) => t.endsWith(`message:\n${k}`))![1]) });
  for (const [i, text] of Object.keys(turns).entries()) {
    const { id } = appendEvent({ from: "owner", kind: "owner", text });
    expect(waits(id)).toBe(true);
    await chat.onMessage(text, { id });
    expect(answersTo(id)).toEqual([]); // nothing is said twice
    expect(waits(id)).toBe(true);
    if (i === 3) { // settled from the phone a moment before
      rmSync(P("decisions", "open", "D-9804.md"));
      writeDoc(P("decisions", "closed", "D-9804.md"), { id: "D-9804", task: "T-9814", answer: "A" }, "ctx");
    }
    await handleReplies({}, "pc");
    expect(answersTo(id).length).toBe(1);
    expect(answersTo(id)[0]).toContain(`D-980${i + 1}`);
    expect(waits(id)).toBe(false);
  }
});

test("a card withdrawn meanwhile does not end the wait for an answer", async () => {
  const { tellWithdrawn } = await import("../src/decisions");
  const { id } = appendEvent({ from: "owner", kind: "owner", text: "How long will it take?" });
  await tellWithdrawn("D-9809", "done already", {});
  expect(waits(id)).toBe(true);
});

test("one message that makes a task and opens a discussion: the app waits for what the discussion says, in either order", async () => {
  const both = [{ tool: "create_task", args: { title: "Cache the list" } }, { tool: "start_discussion", args: { question: "Is a cache worth it?" } }];
  for (const [i, calls] of [both, [...both].reverse()].entries()) for (const reply of ["", "Let me look."]) {
    const thinking = held(), text = `Cache the list, and is a cache worth it? ${i}${reply}`;
    const chat = ownerChat({}, "pc", { startSoon: () => {}, discuss: async () => { await thinking.wait; return { mode: "reply", text: "Yes, by a second." }; }, model: brain(() => JSON.stringify({ calls: calls.map((c) => ({ ...c, args: { ...c.args, new_work: true } })), reply })) });
    const { id } = appendEvent({ from: "owner", kind: "owner", text });
    await chat.onMessage(text, { id });
    expect(answersTo(id)).toContain("card Cache the list");
    expect(waits(id)).toBe(true);
    // an app from before this drops the mark for any line with its `re`
    expect(feed("", 5000).filter((e) => e.re === id).map((e) => !!e.thinking)).toEqual([true]);
    thinking.free();
    await until(() => feed("", 5000).some((e) => e.re === id && !e.thinking));
    expect(waits(id)).toBe(false);
  }
});

test("words about a settled card whose task takes no more changes go on whole, once", async () => {
  mkdirSync(P("decisions/closed"), { recursive: true });
  writeDoc(P("decisions", "closed", "D-9821.md"), { id: "D-9821", task: "T-9821", answer: "B" }, "ctx"); // its task is gone
  const seen: string[] = [];
  const say = async (text: string, second: string, first = turn("answer_decision", { id: "D-9821", answer: "A" }), early = false) => {
    seen.length = 0;
    const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain((t) => { seen.push(t.split("message:\n").at(-1)!); return seen.length === 1 ? first : second; }) });
    setOwnerTask(chat.onMessage);
    const { id } = appendEvent({ from: "owner", kind: "owner", text });
    let over = false;
    const turned = chat.onMessage(text, { id }).finally(() => { over = true; });
    while (early && !over) { await handleReplies({}, "pc"); await Bun.sleep(0); } // the card's answer is taken up between the writes
    await turned;
    for (let i = 0; i < 4; i++) await handleReplies({}, "pc");
    return id;
  };
  const text = "take the first port after all, and keep the old host name";
  const id = await say(text, turn("create_task", { title: "Use the first port" }));
  expect(seen.length).toBe(2);
  expect(seen[1]).toStartWith(text);
  expect(inbox().map((t) => [t.meta.title, t.body.includes(`> ${text}`)])).toEqual([["Use the first port", true]]);
  expect(answersTo(id)).toEqual(["card Use the first port"]);
  // an assistant that takes it for the card's answer again is not asked for ever, and the owner hears that nothing came of it
  const stuck = await say("the first port, really", turn("answer_decision", { id: "D-9821", answer: "A" }));
  expect(seen.length).toBe(2);
  expect(answersTo(stuck)).toEqual([expect.stringMatching(/^(Nothing was changed|没有改动)/)]);
  // what else the first turn did is named, so that it is not ordered twice, and has its receipt
  const answer = { tool: "answer_decision", args: { id: "D-9821", answer: "A" } }, amend = { tool: "amend_task", args: { id: "T-9824", text: "skip empty rows" } };
  for (const [i, calls] of [[answer, amend], [amend, answer], [answer, amend]].entries()) {
    for (const f of list(P("tasks", "inbox"))) rmSync(f);
    writeDoc(P("tasks", "active", "T-9824.md"), { id: "T-9824", title: "Import", agent: "dev", claimed_by: "other" }, "> Import the rows\n");
    const both = `take the first port after all, and the import should skip empty rows ${i}`;
    const id = await say(both, turn("create_task", { title: "Use the first port" }), JSON.stringify({ calls, reply: "" }), i === 2);
    expect(seen.length).toBe(2);
    expect(seen[1]).toStartWith(both);
    expect(seen[1]).toContain('do not do it again: amend_task T-9824 "skip empty rows".)');
    expect(readDoc(P("tasks", "active", "T-9824.md")).body.split("skip empty rows").length).toBe(2);
    expect(inbox().map((t) => t.meta.title)).toEqual(["Use the first port"]);
    expect(answersTo(id)).toEqual([expect.stringMatching(/^(On it\.|收到，这就处理。)$/), "card Use the first port"]);
  }
});

test("words to a card that was answered meanwhile go on as they were written", async () => {
  writeDoc(P("decisions", "closed", "D-9822.md"), { id: "D-9822", task: "T-9822", answer: "B" }, "ctx");
  const seen: string[] = [], text = "port 90 is fine, but rename the host first";
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain((t) => { seen.push(t.split("message:\n").at(-1)!); return '{"calls":[],"reply":"Right."}'; }) });
  setOwnerTask(chat.onMessage);
  const { id } = appendEvent({ from: "owner", kind: "owner", text });
  answerFromChat("D-9822", "B, rename", false, { message: id });
  await handleReplies({}, "pc");
  expect(seen).toEqual([text]);
  expect(answersTo(id)).toEqual(["Right."]);
});

test("an answer handed in again after a restart is not called unchanged", async () => {
  writeDoc(P("decisions", "closed", "D-9823.md"), { id: "D-9823", task: "T-9823", answer: "A" }, "ctx"); // settled just before it
  const { id } = appendEvent({ from: "owner", kind: "owner", text: "the first" });
  answerFromChat("D-9823", "A", false, { message: id });
  await handleReplies({}, "pc");
  expect(answersTo(id)).toEqual([expect.stringMatching(/^D-9823 (is settled: |已经定为：)A$/)]);
});

test("what the owner pressed after a message stands also when the message goes through the chat again", async () => {
  writeDoc(P("decisions", "closed", "D-9825.md"), { id: "D-9825", task: "T-9825", answer: "B" }, "ctx"); // its task is gone: the answer comes back as a message
  writeDoc(P("tasks", "inbox", "T-9826.md"), { id: "T-9826", title: "Import", agent: "dev" }, "> Import the rows\n");
  const first = held(); let turns = 0;
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain(async () => {
    if (turns++) return turn("amend_task", { id: "T-9826", text: "skip empty rows" });
    await first.wait;
    return turn("answer_decision", { id: "D-9825", answer: "A" });
  }) });
  setCancelTask((id, done) => closeTask("pc", id, done)); setOwnerTask(chat.onMessage); // not chat.listen(): the other files share those hooks
  const text = "the first port after all, and the import should skip empty rows", { id } = appendEvent({ from: "owner", kind: "owner", text });
  const over = ownerSaid(text, undefined, { key: id });
  await until(() => turns === 1);
  await ownerCancels("T-9826", true);
  first.free(); await over;
  for (let i = 0; i < 3; i++) await handleReplies({}, "pc");
  expect(turns).toBe(2);
  expect(inbox()).toEqual([]);
  expect(answersTo(id).at(-1)).toContain("T-9826");
});

test("the same unclear pick in a second message is asked about again, not called settled", async () => {
  writeDoc(P("decisions", "open", "P-9827.md"), { id: "P-9827", items: "T-9827,T-9828" }, "1. docs\n2. tests");
  for (const n of [7, 8]) writeDoc(P("tasks", "proposed", `T-982${n}.md`), { id: `T-982${n}`, title: `t${n}`, agent: "dev" }, "x");
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain(() => turn("answer_decision", { id: "P-9827", answer: "all but 2" })) });
  setOwnerTask(chat.onMessage);
  for (const text of ["all but the second", "everything except the second one"]) {
    const { id } = appendEvent({ from: "owner", kind: "owner", text });
    await ownerSaid(text, undefined, { key: id, typed: true });
    for (let i = 0; i < 3; i++) await handleReplies({}, "pc");
    expect(answersTo(id).filter((t) => /is still open|还没定/.test(t))).toHaveLength(1);
  }
  rmSync(P("decisions", "open", "P-9827.md"));
});

test("a pick on a proposals card that was replaced meanwhile starts nothing, and the owner hears where to choose", async () => {
  const list_ = { kind: "proposals", items: "T-9841,T-9842", created: "2027-01-01T00:00:00Z" };
  writeDoc(P("decisions", "closed", "P-9841.md"), { id: "P-9841", ...list_, answer: "superseded (rebuilt)", answered_by: "system" }, "1. Tidy the docs\n2. Add a test\n");
  writeDoc(P("decisions", "open", "P-9842.md"), { id: "P-9842", ...list_ }, "1. Tidy the docs\n2. Add a test\n");
  writeDoc(P("tasks", "proposed", "T-9841.md"), { id: "T-9841", title: "Tidy the docs", agent: "lead" }, "body");
  try {
    await ownerSaid("P-9841 1", "P-9841", { key: "pick-1" });
    await handleReplies({}, "pc");
    expect(feed("", 1)[0]!.text).toMatch(/P-9841.*P-9842/);
    expect([inbox(), readDoc(P("tasks", "proposed", "T-9841.md")).meta.id]).toEqual([[], "T-9841"]);
    rmSync(P("decisions", "open", "P-9842.md"));
    await ownerSaid("P-9841 2", "P-9841", { key: "pick-2" });
    await handleReplies({}, "pc");
    expect(feed("", 1)[0]!.text).toMatch(/P-9841/);
    expect(feed("", 1)[0]!.text).not.toMatch(/P-9842/);
  } finally { for (const f of [P("decisions", "closed", "P-9841.md"), P("decisions", "open", "P-9842.md"), P("tasks", "proposed", "T-9841.md")]) rmSync(f, { force: true }); }
});

test("another letter over MCP changes the answer, or the owner hears that it is too late", async () => {
  const chat = ownerChat({}, "pc", { startSoon: () => {}, model: brain(() => { throw new Error("a letter alone is no message"); }) });
  const said = { id: "D-9843", task: "T-9843", agent: "lead", question: "Which colour?", options: "A: red | B: blue", answer: "A", answered_by: "owner(chat)" };
  writeDoc(P("decisions", "closed", "D-9843.md"), said, "## Answer\nA\n");
  writeDoc(P("tasks", "inbox", "T-9843.md"), { id: "T-9843", title: "Paint the button", agent: "lead", decision: "D-9843" }, "Paint it.\n\n## Decision D-9843\nA\n");
  await chat.onOp({ tool: "answer_decision", id: "D-9843", answer: "B" });
  await handleReplies({}, "pc");
  expect(inbox()[0]!.body).toMatch(/Owner correction to D-9843[^\n]*\nB\n/);
  rmSync(P("tasks", "inbox", "T-9843.md")); // its task is over and gone
  await chat.onOp({ tool: "answer_decision", id: "D-9843", answer: "A" });
  await handleReplies({}, "pc");
  expect(feed("", 1)[0]!.text).toMatch(/D-9843/);
  expect(readDoc(P("decisions", "closed", "D-9843.md")).meta.answer).toBe("B");
  rmSync(P("decisions", "closed", "D-9843.md"));
});
