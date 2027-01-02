// What a run sends again has to be the same to the last character, or the model provider's cache is of no use: it
// matches from the start and stops at the first difference. Found on 2027-01-01, when two tasks shared nothing.
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { type Cfg, DATA, P, ROOT, writeDoc } from "../src/core";
import { addUsage, dropSession, newEnough, newUsage, RESUME_CONTEXT, saveSession, textFile, usageLine, warmSession } from "../src/prompt-cache";
import { buildPrompt, fixedPrompt, runAgent, runLimits, startTask, taskPrompt } from "../src/runner";
import { RULES_FILE } from "../src/rules";
import { computeMetrics } from "../src/metrics";
import { ownerText } from "../src/sessions";

if (!DATA.startsWith(tmpdir())) throw new Error("refusing to touch real data");
const cfg = { owner: { name: "Ada", github: "octocat", language: "en" } } as Cfg;
const PATH = process.env.PATH, CONFIG = process.env.CLAUDE_CONFIG_DIR;
const dirs: string[] = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), "zeno-cache-")); dirs.push(d); return d; };
afterEach(() => {
  process.env.PATH = PATH;
  if (CONFIG === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = CONFIG;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
for (const x of ["policies", "memory", "journal", "agents/lead", "agents/reviewer", "decisions/closed", "tasks/done"]) mkdirSync(P(x), { recursive: true });
writeFileSync(P("policies", "zz-cache.md"), "CACHE-POLICY stands\n");

const lead = { id: "T-0001", title: "One", agent: "lead", claimed_by: "studio", workspace: join(tmpdir(), "one"), model: "claude-opus-5-6", source: "chat", priority: "high" };
const other = { id: "T-0002", title: "Two", agent: "reviewer", claimed_by: "laptop", workspace: join(tmpdir(), "two"), model: "claude-sonnet-5-6", source: "routine:x", priority: "low" };

test("the fixed part is the same for every task, member, machine and minute", () => {
  // a log and an archive are only named, with the folder they are in: what made this test depend on which ones ran before it
  const named = [P("memory", "lessons.md"), P("memory", "zz-cache-archive.md")].filter((f) => !existsSync(f));
  for (const f of named) writeFileSync(f, "- old\n");
  const before = fixedPrompt(cfg);
  expect(before).toMatch(/zz-cache-archive\.md[^\]]*; read them in <hub>/);
  expect(before).not.toContain(ROOT);
  const rules = `# Not inlined\n\n- ${P("memory", "lessons.md")} (6 chars): append-only log\n`;
  expect(fixedPrompt(cfg, rules, true)).not.toContain(ROOT);
  appendFileSync(P("journal", "2027-01-01.md"), "- 10:00 `studio` ▶ T-0001 lead/claude: One\n"); // what changes all day long
  writeFileSync(P("agents", "lead", "memory.md"), "- learnt something\n");
  writeDoc(P("decisions", "closed", "D-9100.md"), { id: "D-9100", agent: "lead", question: "Blue?", answer: "Yes", answered_by: "owner", answered: "2027-01-01T10:00:00Z" }, "");
  setSystemTime(new Date(Date.now() + 40 * 86_400_000));
  try { expect(fixedPrompt(cfg)).toBe(before); } finally {
    setSystemTime(); for (const f of named) rmSync(f, { force: true }); rmSync(P("decisions", "closed", "D-9100.md"), { force: true }); rmSync(P("journal", "2027-01-01.md"), { force: true }); }
  // one prompt for Codex: what two tasks have in common stands at its start
  const fixed = fixedPrompt(cfg), [a, b] = [lead, other].map((m) => buildPrompt(m, "body", cfg, "note", undefined, new Set()));
  expect(a!.startsWith(fixed) && b!.startsWith(fixed)).toBe(true);
});

test("the two parts together still say everything", () => {
  writeFileSync(P("agents", "lead", "memory.md"), "LEAD-MEMORY\n");
  const fixed = fixedPrompt(cfg), task = taskPrompt({ ...lead, depth: "4" }, "THE-BODY", cfg, "LOAD-NOTE");
  for (const s of ["CACHE-POLICY", "# Owner profile & principles", "# Fleet roster", "# Progress", "# What leaves the hub", "# Channels", "# Result", '"wait_check"', "# Briefing"]) expect(fixed).toContain(s);
  for (const s of [ROOT, "`studio`", "LEAD-MEMORY", "Agent: lead", "AI team (Opus 5.6)", "# Owner decision precedents", "# Recent fleet journal", "LOAD-NOTE", "# Run deadline", "# Task T-0001: One", "THE-BODY", "result block", "# Follow-up limit"]) expect(task).toContain(s);
  expect(task).not.toContain("in this conversation");
  expect(taskPrompt(lead, "THE-BODY", cfg, "", undefined, undefined, true)).toContain("You have worked on this task before, in this conversation.");
});

test("rules.md goes into the fixed part once, with nothing of it repeated", () => {
  const rules = `# Team rules (policies/)\n\n[policies/zz-cache.md]\n${readFileSync(P("policies", "zz-cache.md"), "utf8").trim()}\n`;
  const fixed = fixedPrompt(cfg, rules, true);
  expect(fixed.split("CACHE-POLICY")).toHaveLength(2);
  expect(fixed).toMatch(/in force, already above, each under its path in brackets: [^\]]*zz-cache\.md/);
});

test("Zeno's own prompts are never taken for the owner's words", () => {
  for (const p of [fixedPrompt(cfg), taskPrompt(lead, "body", cfg), taskPrompt(lead, "body", cfg, "", undefined, undefined, true), buildPrompt(lead, "body", cfg),
    "You are the owner's JUDGE: rule on the question below.\n"]) expect(ownerText(p)).toBeNull();
});

test("only a Claude Code that has every flag gets them", () => {
  for (const v of ["2.1.281 (Claude Code)", "2.1.358 (Claude Code)", "2.2.0", "3.0.1"]) expect(newEnough(v)).toBe(true);
  for (const v of ["2.1.280 (Claude Code)", "2.0.999", "1.9.400", "", "command not found"]) expect(newEnough(v)).toBe(false);
});

test("tokens: one answer counts once, sub-agents apart, and the cache's hour is seen", () => {
  const u = newUsage(), use = { input_tokens: 10, cache_read_input_tokens: 700, cache_creation_input_tokens: 290, cache_creation: { ephemeral_1h_input_tokens: 290 } };
  expect(usageLine(u)).toBe("");
  const e = { type: "assistant", message: { id: "m1", usage: use } };
  addUsage(u, e, 1000); addUsage(u, e, 2000); // the same answer, line by line
  addUsage(u, { type: "assistant", parent_tool_use_id: "t", message: { id: "m2", usage: use } }, 3000);
  addUsage(u, { type: "assistant", message: { id: "m3", usage: { input_tokens: 0 } } }, 4000);
  addUsage(u, { type: "assistant", message: { id: "m4", usage: { ...use, cache_read_input_tokens: 990, cache_creation_input_tokens: 0 } } }, 5000);
  expect([u.total, u.cached, u.context, u.at, u.keepMs]).toEqual([2000, 1690, 1000, 5000, 3_600_000]);
  expect(usageLine(u)).toBe("(input: 2000 tokens, 85% from the cache; first request: 70% of 1000)");
  const codex = newUsage();
  addUsage(codex, { type: "turn.completed", usage: { input_tokens: 400, cached_input_tokens: 300 } });
  expect([codex.total, codex.cached]).toEqual([400, 300]);
});

test("the metrics say how much of what tasks sent came from the cache", () => {
  const before = computeMetrics(7, { persist: false }).input_tokens.total, files = ["T-9811", "T-9812"].map((id) => P("tasks", "done", `${id}.md`));
  const finished = new Date().toISOString();
  writeDoc(files[0]!, { id: "T-9811", agent: "lead", finished, input_tokens: "3000", cached_tokens: "2700" }, "");
  writeDoc(files[1]!, { id: "T-9812", agent: "lead", finished }, ""); // from before tokens were counted
  try {
    const after = computeMetrics(7, { persist: false }).input_tokens;
    expect(after.total - before).toBe(3000);
    if (!before) expect(after.cached_percent).toBe(90);
  } finally { for (const f of files) rmSync(f, { force: true }); }
});

test("a task goes on in its conversation only while that is cached, short enough and all its own", () => {
  const same = { agent: "lead", account: "default", model: "claude-opus-5-6", effort: "high", cwd: "/w", fixed: "f" }, at = 1_000_000;
  const keep = (more = {}) => saveSession("T-0007", { id: "s-1", ...same, context: 90_000, at, keepMs: 3_600_000, ...more });
  const minutes = (n: number) => at + n * 60_000;
  try {
    expect(warmSession("T-0007", same, undefined, minutes(1))).toBeNull(); // no run yet
    keep();
    expect(warmSession("T-0007", same, undefined, minutes(40))).toBe("s-1");
    expect(warmSession("T-0007", same, undefined, minutes(50))).toBeNull(); // about to be dropped
    for (const change of [{ agent: "x" }, { account: "two" }, { model: "m" }, { effort: "low" }, { cwd: "/v" }, { fixed: "g" }]) expect(warmSession("T-0007", { ...same, ...change }, undefined, minutes(1))).toBeNull();
    keep({ keepMs: 300_000 });
    expect([warmSession("T-0007", same, undefined, minutes(3)), warmSession("T-0007", same, undefined, minutes(5))]).toEqual(["s-1", null]);
    keep({ context: RESUME_CONTEXT + 1 });
    expect(warmSession("T-0007", same, undefined, minutes(1))).toBeNull();
    expect(warmSession("T-0007", same, Infinity, minutes(1))).toBe("s-1"); // saving a checkpoint takes a few steps
    dropSession("T-0007");
    expect(warmSession("T-0007", same, Infinity, minutes(1))).toBeNull();
  } finally { dropSession("T-0007"); }
});

/** A `claude` on the PATH that writes down how it was called and answers like Claude Code. */
function fakeClaude(version: string) {
  const dir = temp(), calls = join(dir, "calls.jsonl");
  writeFileSync(join(dir, "cli.js"), `const fs = require("node:fs"), args = process.argv.slice(2);
if (args[0] === "--version") { console.log(${JSON.stringify(version)} + " (Claude Code)"); process.exit(0); }
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, prompt: fs.readFileSync(0, "utf8") }) + "\\n");
if (args.includes("--resume") && fs.existsSync(${JSON.stringify(join(dir, "gone"))})) { console.error("No conversation found with session ID"); process.exit(1); }
if (fs.existsSync(${JSON.stringify(join(dir, "empty"))})) { fs.unlinkSync(${JSON.stringify(join(dir, "empty"))}); process.exit(0); }
const answer = '\`\`\`json\\n{"status":"done","summary":"ok"}\\n\`\`\`', usage = { input_tokens: 5, cache_read_input_tokens: 95, cache_creation_input_tokens: 0 };
console.log(JSON.stringify({ type: "assistant", message: { id: "m" + process.pid, content: [{ type: "text", text: answer }], usage } }));
console.log(JSON.stringify({ type: "result", num_turns: 1, result: answer }));
`);
  writeFileSync(join(dir, "claude.cmd"), '@"node" "%~dp0\\cli.js" %*\r\n');
  writeFileSync(join(dir, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, "cli.js")}" "$@"\n`);
  chmodSync(join(dir, "claude"), 0o755);
  process.env.PATH = `${dir}${delimiter}${PATH}`;
  return { dir, calls: () => readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { args: string[]; prompt: string }) };
}
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1]!;

test("a run gives Claude the fixed part by file, goes on in its conversation, and starts afresh when that is gone", async () => {
  const claude = fakeClaude("2.1.358"), conf = temp(), cwd = temp();
  writeFileSync(join(conf, "CLAUDE.md"), `# Mine\n\n@${RULES_FILE.replaceAll("\\", "/")}\n`);
  const env = { CLAUDE_CONFIG_DIR: conf }, meta = { ...lead, id: "T-0088", workspace: cwd };
  const run = async (body: string, account = "default") => {
    const launch = await startTask("claude", meta, body, cfg, "", runLimits(cfg), env, account), log = P("logs", "runs", `T-0088-${Date.now()}${Math.floor(Math.random() * 1e3)}-claude.log`);
    return { launch, log, out: await runAgent("claude", launch, cwd, cfg, log, false, env) };
  };
  dropSession("T-0088");
  try {
    const one = await run("first"), two = await run("second"), elsewhere = await run("third", "another");
    const [a, b, c] = claude.calls();
    expect([one, two, elsewhere].every((r) => r.out.includes('"status":"done"'))).toBe(true);
    const fixed = after(a!.args, "--append-system-prompt-file");
    expect(after(b!.args, "--append-system-prompt-file")).toBe(fixed); // the same file: nothing in it changed
    expect(readFileSync(fixed, "utf8").split("CACHE-POLICY")).toHaveLength(2);
    expect(a!.prompt).not.toContain("CACHE-POLICY");
    expect(a!.args).toContain("--exclude-dynamic-system-prompt-sections");
    // rules.md is in the fixed part, so Claude does not load it a second time, and sub-agents still have it
    expect(a!.args.filter((x) => x === "--settings")).toHaveLength(1);
    expect(JSON.parse(after(a!.args, "--settings"))).toMatchObject({ claudeMdExcludes: [RULES_FILE.replaceAll("\\", "/")], includeCoAuthoredBy: false });
    expect(readFileSync(after(a!.args, "--append-subagent-system-prompt-file"), "utf8")).toContain("CACHE-POLICY");
    expect(after(b!.args, "--resume")).toBe(after(a!.args, "--session-id"));
    expect(b!.prompt).toContain("in this conversation");
    expect(b!.prompt).toContain("second");
    expect(c!.args).not.toContain("--resume"); // another account reads nothing of it
    expect(readFileSync(one.log, "utf8")).toContain("95% from the cache");
    expect(two.launch.usage).toMatchObject({ total: 100, cached: 95 });

    writeFileSync(join(claude.dir, "gone"), "");
    const again = await run("fourth", "another"), [d, e] = claude.calls().slice(3);
    expect([d!.args.includes("--resume"), e!.args.includes("--resume"), e!.args.includes("--session-id")]).toEqual([true, false, true]);
    expect(again.out).toContain('"status":"done"');
    expect(again.launch).toMatchObject({ usage: { total: 100 }, reported: true });
    expect(readFileSync(again.log, "utf8")).toContain("started afresh");

    dropSession("T-0088");
    writeFileSync(join(claude.dir, "empty"), "");
    const second = await run("fifth");
    expect(readFileSync(second.log, "utf8")).toContain("retried after an empty response");
    expect(second.launch.reported).toBe(true);
  } finally { dropSession("T-0088"); }
}, 30_000);

test("a subscription's run keeps its other settings: Claude goes by the last --settings alone", async () => {
  const claude = fakeClaude("2.1.358"), cwd = temp(), env = { CLAUDE_CONFIG_DIR: temp(), ZENO_CLAUDE_AUTH: "oauth" };
  await runAgent("claude", "hello", cwd, cfg, P("logs", "runs", "settings.log"), false, env);
  const { args } = claude.calls()[0]!;
  expect(args.filter((x) => x === "--settings")).toHaveLength(1);
  expect(JSON.parse(after(args, "--settings"))).toMatchObject({ attribution: { commit: "", pr: "" }, apiKeyHelper: "", env: { ANTHROPIC_API_KEY: "" } });
}, 30_000);

test("an older Claude Code and a custom command get everything in the prompt", async () => {
  fakeClaude("2.1.200");
  const env = { CLAUDE_CONFIG_DIR: temp() };
  const custom = { ...cfg, clis: { claude: { command: ["my-claude"] } } } as unknown as Cfg;
  for (const c of [cfg, custom]) {
    const launch = await startTask("claude", lead, "body", c, "", runLimits(c), env, "default");
    expect([launch.args, launch.settings, launch.session]).toEqual([undefined, undefined, undefined]);
    expect(launch.prompt).toContain("CACHE-POLICY");
    expect(launch.prompt).toContain("# Task T-0001: One");
  }
});

test("a file of the fixed part is named after its text and written once", () => {
  const a = textFile("t", "one"), b = textFile("t", "two");
  expect(textFile("t", "one")).toBe(a);
  expect(a).not.toBe(b);
  expect([readFileSync(a, "utf8"), readFileSync(b, "utf8"), existsSync(`${a}.${process.pid}.tmp`)]).toEqual(["one", "two", false]);
});

test("an old fixed part is removed when a new one is written, the one in use stays", () => {
  const old = textFile("t", "yesterday"), used = textFile("t", "in use"), day = new Date(Date.now() - 2 * 86_400_000);
  utimesSync(old, day, day); utimesSync(used, day, day);
  textFile("t", "in use"); // a run starts with it
  textFile("t", `new ${crypto.randomUUID()}`);
  expect([existsSync(old), existsSync(used)]).toEqual([false, true]);
});
