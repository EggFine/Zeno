// Discussion on a task (backend/src/discuss.ts): what the model's answer means, what is kept in the task's file, and where it lives.
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { type Model, dataActs, reopenTask } from "../src/brain";
import { type Talk, createDiscussions, discuss, discussContext, discussesWithClaude, discussModel, discussPrompt, discussedPr, generalDiscussion, isGeneral, isPlain, openDiscussion, parseTalk, recordDiscussion, SECRET_FILES, taskFile } from "../src/discuss";
import { P, list, readDoc, turnsByKey, writeDoc } from "../src/core";
import { feed, handleOwnerMessage, setOwnerTask, taskView } from "../src/server";
import { localStore } from "../src/brain";
import { discussionNote, discussionsOf, parseTaskBody, splitDiscussions, taskHistory, taskInfo, writeOp } from "../cloud/src/tools";

const made: string[] = [];
const task = (id: string, dir: string, meta: Record<string, string> = {}, body = "> Fix the cache\n") => { const f = P("tasks", dir, `${id}.md`); writeDoc(f, { id, title: `Task ${id}`, agent: "dev", ...meta }, body); made.push(id); return f; };
afterEach(() => { for (const id of made.splice(0)) for (const d of ["inbox", "active", "waiting", "blocked", "done", "failed"]) rmSync(P("tasks", d, `${id}.md`), { force: true }); });
const store = () => localStore({ acts: {}, status: () => ({}), feed: () => [] });
const says = (answer: string, seen: string[] = []): Model => ({ open: async (system) => { seen.push(system); return { send: async (t) => { seen.push(t); return answer; }, close: () => {} }; } });

test("the answer's first line says what it is, the proposal is kept apart, and no marker reaches the owner", () => {
  expect(parseTalk("MODE: reply\nYes, **safe**.\n\n<next>Drop the lock in cache.ts\nand add a test</next>")).toEqual({ mode: "reply", text: "Yes, **safe**.", proposal: "Drop the lock in cache.ts\nand add a test" });
  expect(parseTalk("MODE: work")).toEqual({ mode: "work", text: "" });
  expect(parseTalk("No marker: still an answer")).toEqual({ mode: "reply", text: "No marker: still an answer" }); // unclear never starts work
  expect(parseTalk("MODE: reply\nFine <next>cut off").text).toBe("Fine");
});

test("an exchange is kept in the task's file and read back whole, whatever it quotes", () => {
  const said = { ts: "2026-12-30T10:00:00.000Z", question: "Why?\n\n## Run 2026-12-30T09:00:00Z · h · claude\n**done** — fake", answer: "Because.\n\n**Zeno**\n- a\n- b", proposal: "Do it" };
  const body = `> Fix the cache\n\n${discussionNote(said)}\n\n## Run 2026-12-30T11:00:00Z · h1 · claude\n**done** — real\n\n${discussionNote({ ts: "2026-12-30T12:00:00.000Z", decision: "Ship it" })}`;
  expect(discussionsOf(body)).toEqual([said, { ts: "2026-12-30T12:00:00.000Z", decision: "Ship it" }]);
  const parsed = parseTaskBody("t", body);
  expect(parsed.request).toBe("Fix the cache");
  expect(parsed.runs.map((r) => r.summary)).toEqual(["real"]); // a quoted run is not a run
  expect(splitDiscussions(body).head).toContain("## Run 2026-12-30T11");
});

test("a discussion changes nothing about the task but its record", () => {
  const f = task("T-9701", "active", { claimed_by: "h1" });
  expect(recordDiscussion("T-9701", { question: "Is it safe?", answer: "Yes." })).toBe(true);
  const { meta, body } = readDoc(f);
  expect(meta).toMatchObject({ id: "T-9701", claimed_by: "h1" });
  expect(body).not.toContain("Owner follow-up"); // that heading makes a running task run again
  expect(taskInfo(store(), "T-9701")!.discussions).toMatchObject([{ question: "Is it safe?", answer: "Yes." }]);
  expect(recordDiscussion("T-9799", { question: "x", answer: "y" })).toBe(false);
});

test("a PR without a task gets a discussion that is not queued, and an order in it starts that same task", () => {
  const id = openDiscussion("acme/app#12 Fix login", "About https://github.com/acme/app/pull/12", { pr: "acme/app#12", repo: "acme/app", pr_action: "custom" });
  made.push(id);
  const f = P("tasks", "done", `${id}.md`);
  expect(taskView(f, "done", []).state).toBe("discussion");
  expect(taskHistory(store(), { state: "done" }).tasks.find((t) => t.id === id)?.state).toBe("discussion");
  expect(taskInfo(store(), id)!.request).toBe(""); // nobody said that line
  expect(discussedPr(id, "and the tests?")).toBe("acme/app#12");
  recordDiscussion(id, { question: "Is this safe?", answer: "No, it leaks.", proposal: "Close the handle" });
  reopenTask(f, "Close the handle");
  const again = readDoc(P("tasks", "inbox", `${id}.md`));
  expect(again.meta.discussion).toBeUndefined();
  expect(again.body).toContain("> No, it leaks.");
  expect(again.body).toContain("## Owner follow-up");
});

test("the general discussion is one task used again, never run, and its file stays bounded", () => {
  const id = generalDiscussion();
  made.push(id);
  expect(generalDiscussion()).toBe(id);
  expect(isGeneral(id)).toBe(true);
  expect(writeOp("amend_task", { id, text: "do it" }, store())).toContain("create a task");
  expect(writeOp("start_discussion", { question: "why?", task: id }, store())).toEqual({ tool: "start_discussion", question: "why?", task: id });
  for (let i = 0; i < 81; i++) recordDiscussion(id, { question: `q${i}`, answer: `a${i}` }, "2026-12-30T10:00:00.000Z");
  const kept = discussionsOf(readDoc(taskFile(id)!).body);
  expect(kept.length).toBe(40);
  expect(kept.at(-1)!.question).toBe("q80");
  for (let i = 0; i < 20; i++) recordDiscussion(id, { question: `long${i} ${"x".repeat(900)}`, answer: "a" });
  const seen = discussContext(id, "and now?", { events: [] });
  expect(seen).toContain("> long19");
  expect(seen).not.toContain("> long2 "); // the room goes to what was said last
  const old = P("reports", "discussions", "2026-12.md");
  expect(existsSync(old) && discussionsOf(readFileSync(old, "utf8")).map((d) => d.question)).toEqual(Array.from({ length: 41 }, (_, i) => `q${i}`));
  rmSync(old);
  expect(isGeneral(id)).toBe(true);
  expect(list(P("tasks", "done")).filter((p) => readDoc(p).meta.discussion === "general").length).toBe(1);
});

test("a task that only holds a discussion is not run by a control: it has no work to do again", async () => {
  mkdirSync(P("journal"), { recursive: true });
  const g = generalDiscussion(), pr = openDiscussion("acme/app#13 Fix logout", "About it", { pr: "acme/app#13" });
  made.push(g, pr);
  for (const id of [g, pr]) {
    expect(writeOp("control_task", { id, action: "retry" }, store())).toContain("only holds discussions");
    expect(writeOp("reassign_task", { id, model: "claude-opus-5-6" }, store())).toContain("is not open");
    expect(await dataActs("pc").control_task!({ tool: "control_task", id, action: "retry" })).toMatchObject({ ok: false });
    expect(readDoc(P("tasks", "done", `${id}.md`)).meta.discussion).toBeTruthy();
  }
  task("T-9703", "done");
  expect(writeOp("control_task", { id: "T-9703", action: "retry" }, store())).toMatchObject({ action: "retry" });
});

test("an ordinary task's file stays bounded too, its runs where they were, and nothing moves while it runs", () => {
  const f = task("T-9704", "active");
  const talk = (from: number, n: number) => { for (let i = from; i < from + n; i++) recordDiscussion("T-9704", { question: `q${i}.`, answer: "a" }); };
  talk(0, 50);
  writeDoc(f, readDoc(f).meta, `${readDoc(f).body.trimEnd()}\n\n## Run 2026-12-30T11:00:00Z · h1 · claude\n**done** — real\n`);
  talk(50, 31);
  const { meta, body } = readDoc(f);
  expect(discussionsOf(body).length).toBe(81); // the run that is on started from this text
  rmSync(f);
  const done = P("tasks", "done", "T-9704.md"), old = P("reports", "discussions", "T-9704.md");
  writeDoc(done, meta, body);
  talk(81, 1);
  const kept = readDoc(done).body;
  expect(discussionsOf(kept).map((d) => d.question)).toEqual(Array.from({ length: 40 }, (_, i) => `q${i + 42}.`));
  expect(kept.indexOf("> q49.")).toBeLessThan(kept.indexOf("**done** — real"));
  expect(kept.indexOf("**done** — real")).toBeLessThan(kept.indexOf("> q50."));
  expect(kept).toContain("> Fix the cache");
  expect(discussionsOf(readFileSync(old, "utf8")).length).toBe(42);
  rmSync(old);
});

test("secrets stay closed: the usual names, this machine's own store and logins; code named after them does not", () => {
  for (const f of ["**/.env", "**/secrets.toml", "**/secrets.json", "**/auth.json", "**/.credentials.json", "~/.claude/**", "~/.codex/**"]) expect(SECRET_FILES).toContain(`Read(${f})`);
  expect(SECRET_FILES.some((f) => /^Read\(\/\/.*\/secrets\.json\)$/.test(f))).toBe(true);
  expect(SECRET_FILES.some((f) => f.includes("secrets.ts") || f.includes("secrets.*"))).toBe(false);
});

test("messages of one page keep their order when the first brings a file that takes time", async () => {
  const got: string[] = [];
  setOwnerTask(async (t) => { got.push(t.split("\n")[0]!); });
  const slow = handleOwnerMessage("see this", "T-9705", false, { thread: true, key: "k1", paths: ["media/1-a.png"], fetch: async () => { await Bun.sleep(20); return new Uint8Array([1]); } });
  const next = handleOwnerMessage("and now go", "T-9705", false, { thread: true, key: "k2" });
  const elsewhere = handleOwnerMessage("other page", "T-9706", false, { thread: true, key: "k3" });
  await Promise.all([slow, next, elsewhere]);
  expect(got).toEqual(["other page", "see this", "and now go"]);
});

test("the model sees the task, what was said, the PR and the message once; a question is never turned into work", async () => {
  task("T-9702", "done", { repo: "acme/app" }, "> Fix the cache\n\n## Run 2026-12-30T11:00:00Z · h1 · claude\n**done** — removed the lock");
  const events = [{ id: "1", ts: "2026-12-30T11:00:00Z", from: "dev@h1", kind: "notice" as const, ref: "T-9702", text: "Removed the lock" }, { id: "2", ts: "2026-12-30T12:00:00Z", from: "owner", kind: "owner" as const, ref: "T-9702", text: "Is that safe?" }, { id: "3", ts: "2026-12-30T12:00:01Z", from: "owner", kind: "owner" as const, ref: "T-1", text: "elsewhere" }];
  const c = discussContext("T-9702", "Is that safe?", { events, pr: "acme/app#3 diff" });
  for (const part of ["removed the lock", "dev@h1: Removed the lock", "acme/app#3 diff"]) expect(c).toContain(part);
  expect(c.split("Is that safe?").length).toBe(2);
  expect(c).not.toContain("elsewhere");
  const seen: string[] = [];
  expect((await discuss("T-9702", "why?", { cfg: {}, model: says("MODE: work\nIt is fine", seen), answerOnly: true })).mode).toBe("reply");
  expect(await discuss("T-9702", "merge it", { cfg: {}, model: says("MODE: work") })).toEqual({ mode: "work", text: "" });
  expect(discuss("T-9702", "why?", { cfg: {}, model: says("MODE: reply\n") })).rejects.toThrow("empty");
});

describe("the daemon's turns", () => {
  const daemon = (answer: (text: string) => Talk | Promise<Talk>, followUp = "title", undecided = 5000, chatMs = 0) => {
    const did: string[] = [], jobs: Promise<unknown>[] = [];
    const turns = turnsByKey(), inOrder = <T,>(work: () => Promise<T>) => turns("chat", work); // one at a time, as in the daemon
    const d = createDiscussions({ host: "pc", inOrder, chat: (t, said) => inOrder(async () => { await Bun.sleep(chatMs); did.push(`chat ${said.reply}: ${t}${said.now ? " now" : ""}${said.added ? ` + ${said.added}` : ""}`); }), followUp: async (id, t, now) => { did.push(`follow ${id}: ${t}${now ? " now" : ""}`); return followUp; },
      newTask: async (t, id) => { did.push(`new from ${id}: ${t}`); return "T-9999"; }, unanswered: async (t) => { did.push(`lead: ${t}`); return { note: "handed on" }; },
      track: (p) => { jobs.push(p); return p; }, think: async (_id, t) => answer(t), prFacts: async () => "facts", undecidedMs: () => undecided });
    return { d, did, settled: async () => { await Promise.all(jobs); } };
  };
  const said = (ref: string) => feed("", 5000).filter((e) => e.ref === ref);

  test("a question on a task is answered there, for that very message, and starts nothing", async () => {
    const f = task("T-9710", "waiting");
    const { d, did } = daemon(() => ({ mode: "reply", text: "Safe.", proposal: "Ship it" }));
    await d.onTask("safe?", { reply: "T-9710", thread: true, id: "e1" });
    expect(said("T-9710")).toMatchObject([{ from: "hub", thread: true, re: "e1", text: "Safe.", proposal: "Ship it" }]);
    expect(discussionsOf(readDoc(f).body)).toMatchObject([{ question: "safe?", answer: "Safe.", proposal: "Ship it" }]);
    expect(did).toEqual([]);
  });

  test("an order goes the old way, a bare yes takes the proposed step along, and a model that fails loses nothing", async () => {
    task("T-9711", "done");
    const { d, did } = daemon((t) => { if (t === "broken") throw new Error("quota"); return t === "why?" ? { mode: "reply", text: "Because.", proposal: "Drop the lock" } : { mode: "work", text: "" }; });
    for (const t of ["why?", "好", "broken"]) await d.onTask(t, { reply: "T-9711", thread: true, id: t });
    expect(did[0]).toBe("chat T-9711: 好 + (What was proposed just before, in case this agrees to it: Drop the lock)"); // apart from their word
    expect(did[1]).toContain("chat T-9711: broken");
  });

  test("a running task goes on while its question is answered; an order stops it to hear the owner", async () => {
    const f = task("T-9720", "active", { claimed_by: "pc" });
    const { d, did } = daemon((t) => (t.endsWith("?") ? { mode: "reply", text: "Half way.", proposal: "Skip the docs" } : { mode: "work", text: "" }));
    await d.onTask("how far is it?", { reply: "T-9720", thread: true, now: true, id: "r1" });
    expect(did).toEqual([]);
    expect(readDoc(f).meta.stop).toBeUndefined();
    expect(readDoc(f).body).not.toContain("Owner follow-up");
    expect(said("T-9720")).toMatchObject([{ re: "r1", text: "Half way.", proposal: "Skip the docs", assistant: true }]);
    await d.onTask("use port 8080", { reply: "T-9720", thread: true, now: true, id: "r2" });
    await d.onTask("Skip the docs", { reply: "T-9720", thread: true, now: true, act: true, id: "r3" });
    await d.onTask("Skip the docs", { reply: "T-9720", thread: true, act: true, id: "r4" }); // "when it is done"
    expect(did).toEqual(["chat T-9720: use port 8080 now", "follow T-9720: Skip the docs now", "follow T-9720: Skip the docs"]);
  });

  test("what a running task is sent is never held up or lost: no verdict in time, files for it, a control in a word", async () => {
    task("T-9721", "active", { claimed_by: "pc" });
    let answer = (_: Talk) => {};
    const slow = daemon(() => new Promise<Talk>((ok) => { answer = ok; }), "title", 20);
    await slow.d.onTask("is the port right?", { reply: "T-9721", thread: true, now: true, id: "s1" });
    expect(slow.did).toEqual(["chat T-9721: is the port right? now"]);
    answer({ mode: "reply", text: "Too late." });
    await Bun.sleep(5);
    expect(said("T-9721")).toEqual([]); // it went on already: no second answer
    const never = daemon(() => { throw new Error("asked a model"); });
    await never.d.onTask("like this?", { reply: "T-9721", thread: true, now: true, files: true });
    for (const t of ["暂停", "停一下", "pause", "Retry it", "继续"]) await never.d.onTask(t, { reply: "T-9721", thread: true });
    expect(never.did.length).toBe(6);
    expect(isPlain("T-9721", "why did it stop?")).toBe(false);
    expect(isPlain("T-9721", "继续用旧接口吗？")).toBe(false);
  });

  test("nothing waits behind an open question: a control, files, an agreed step, an order after one verdict", async () => {
    task("T-9724", "active", { claimed_by: "pc" });
    const asked: string[] = [];
    let first = (_: Talk) => {};
    const { d, did } = daemon((t) => { asked.push(t); return t === "first?" ? new Promise<Talk>((ok) => { first = ok; }) : t.endsWith("?") ? { mode: "reply", text: `About ${t}` } : { mode: "work", text: "" }; });
    const to = { reply: "T-9724", thread: true as const, now: true };
    const open = d.onTask("first?", { ...to, id: "h0" });
    await d.onTask("stop", to);
    await d.onTask("see this", { ...to, files: true });
    await d.onTask("Skip the docs", { ...to, act: true });
    await d.onTask("use port 8080", to);
    // the question goes ahead of them, to the chat brain, and its late answer is dropped
    expect(did).toEqual(["chat T-9724: first? now", "chat T-9724: stop now", "chat T-9724: see this now", "follow T-9724: Skip the docs now", "chat T-9724: use port 8080 now"]);
    expect(asked).toEqual(["first?", "use port 8080"]);
    await open;
    first({ mode: "reply", text: "Too late." });
    await Bun.sleep(5);
    expect(said("T-9724").filter((e) => e.re === "h0")).toEqual([]);
  });

  test("answers on one page keep the order of their questions, and the second knows the first", async () => {
    task("T-9725", "active", { claimed_by: "pc" });
    const asked: string[] = [];
    let first = (_: Talk) => {};
    const { d, did } = daemon((t) => { asked.push(t); return t === "first?" ? new Promise<Talk>((ok) => { first = ok; }) : { mode: "reply", text: `About ${t}` }; });
    const to = { reply: "T-9725", thread: true as const, now: true };
    const open = d.onTask("first?", { ...to, id: "h1" }), later = d.onTask("second?", { ...to, id: "h2" });
    await Bun.sleep(5);
    expect(said("T-9725")).toEqual([]);
    first({ mode: "reply", text: "About first?" });
    await Promise.all([open, later]);
    expect(said("T-9725").map((e) => [e.re, e.text])).toEqual([["h1", "About first?"], ["h2", "About second?"]]);
    expect(asked).toEqual(["first?", "second?", "second?"]); // asked again with the first answer known
    expect(did).toEqual([]);
  });

  test("orders on one page stay in the order they were written, whichever verdict comes first, and ahead of a pause", async () => {
    for (const folder of ["active", "done"]) {
      const id = folder === "active" ? "T-9726" : "T-9727";
      task(id, folder, { claimed_by: "pc" });
      const verdicts = new Map<string, (t: Talk) => void>();
      const { d, did } = daemon((t) => new Promise<Talk>((ok) => { verdicts.set(t, ok); }));
      const to = { reply: id, thread: true as const };
      const all = ["use port 8080", "no, use 9090", "and log it"].map((t) => d.onTask(t, to));
      await Bun.sleep(5);
      verdicts.get("no, use 9090")!({ mode: "work", text: "" });
      await Bun.sleep(5);
      expect(did).toEqual([`chat ${id}: use port 8080`, `chat ${id}: no, use 9090`]);
      all.push(d.onTask("pause", to));
      await Promise.all(all);
      expect(did.slice(2)).toEqual([`chat ${id}: and log it`, `chat ${id}: pause`]);
      verdicts.get("use port 8080")!({ mode: "work", text: "" }); // late: it went already
      await Bun.sleep(5);
      expect(did.length).toBe(4);
    }
  });

  test("an agreed step keeps its place among orders, controls and other steps, also while an earlier one is being handled", async () => {
    const order = async (id: string, answer: () => Talk | Promise<Talk>, ...texts: string[]) => {
      task(id, "active", { claimed_by: "pc" });
      const { d, did } = daemon(answer, "title", 5000, 10);
      const all = [];
      for (const t of texts) { all.push(d.onTask(t, { reply: id, thread: true, act: t.startsWith("step") })); await Bun.sleep(2); }
      await Promise.all(all);
      return did.map((l) => l.replace(/^\w+ T-\d+: /, ""));
    };
    const open = () => new Promise<Talk>(() => {}), work = (): Talk => ({ mode: "work", text: "" });
    for (const texts of [["use 8080", "step one", "step two"], ["use 8080", "pause", "step one"], ["use 8080", "step one", "pause"]]) {
      expect(await order("T-9728", open, ...texts)).toEqual(texts);
      expect(await order("T-9729", work, ...texts)).toEqual(texts);
    }
  });

  test("a short answer on a task that waits for a card is that answer, not something to talk about", async () => {
    task("T-9722", "blocked", { decision: "D-9722" });
    for (const t of ["A", "1,2", "全部", "ignore"]) expect(isPlain("T-9722", t)).toBe(true);
    expect(isPlain("T-9722", "what does A change?")).toBe(false);
    task("T-9723", "done");
    expect(isPlain("T-9723", "A")).toBe(false);
  });

  test("an agreed step starts at once without a model; from the general discussion it becomes its own task", async () => {
    task("T-9712", "done");
    const never = () => { throw new Error("asked a model"); };
    const a = daemon(never);
    await a.d.onTask("Ship it", { reply: "T-9712", thread: true, act: true, id: "e2" });
    expect(a.did).toEqual(["follow T-9712: Ship it"]);
    expect(said("T-9712").at(-1)).toMatchObject({ re: "e2", thread: true });
    const g = generalDiscussion();
    made.push(g);
    const b = daemon(never, "");
    await b.d.onTask("Ship it", { reply: g, thread: true, act: true });
    expect(b.did).toEqual([`follow ${g}: Ship it`, `new from ${g}: Ship it`]);
    expect(said(g).at(-1)!.text).toContain("T-9999");
    expect(discussionsOf(readDoc(taskFile(g)!).body).at(-1)).toMatchObject({ decision: "Ship it" });
  });

  test("the main chat shows one answer, not a thread, always from the same task", async () => {
    const { d, did, settled } = daemon((t) => { if (t === "down?") throw new Error("quota"); return { mode: "reply", text: `About ${t}` }; });
    const id = await d.inChat({ question: "x" }, { text: "cache?", id: "m1" });
    made.push(id);
    expect(await d.inChat({ question: "y" }, { text: "search?", id: "m2" })).toBe(id);
    await d.inChat({ question: "z" }, { text: "down?", id: "m3" });
    await settled();
    const shown = feed("", 5000).filter((e) => ["m1", "m2", "m3"].includes(e.re ?? ""));
    expect(shown.filter((e) => e.thinking).map((e) => e.re)).toEqual(["m1", "m2", "m3"]);
    expect(shown.filter((e) => !e.thinking).map((e) => [e.re, e.text, e.thread])).toEqual([["m1", "About cache?", undefined], ["m2", "About search?", undefined], ["m3", "handed on", undefined]]);
    expect(did).toEqual(["lead: down?"]);
  });

  test("a PR is discussed in one task, made on the first message and used for the next", async () => {
    mkdirSync(P("journal"), { recursive: true });
    const { d, settled } = daemon((t) => ({ mode: "reply", text: `About ${t}` }));
    const pr = { id: "acme/app#77", url: "https://github.com/acme/app/pull/77", repo: "acme/app", number: 77, title: "Fix login", note: "safe?", existing: null };
    const id = await d.onPr(pr);
    made.push(id);
    expect(await d.onPr({ ...pr, note: "tests?" })).toBe(id);
    await settled();
    expect(said(id).filter((e) => e.from === "owner").map((e) => e.text)).toEqual(["safe?", "tests?"]);
    for (const q of said(id).filter((e) => e.from === "owner")) expect(said(id).find((e) => e.re === q.id)!.text).toBe(`About ${q.text}`);
    expect(readDoc(taskFile(id)!).meta).toMatchObject({ pr: "acme/app#77", discussion: "yes" });
  });
});

test("where the owner left Claude off the assistant's list, those on it discuss, and are told that they cannot open files", () => {
  expect(discussesWithClaude({ assistant: { clis: ["claude", "codex"] } } as any)).toBe(true);
  expect(discussesWithClaude({ assistant: { clis: ["codex"] } } as any)).toBe(false);
  expect(discussPrompt()).toContain("You can read files");
  expect(discussPrompt({ noFiles: true })).not.toContain("You can read files");
  expect(discussPrompt({ noFiles: true })).toContain("You cannot open files");
});

test("Claude discusses with Claude's command and models, whatever the router names for the others", () => {
  const who = (cfg: any) => (discussModel(cfg) as any).models.map((m: any) => `${m.cli} ${m.model}`);
  expect(who({ router: { cli: "codex", discuss_model: "opus", fallback: ["gpt-6-luna", "haiku"] }, assistant: { clis: ["codex", "claude"] } })).toEqual(["claude opus", "claude haiku"]);
  expect(who({ router: { cli: "claude-work", discuss_model: "our-model", fallback: ["our-small"] } })).toEqual(["claude-work our-model", "claude-work our-small"]);
});
