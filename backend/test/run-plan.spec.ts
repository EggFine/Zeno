// The progress bar of a running task is its agent's own to-do list. Both CLIs leave that tool out unless asked, so without
// what runAgent asks for no task ever had a bar (2027-01-01).
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { type Cfg, DATA, P, agentActivity } from "../src/core";
import { parseResult, runAgent } from "../src/runner";

if (!DATA.startsWith(tmpdir())) throw new Error("refusing to touch real data");
const cfg = { owner: { name: "Ada", language: "en" } } as Cfg, PATH = process.env.PATH;
const TODO = ["CLAUDE_CODE_ENABLE_TODO_TOOLS", "CLAUDE_CODE_ENABLE_TASKS"], had = TODO.map((k) => process.env[k]);
const dirs: string[] = [];
beforeEach(() => { for (const k of TODO) delete process.env[k]; }); // set where a Zeno agent runs this
afterEach(() => { TODO.forEach((k, i) => { if (had[i] !== undefined) process.env[k] = had[i]; }); process.env.PATH = PATH; agentActivity.clear(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** A CLI that notes how it was started, prints `events` and stays until the test has looked (`go`). `script` runs first. */
function fakeCli(cli: string, events: unknown[], script = "") {
  const dir = mkdtempSync(join(tmpdir(), "zeno-plan-")), started = join(dir, "started.json"), go = join(dir, "go");
  dirs.push(dir);
  writeFileSync(join(dir, "cli.js"), `const fs = require("node:fs"), args = process.argv.slice(2);
${script}
fs.readFileSync(0);
fs.writeFileSync(${JSON.stringify(started)}, JSON.stringify({ args, todo: process.env.CLAUDE_CODE_ENABLE_TODO_TOOLS, tasks: process.env.CLAUDE_CODE_ENABLE_TASKS }));
for (const e of ${JSON.stringify(events)}) console.log(JSON.stringify(e));
const wait = setInterval(() => { if (fs.existsSync(${JSON.stringify(go)})) clearInterval(wait); }, 20);
`);
  writeFileSync(join(dir, `${cli}.cmd`), '@"node" "%~dp0\\cli.js" %*\r\n');
  writeFileSync(join(dir, cli), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, "cli.js")}" "$@"\n`);
  chmodSync(join(dir, cli), 0o755);
  process.env.PATH = `${dir}${delimiter}${PATH}`;
  return { dir, go: () => writeFileSync(go, ""), started: () => JSON.parse(readFileSync(started, "utf8")) as { args: string[]; todo?: string; tasks?: string } };
}

/** The task's plan as the heartbeat publishes it while the agent works, and how the CLI was started. */
async function planWhileRunning(cli: string, id: string, fake: ReturnType<typeof fakeCli>, steps: number) {
  mkdirSync(P("logs", "runs"), { recursive: true });
  const run = runAgent(cli, "hello", fake.dir, cfg, P("logs", "runs", `${id}-${Date.now()}-${cli}.log`), false, {}, false);
  const until = Date.now() + 20_000;
  while ((agentActivity.get(id)?.plan?.length ?? 0) !== steps && Date.now() < until) await Bun.sleep(20);
  const plan = agentActivity.get(id)?.plan;
  fake.go();
  return { plan, out: await run, started: fake.started() };
}

const write = (todos: [string, string][], parent?: string) => ({ type: "assistant", ...(parent ? { parent_tool_use_id: parent } : {}), message: { content: [
  { type: "tool_use", id: `t${todos.length}${parent ?? ""}`, name: "TodoWrite", input: { todos: todos.map(([content, status]) => ({ content, status, activeForm: content })) } }] } });

test("Claude is given the to-do list, and the task has it as its plan", async () => {
  const fake = fakeCli("claude", [
    write([["Read the report", "in_progress"], ["Fix it", "pending"], ["Open the PR", "pending"]]),
    write([["Read the report", "completed"], ["Fix it", "in_progress"], ["Check it", "pending"], ["Open the PR", "pending"]]),
    write([["A sub-agent's own step", "in_progress"]], "agent-1"),
  ]);
  const { plan, started } = await planWhileRunning("claude", "T-0091", fake, 4);
  expect(plan).toEqual([{ text: "Read the report", state: "done" }, { text: "Fix it", state: "active" }, { text: "Check it", state: "todo" }, { text: "Open the PR", state: "todo" }]);
  expect([started.todo, started.tasks]).toEqual(["1", "0"]); // TodoWrite, on every model
  expect(agentActivity.has("T-0091")).toBe(false);
}, 60_000);

const codexPlan = { type: "item.updated", item: { id: "item_2", type: "todo_list", items: [{ text: "Read the report", completed: true }, { text: "Write the summary", completed: false }] } };

test("Codex is given its plan tool, and the task has the plan", async () => {
  const fake = fakeCli("codex", [codexPlan], `if (args[0] === "features") process.exit(0);`);
  const { plan, started } = await planWhileRunning("codex", "T-0092", fake, 2);
  expect(plan).toEqual([{ text: "Read the report", state: "done" }, { text: "Write the summary", state: "active" }]);
  expect(started.args).toContain("tools.update_plan.enabled=true");
  expect(started.todo).toBeUndefined();
}, 60_000);

test("a Codex that does not know the setting is started without it: it would refuse to run", async () => {
  const fake = fakeCli("codex", [codexPlan], `if (args.includes("tools.update_plan.enabled=true")) { console.error("Error: unknown configuration field"); process.exit(1); }`);
  const { started } = await planWhileRunning("codex", "T-0093", fake, 2);
  expect(started.args).not.toContain("tools.update_plan.enabled=true");
}, 60_000);

test("a result block followed only by a tick of the list still counts, and nothing older does", async () => {
  const say = (text: string) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
  const block = '```json\n{"status":"done","summary":"fixed it"}\n```', tick = write([["Fix it", "completed"]]);
  const work = { type: "assistant", message: { content: [{ type: "tool_use", id: "b1", name: "Bash", input: { command: "git push" } }] } };
  let n = 3;
  const ends = async (after: unknown[], result: object) => {
    const fake = fakeCli("claude", [write([["Fix it", "in_progress"]]), say(block), ...after, { type: "result", num_turns: 3, ...result }]);
    return (await planWhileRunning("claude", `T-009${++n}`, fake, 1)).out;
  };
  expect(parseResult(await ends([tick], { result: "All done." }))).toMatchObject({ status: "done", summary: "fixed it" });
  expect(parseResult(await ends([tick, work], { result: "The push was rejected." })).status).toBe("failed");
  expect(parseResult(await ends([tick], { result: '{"status":"waiting","summary":"CI runs"}' }))).toMatchObject({ status: "waiting" });
  expect(await ends([tick], { result: "API Error: overloaded", is_error: true })).toContain("API Error: overloaded");
}, 60_000);

test("a custom Codex command is neither asked nor changed", async () => {
  const fake = fakeCli("codex", [], `if (args[0] === "features") require("node:fs").writeFileSync(__dirname + "/asked", "");`);
  const custom = { ...cfg, clis: { codex: { command: ["codex", "mine"] } } } as unknown as Cfg;
  fake.go();
  await runAgent("codex", "hello", fake.dir, custom, P("logs", "runs", "custom.log"), false, {}, false);
  expect(fake.started().args).toEqual(["mine"]);
  expect(existsSync(join(fake.dir, "asked"))).toBe(false);
}, 60_000);
