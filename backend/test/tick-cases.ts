// Runs whole ticks in a child process with a fake agent, account and machine: each case sets what the agent returns and
// reads the task files afterwards.
import { expect, test } from "bun:test";
import { resolve } from "node:path";

const setup = `
  import { mock } from "bun:test";
  import assert from "node:assert/strict";
  import { existsSync, mkdirSync, writeFileSync } from "node:fs";
  const core = { ...await import("./src/core") };
  const accounts = { ...await import("./src/accounts") };
  const resources = { ...await import("./src/resources") };
  const github = { ...await import("./src/github") };
  const runner = { ...await import("./src/runner") };
  const { claudeDisallowed } = await import("./src/gates");
  const { P, readDoc, writeDoc, list } = core;
  for (const d of ["agents", "journal", "fleet/hosts", "tasks/inbox", "tasks/active", "decisions/closed"]) mkdirSync(P(d), { recursive: true });
  let here = "worker", onPush = () => true;
  mock.module("./src/core", () => ({ ...core, _commitPush: async (msg) => onPush(msg), hostName: () => here, hostCaps: () => ["host:" + here, "cli:bun"] }));
  const account = { cli: "bun", name: "one", dir: P("account") };
  mock.module("./src/accounts", () => ({ ...accounts, pickAccount: () => account, taskAccount: () => account, failoverAccount: () => null,
    reportFailure: async () => {}, reportNetworkBlock: async () => {}, pendingLoginIds: () => new Set(), retryLogins: async () => {} }));
  mock.module("./src/resources", () => ({ ...resources, sample: () => ({ loadRatio: 0 }), allowedParallel: () => 1, canRunHeavy: () => true, ensureDisk: async () => {} }));
  mock.module("./src/github", () => ({ ...github, githubStarved: async () => ({ starved: false }) }));
  let reply;
  const prompts = [], refused = [];
  mock.module("./src/runner", () => ({ ...runner, runAgent: async (_cli, { prompt }, _cwd, _cfg, _log, gate) => {
    prompts.push(prompt); refused.push(claudeDisallowed({}, gate).includes("Bash(cargo publish:*)"));
    return "\`\`\`json\\n" + JSON.stringify(reply) + "\\n\`\`\`";
  } }));
  const { tick } = await import("./src/cli");
  const cfg = { fleet: { primary: "primary" }, clis: { bun: {} } };
  const file = (dir, id) => P("tasks", dir, id + ".md");
  const beat = (host) => writeFileSync(P("fleet/hosts", host + ".json"), JSON.stringify({ host, caps: ["host:" + host, "cli:bun"], seen: core.now(), busy: 0, version: "1" }));
  beat("worker"); beat("macbook");
  const put = (id, extra, body) => writeDoc(file("inbox", id), { id, title: "Publish foo", agent: "lead", cli: "bun", planned: "yes", created: core.now(), origin: "owner", ...extra }, body);
  const run = async (r) => { reply = r; await tick(cfg, false); };
`;

/** For cases that depend on how a run ended: the real runAgent reads a fake CLI. `ends(cli, events)` gives a task one such
 *  run and tells where the task is then, and for what its account was set aside. With `stderr` the CLI breaks off; one that
 *  `stays` open prints nothing more, and the watch on quiet runs stops it. */
export const fakeCli = `
  import { readFileSync, unlinkSync } from "node:fs";
  const parked = [];
  let as = "", play = {}, runs = 0, runLog = "";
  // the watch looks every 30 seconds: here as soon as the last event was read, however long the CLI takes to start
  const every = globalThis.setInterval, quiet = { type: "quiet" };
  globalThis.setInterval = (f, ms, ...more) => ms !== 30_000 ? every(f, ms, ...more)
    : every(() => { if (play.stays && readFileSync(runLog, "utf8").includes(JSON.stringify(quiet))) f(); }, 20);
  mock.module("./src/accounts", () => ({ ...accounts, pickAccount: () => account, taskAccount: () => account, failoverAccount: () => null,
    reportFailure: async (_a, kind) => void parked.push(kind), reportNetworkBlock: async () => {}, pendingLoginIds: () => new Set(), retryLogins: async () => {} }));
  const script = 'const { events, stderr, stays } = JSON.parse(process.env.PLAY); for (const e of events) console.log(JSON.stringify(e)); if (stderr !== undefined) { process.stderr.write(stderr); process.exitCode = 1; } if (stays) setInterval(() => {}, 1000);';
  mock.module("./src/runner", () => ({ ...runner, runAgent: (_cli, launch, cwd, _cfg, log, gate, env) => {
    account.cli = as; runLog = log;
    const command = [process.execPath, "-e", script, "--", as === "codex" ? "--json" : "stream-json"];
    return runner.runAgent(as, launch, cwd, { clis: { stall_minutes: 0.001, stall_background_minutes: 0.001, [as]: { command } } }, log, gate, { ...env, PLAY: JSON.stringify(play) });
  } }));
  const ends = async (cli, events, stderr, stays = false) => {
    const id = "T-" + (9700 + ++runs);
    as = cli; play = { events: stays ? [...events, quiet] : events, stderr, stays }; account.cli = "bun";
    put(id, {}, "publish it");
    await tick({ ...cfg, fleet: { ...cfg.fleet, max_attempts: 1 } }, false);
    const task = ["inbox", "active", "waiting", "blocked", "done", "failed"].find((d) => existsSync(file(d, id)));
    for (const f of list(P("tasks", "inbox"), /^T-/)) unlinkSync(f); // the next tick is for the next run
    return { task, parked: parked.splice(0) };
  };
  const block = (status, summary, more = {}) => "\`\`\`json\\n" + JSON.stringify({ status, summary, ...more }) + "\\n\`\`\`";
  const tool = (name, input = {}) => ({ type: "assistant", message: { content: [{ type: "tool_use", id: "t-" + name, name, input }] } });
  const result = (text, more = {}) => ({ type: "result", num_turns: 3, result: text, ...more });
  const says = {
    claude: (text) => ({ type: "assistant", message: { content: [{ type: "text", text }] } }),
    codex: (text) => ({ type: "item.completed", item: { type: "agent_message", text } }),
    agy: (text) => ({ event: "step_update", step_update: { step_type: "agent_response", text_delta: text } }),
  };
  const step = {
    claude: tool("Bash", { command: "npm test" }),
    codex: { type: "item.started", item: { type: "command_execution", command: "npm test" } },
    agy: { event: "step_update", step_update: { step_index: 2, state: "ACTIVE", step_type: "tool", tool_name: "run_command" } },
  };
`;

export function tickCases(cases: Record<string, string>) {
  for (const [name, body] of Object.entries(cases)) test.concurrent(name, async () => {
    const proc = Bun.spawn([process.execPath, "--preload", "./test/preload.ts", "--eval", `${setup}${body}\n    process.exit(0);`],
      { cwd: resolve(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" });
    expect(await new Response(proc.stderr).text()).toBe("");
    expect(await proc.exited).toBe(0);
  }, 120_000);
}
