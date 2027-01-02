// Every time the owner corrects the chat assistant, the message it misread becomes a question, and `zeno chat-replay` asks the
// questions again: of the assistant as it is now, or of other models. So a change of prompt, context or model is judged by the
// messages that really went wrong here, not by examples somebody thought up.
//
// A question holds the owner's words and what the assistant saw with them, like the record it comes from (brain.ts recordChat): it
// stays on this machine and goes after the same two weeks. What a replay writes is only noted, never done.
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classify } from "./accounts";
import { type Assistant, assistantFor } from "./assistant";
import { type BrainIn, type BrainOut, type Model, CHAT_RECORD, CORRECTS, RECORD_DAYS, accountTrouble, parseTurn, systemPrompt } from "./brain";
import { type Cfg, loadConfig } from "./core";
import { cliOf, validEffort, validModel } from "../cloud/src/models";
import { isWrite } from "../cloud/src/tools";

type Did = { tool: string; args: any };
export type Question = { at: string; message: string; replyTo?: string; pictures?: number; /** What the assistant was given first. */ context: string;
  /** What its lookups found then, by the call. */ found: Record<string, string>; /** What it was asked to look at before its writes ran. */ check?: string; did: Did[]; reply: string; /** What the owner said next. */ correction: string };
export const QUESTIONS = join(CHAT_RECORD, "questions");
const files = () => (existsSync(QUESTIONS) ? readdirSync(QUESTIONS).filter((f) => f.endsWith(".json")).sort() : []);
export const questions = (): Question[] => files().flatMap((f) => { try { return [JSON.parse(readFileSync(join(QUESTIONS, f), "utf8")) as Question]; } catch { return []; } });

/** The last message in each place (the main chat, a channel, a task's page) while it can still be corrected; `q`: none when no model read it. */
const last = new Map<string, { when: number; id?: string; q?: Omit<Question, "correction"> }>();
const SOON_MS = 30 * 60_000;
/** To be told of each message when its turn is over. One that corrects what came of the message before keeps that one as a question;
 *  whether it really was a correction is for the judge to say, who sees both. */
export function learnFrom(where: string, m: BrainIn, out: BrainOut | undefined, at = new Date(), id?: string): string | undefined {
  for (const [place, l] of last) if (at.getTime() - l.when > SOON_MS) last.delete(place);
  const before = last.get(where), turns = out?.talk?.turns ?? [], again = !!id && before?.id === id;
  const now: Omit<Question, "correction"> | undefined = !out || !turns.length ? undefined : { at: at.toISOString(), message: m.text, replyTo: m.replyTo, pictures: m.pictures?.length || undefined, context: turns[0]!.sent, check: out.talk?.check,
    found: Object.fromEntries((out.looked ?? []).map((l) => [asked(l.call), l.result])), did: out.calls.filter((c) => c.ok && isWrite(c.tool)).map(({ tool, args }) => ({ tool, args })), reply: out.reply };
  // the same message again, for what was left of it: one question, with all that came of it
  const q = again && before.q ? { ...before.q, ...(now ? { found: { ...now.found, ...before.q.found }, did: [...before.q.did, ...now.did], reply: [before.q.reply, now.reply].filter(Boolean).join("\n") } : {}) } : now;
  last.set(where, { when: at.getTime(), id, q });
  const first = new Date(at.getTime() - RECORD_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const f of files()) if (f.slice(0, 10) < first) unlinkSync(join(QUESTIONS, f));
  if (!before?.q || again || !CORRECTS.test(m.text)) return; // the same message again corrects nothing
  const wrong: Question = { ...before.q, correction: m.text };
  mkdirSync(QUESTIONS, { recursive: true, mode: 0o700 });
  const file = join(QUESTIONS, `${wrong.at.replace(/:/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(wrong, null, 1), { mode: 0o600 });
  return file;
}

/** A lookup whatever order its arguments came in: "get_task({"id":"T-0701"})". */
function asked(call: string): string {
  const [, tool, args] = call.match(/^(\w+)\((.*)\)$/s) ?? [];
  try { return `${tool}(${JSON.stringify(Object.entries(JSON.parse(args!)).sort(([a], [b]) => (a < b ? -1 : 1)))})`; } catch { return call; }
}

/** The question put to a model: what it says and would do. Its lookups get what was found then; what nobody looked up then it has to do without.
 *  As in the chat (brain.ts `think`), writes sent along with a lookup are asked for again, and what it was told to check before they ran it is told here. */
export async function answer(q: Question, model: Model, system = systemPrompt()): Promise<{ reply: string; did: Did[]; rounds: number }> {
  const talk = await model.open(system);
  try {
    let input = q.context, most = 4, check = q.check;
    for (let round = 1; ; round++) {
      const turn = parseTurn(await talk.send(input));
      if (!turn && round < most) { input = `That was not one JSON object. Answer again with exactly {"calls": [...], "reply": "..."}.`; continue; }
      const did = turn?.calls.filter((c) => isWrite(c.tool)) ?? [], reads = turn?.calls.filter((c) => !isWrite(c.tool)) ?? [];
      if (turn && did.length && check && (!reads.length || round >= most)) { input = check; check = undefined; most = Math.max(most, round + 1); continue; }
      if (!turn || !reads.length || round >= most) return { reply: turn?.reply ?? "", did, rounds: round };
      const results = reads.map((c) => { const call = `${c.tool}(${JSON.stringify(c.args)})`; return `${call} → ${q.found[asked(call)] ?? "ERROR not to be had any more: this message is from earlier. Say what you would do without it"}`; });
      if (did.length) results.push(`Not run yet (send them again if still wanted): ${did.map((c) => c.tool).join(", ")}`);
      input = `Tool results:\n${results.join("\n")}\n\n${round === most - 1 ? "Last turn: no more read calls. Answer" : "Now answer"}: one JSON object.`;
    }
  } finally { talk.close(); }
}

export type Verdict = "right" | "wrong" | "no correction";
const JUDGE = `You check how well a chat assistant understood its owner. You get a message the owner wrote, what the assistant did with it at the time, what the owner
said right after that, and what an assistant does with the same message now. Judge only whether it understood: wording, length and style do not count, and neither
does information it could not have had.
- "no correction": what the owner said next does not correct the assistant's understanding (a new wish, a question, a detail).
- "right": with what it does now, the owner would not have had to say it, or it asks the one question that settles it.
- "wrong": the owner would have to say it again.
Answer with exactly one JSON object: {"verdict": "right" | "wrong" | "no correction", "why": "<one sentence, in the owner's language>"}`;
const acted = (did: Did[], reply: string) => `Did: ${did.length ? did.map((d) => `${d.tool} ${JSON.stringify(d.args).slice(0, 1200)}`).join("\n     ") : "nothing"}\nSaid: ${reply || "nothing"}`;

export async function judge(q: Question, now: { did: Did[]; reply: string }, model: Model): Promise<{ verdict: Verdict; why: string } | null> {
  const talk = await model.open(JUDGE);
  let out = "";
  try {
    out = await talk.send(`The conversation as the assistant saw it, the message last:\n${q.context.slice(-9000)}${q.pictures ? `\n(${q.pictures} picture(s) came with it, which neither you nor the assistant now can see)` : ""}\n\n# At the time\n${acted(q.did, q.reply)}\n\n# The owner said next\n${q.correction.slice(0, 2000)}\n\n# Now\n${acted(now.did, now.reply)}`);
  } finally { talk.close(); }
  try {
    const v = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
    return ["right", "wrong", "no correction"].includes(v.verdict) ? { verdict: v.verdict, why: String(v.why ?? "") } : null;
  } catch { return null; }
}

/** "claude-sonnet-5-6", "gpt-6.3-astra:low" → the assistant's settings with only that one. */
export function withModel(cfg: Cfg, name: string): Cfg | string {
  const [, model = "", effort = ""] = name.match(/^(.*?)(?::([a-z]+))?$/) ?? [], cli = cliOf(model); // a model id may hold a colon and a number itself
  if (!validModel(model) || !cli) return `unknown model ${model}`;
  if (effort && !validEffort(cli, effort)) return `${model} has no thinking level ${effort}`;
  return { ...cfg, router: { ...cfg.router, model: undefined, fallback: [] }, assistant: { clis: [cli], [cli]: { model, ...(effort ? { effort } : {}) } } };
}

/** At most this many conversations at once: the owner's own messages go through the same accounts. */
const AT_ONCE = 3;
export async function inGroups<T, R>(all: T[], work: (x: T) => Promise<R>, most = AT_ONCE): Promise<R[]> {
  const out: R[] = []; let next = 0;
  await Promise.all(Array.from({ length: Math.min(most, all.length) }, async () => { while (next < all.length) { const i = next++; out[i] = await work(all[i]!); } }));
  return out;
}

export type Score = { model: string; right: number; wrong: number; /** Without a verdict: no answer, no judge, or not asked any more. */ failed: number; /** An answer took, on average. */ seconds: number };
/** Every question to every model, `times` over. One judge for all, and the same questions count for all: one whose next message
 *  corrected nothing, by most of the verdicts on it, is left out everywhere. A model with no quota or login left is not asked on. */
export async function replay(qs: Question[], models: { name: string; model: Model }[], judgeModel: Model, times = 3, tell: (line: string) => void = () => {}) {
  const runs = models.flatMap((m) => qs.flatMap((q) => Array.from({ length: times }, () => ({ m, q }))));
  const gone = new Map<string, string>(), JUDGE_GONE = "the judge";
  const results = await inGroups(runs, async ({ m, q }) => {
    const over = gone.get(JUDGE_GONE) ?? gone.get(m.name);
    if (over) return { model: m.name, q, got: over, v: null };
    const ended = (who: string) => (e: unknown) => { if (classify(String(e))) gone.set(who, String(e)); return String(e); };
    const t = Date.now(), got = await answer(q, m.model).catch(ended(m.name)), seconds = (Date.now() - t) / 1000;
    const judged = typeof got === "string" ? null : await judge(q, got, judgeModel).catch(ended(JUDGE_GONE)), v = typeof judged === "string" ? null : judged;
    tell(`${m.name}  ${q.at.slice(5, 16).replace("T", " ")}  ${v?.verdict ?? "no verdict"}  ${q.message.replace(/\s+/g, " ").slice(0, 40)}  ${v?.why ?? (typeof got === "string" ? got.slice(0, 120) : "the judge gave no verdict")}`);
    return { model: m.name, q, got, v, seconds };
  });
  const idle = new Set(qs.filter((q) => { const vs = results.filter((r) => r.q === q && r.v); return vs.filter((r) => r.v!.verdict === "no correction").length * 2 > vs.length; }));
  const scores = models.map(({ name }): Score => {
    const own = results.filter((r) => r.model === name && !idle.has(r.q)), n = (v: Verdict) => own.filter((r) => r.v?.verdict === v).length, took = own.flatMap((r) => (typeof r.got === "string" ? [] : r.seconds ?? []));
    return { model: name, right: n("right"), wrong: n("wrong"), failed: own.length - n("right") - n("wrong"), seconds: took.length ? took.reduce((a, b) => a + b, 0) / took.length : 0 };
  });
  return { scores, results, idle: idle.size };
}

export async function chatReplayCmd(args: string[], cfg = loadConfig(), print: (line: string) => void = console.log): Promise<number> {
  const value = (flag: string) => { const i = args.indexOf(flag); return i < 0 ? undefined : args[i + 1]; };
  const qs = questions().slice(-Math.max(1, Number(value("--last")) || 20)), times = Math.max(1, Math.min(Number(value("--times")) || 1, 5));
  if (!qs.length) { print("No questions yet: each time you correct the chat assistant, the message it misread becomes one. They are kept for two weeks, on this machine only."); return 0; }
  const used: Assistant[] = [], modelOf = (c: Cfg) => { const a = assistantFor(c); used.push(a); return a.model; };
  const named = (value("--with") ?? "").split(",").map((s) => s.trim()).filter(Boolean), models: { name: string; model: Model }[] = [];
  for (const name of named) {
    const c = withModel(cfg, name);
    if (typeof c === "string") { print(c); return 1; }
    models.push({ name, model: modelOf(c) });
  }
  const own = modelOf(cfg);
  if (!models.length) models.push({ name: "as it is now", model: own });
  const by = value("--judge"), judgeCfg = by ? withModel(cfg, by) : undefined;
  if (typeof judgeCfg === "string") { print(judgeCfg); return 1; }
  print(`${qs.length} question(s), ${times} time(s), ${models.map((m) => m.name).join(" / ")}`);
  // a comparison that meets a limit says so here; it parks no account and tells nobody, the real chat finds out by itself
  accountTrouble.told = false;
  const { scores, idle } = await replay(qs, models, judgeCfg ? modelOf(judgeCfg) : own, times, print)
    .finally(async () => { accountTrouble.told = true; await Bun.sleep(20); for (const a of used) a.cool(); }); // the process each one starts ahead would keep this one alive
  print("");
  if (idle) print(`${idle} question(s) left out: what you said next corrected nothing.`);
  for (const s of scores) print(`${s.model}: ${s.right} of ${s.right + s.wrong} understood${s.failed ? `, ${s.failed} without a verdict` : ""}${s.seconds ? `, ${s.seconds.toFixed(1)} s each` : ""}`);
  return 0;
}
