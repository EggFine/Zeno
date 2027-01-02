// What the owner corrected becomes a question, and is asked again (chat-replay.ts). The models are stand-ins.
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BrainIn, type BrainOut, CHAT_RECORD, type Model } from "../src/brain";
import { QUESTIONS, answer, chatReplayCmd, inGroups, judge, learnFrom, questions, replay, withModel } from "../src/chat-replay";

afterEach(() => rmSync(CHAT_RECORD, { recursive: true, force: true }));
const said = (text: string, more: Partial<BrainIn> = {}): BrainIn => ({ text, ...more });
const came = (calls: [string, object][] = [], reply = ""): BrainOut => ({ reply, calls: calls.map(([tool, args]) => ({ tool, args, ok: true })), rounds: 1, ms: { model: [1], total: 1 },
  talk: { system: "S", turns: [{ sent: "CONTEXT\nThe owner's message:\nclose it", got: "{}" }] }, looked: [{ call: 'get_task({"id":"T-0701"})', result: '{"title":"Lakes"}' }] });
const at = (min: number, day = "2026-11-20") => new Date(`${day}T10:${String(min).padStart(2, "0")}:00Z`);
const model = (turns: (string | ((t: string) => string))[], seen: string[] = []): Model => ({ open: async () => ({ send: async (t) => { seen.push(t); const n = turns.length > 1 ? turns.shift()! : turns[0]!; return typeof n === "string" ? n : n(t); }, close() {} }) });
const turn = (reply: string, ...calls: [string, object][]) => JSON.stringify({ calls: calls.map(([tool, args]) => ({ tool, args })), reply });

test("a message the owner corrects is kept with what the assistant saw and did, for this user only", () => {
  learnFrom("main", said("close it", { pictures: [{ type: "image/png", data: "AAAA" }] }), came([["amend_task", { id: "T-0701", text: "wind up" }]], "Closing T-0701."), at(1));
  const file = learnFrom("main", said("No, that is wrong, I mean the test PR"), came(), at(3))!;
  expect(questions()).toEqual([{ at: "2026-11-20T10:01:00.000Z", message: "close it", pictures: 1, context: "CONTEXT\nThe owner's message:\nclose it", found: { 'get_task([["id","T-0701"]])': '{"title":"Lakes"}' },
    did: [{ tool: "amend_task", args: { id: "T-0701", text: "wind up" } }], reply: "Closing T-0701.", correction: "No, that is wrong, I mean the test PR" }]);
  if (process.platform !== "win32") expect([statSync(file).mode & 0o077, statSync(QUESTIONS).mode & 0o077]).toEqual([0, 0]);
  // after two weeks it goes, like the record
  learnFrom("main", said("hello"), came(), at(0, "2026-12-05"));
  expect(questions()).toEqual([]);
});

test("no question from another place, from long after, or from words that correct nothing", () => {
  learnFrom("main", said("close it"), came(), at(1));
  learnFrom("task T-0702", said("that is wrong"), came(), at(2)); // said about something else
  learnFrom("main", said("and sort the rivers"), came(), at(3));
  learnFrom("main", said("that is wrong"), came(), at(50));
  expect(existsSync(QUESTIONS)).toBe(false);
  learnFrom("maps", said("close it"), { ...came(), talk: undefined }, at(51)); // no model had read it
  learnFrom("maps", said("that is wrong"), came(), at(52));
  learnFrom("sea", said("it is wrong, sort it"), came(), at(53), "e1"); learnFrom("sea", said("it is wrong, sort it"), came(), at(54), "e1"); // once more, for its second half
  learnFrom("sky", said("close it"), came(), at(55)); learnFrom("sky", said("review it"), undefined, at(56)); learnFrom("sky", said("wrong one"), came(), at(57)); // about the one in between
  for (const t of ["这个是不是可以关了", "what went wrong with it?", "why is it not the default?"]) learnFrom("main", said(t), came(), at(51));
  expect(existsSync(QUESTIONS)).toBe(false);
});

test("a message that comes back for its second half is one question, with all that came of it", () => {
  learnFrom("bay", said("sort the lakes and name the rivers"), came([["amend_task", { id: "T-0701", text: "sort" }]], "Sorting."), at(1), "e7");
  learnFrom("bay", said("sort the lakes and name the rivers"), came([["create_task", { title: "Name the rivers" }]], "Naming too."), at(2), "e7");
  learnFrom("bay", said("sort the lakes and name the rivers"), undefined, at(2), "e7"); // and no model the third time
  learnFrom("bay", said("not that one"), came(), at(3), "e8");
  expect(questions().map((q) => [q.message, q.did.map((d) => d.tool), q.reply, q.correction])).toEqual([["sort the lakes and name the rivers", ["amend_task", "create_task"], "Sorting.\nNaming too.", "not that one"]]);
});

const Q = { at: "2026-11-20T10:01:00.000Z", message: "close it", context: "CONTEXT", found: { 'get_task([["id","T-0701"]])': "LAKES" }, did: [{ tool: "amend_task", args: { id: "T-0701" } }], reply: "", correction: "not that one" };

test("asked again: lookups get what was found then, nothing is done for real, and it ends", async () => {
  const seen: string[] = [];
  const got = await answer(Q, model([turn("", ["get_task", { id: "T-0701" }], ["get_task", { id: "T-0702" }]), "no json", turn("Which one?", ["cancel_task", { id: "T-0701" }])], seen), "SYSTEM");
  expect(seen[1]).toContain('get_task({"id":"T-0701"}) → LAKES');
  expect(seen[1]).toContain('get_task({"id":"T-0702"}) → ERROR not to be had any more');
  expect(got).toEqual({ reply: "Which one?", did: [{ tool: "cancel_task", args: { id: "T-0701" } }], rounds: 3 });
  expect((await answer(Q, model([turn("", ["get_status", {}])]), "SYSTEM")).rounds).toBe(4);
  // as in the chat: what is written beside a lookup is asked for again, and what it had to check then it has to check now
  const close = ["cancel_task", { id: "T-0701" }] as [string, object], again: string[] = [];
  expect((await answer({ ...Q, check: "This would stop T-0701." }, model([turn("", close, ["get_task", { id: "T-0701" }]), turn("Closing.", close), turn("Which one?")], again), "SYSTEM"))).toEqual({ reply: "Which one?", did: [], rounds: 3 });
  expect(again[1]).toContain("Not run yet (send them again if still wanted): cancel_task");
  expect(again[2]).toBe("This would stop T-0701.");
});

test("the judge sees both, and the models are counted apart, a few at a time", async () => {
  const seen: string[] = [];
  expect(await judge(Q, { did: [], reply: "Which one?" }, model(['{"verdict":"right","why":"it asks"}'], seen))).toEqual({ verdict: "right", why: "it asks" });
  for (const s of ["# At the time\nDid: amend_task", "# The owner said next\nnot that one", "# Now\nDid: nothing\nSaid: Which one?"]) expect(seen[0]).toContain(s);
  expect(await judge(Q, { did: [], reply: "" }, model(["I would say right"]))).toBeNull();
  const good = model([turn("Which one?")]), bad = model([turn("Closed.")]), gone: Model = { open: async () => { throw new Error("quota"); } };
  const check = model([(t) => JSON.stringify({ verdict: t.endsWith("Which one?") ? "right" : "wrong", why: "" })]);
  const { scores } = await replay([Q, { ...Q, message: "drop it" }], [{ name: "a", model: good }, { name: "b", model: bad }, { name: "c", model: gone }], check, 2);
  expect(scores.map((s) => [s.model, s.right, s.wrong, s.failed])).toEqual([["a", 4, 0, 0], ["b", 0, 4, 0], ["c", 0, 0, 4]]);
  // a question that was none counts for nobody, and a model without quota is asked no more
  let tries = 0; const spent: Model = { open: async () => { tries++; throw new Error("You've hit your usage limit"); } };
  const wise = model([(t) => JSON.stringify({ verdict: t.includes("CHAT") ? "no correction" : "right", why: "" })]);
  const two = await replay([Q, { ...Q, context: "CHAT" }], [{ name: "a", model: good }, { name: "d", model: spent }], wise, 3);
  expect(two.scores.map((s) => [s.model, s.right, s.wrong, s.failed])).toEqual([["a", 3, 0, 0], ["d", 0, 0, 3]]);
  expect([two.idle, tries <= 3, two.scores[1]!.seconds]).toEqual([1, true, 0]); // what was never answered took no time
  let now = 0, most = 0;
  expect(await inGroups([1, 2, 3, 4, 5, 6, 7], async (n) => { most = Math.max(most, ++now); await Bun.sleep(2); now--; return n * 2; })).toEqual([2, 4, 6, 8, 10, 12, 14]);
  expect(most).toBe(3);
});

test("the command says what it lacks, and takes a model as the settings name it", async () => {
  const lines: string[] = [];
  expect(await chatReplayCmd([], {}, (l) => lines.push(l))).toBe(0);
  expect(lines.join("\n")).toContain("No questions yet");
  learnFrom("main", said("close it"), came(), new Date(Date.now() - 60_000)); learnFrom("main", said("wrong one"), came());
  expect(await chatReplayCmd(["--with", "nonsense model"], {}, (l) => lines.push(l))).toBe(1);
  expect(withModel({}, "claude-sonnet-5-6:high")).toMatchObject({ assistant: { clis: ["claude"], claude: { model: "claude-sonnet-5-6", effort: "high" } } });
  expect(withModel({}, "gpt-6.3-astra:low")).toMatchObject({ assistant: { clis: ["codex"], codex: { model: "gpt-6.3-astra", effort: "low" } } });
  expect(withModel({}, "gpt-6.3-astra:huge")).toContain("no thinking level huge");
  expect(withModel({}, "us.anthropic.claude-sonnet-5-6-v1:0")).toMatchObject({ assistant: { clis: ["claude"], claude: { model: "us.anthropic.claude-sonnet-5-6-v1:0" } } });
  writeFileSync(join(QUESTIONS, "broken.json"), "{");
  expect([questions().length, readdirSync(QUESTIONS).length, readFileSync(join(QUESTIONS, "broken.json"), "utf8")]).toEqual([1, 2, "{"]);
});
