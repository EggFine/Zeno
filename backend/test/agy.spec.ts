import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGY_PROGRESS, agyEffortInstead, agyError, agyInitModel, agyMessages, agyModelArgs, agyPlan, agyResult, agySettingsJson, agyTextDelta, agyToolStep, agyUserMessage,
} from "../src/agy-output";
import { agyDenied, toAgyDenyRule } from "../src/gates";
import { cliCommand, mcpLaunch, parseResult, runAgent, type Launch } from "../src/runner";
import { allAccounts, accountEnv, agySignedIn, classifyFor, failoverAccount, loginArgv, loginHint, loginSpawn } from "../src/accounts";
import { AGENT_CLIS, HOME_DIR, P, allowedClis, cliName, failoverAllowed } from "../src/core";
import { addUsage, newUsage } from "../src/prompt-cache";

const RESULT_OK = '{"event":"result","result":{"conversation_id":"c1","status":"SUCCESS","response":"done ```json\\n{\\"status\\":\\"done\\"}\\n```","error":"","finished_reason":"stop"}}';
const RESULT_REGION = '{"event":"result","result":{"conversation_id":"","status":"ERROR","response":"","error":"Eligibility check failed: Your current account is not eligible for Antigravity, because it is not currently available in your location.","finished_reason":"error"}}';

test("toAgyDenyRule and agyDenied enforce hard gates and relax approvable gates on override", () => {
  const translate = (rule: string) => toAgyDenyRule(rule, "linux");
  expect(translate("Bash(gh pr merge:*)")).toBe("command(gh pr merge)");
  expect(translate("Bash(gh api repos/:*)")).toBe("command(regex:gh api repos/.*)");
  expect(translate("Bash(rm -rf /:*)")).toBe("command(regex:rm -rf /.*)");
  expect(translate("Bash(rm -rf ~:*)")).toBe("command(regex:rm -rf ~.*)");
  expect(translate("Bash(git push * main)")).toBe("command(git push)");
  expect(translate("Bash(git -C * push * main)")).toBe("command(git -C)");
  expect(translate("Bash(curl https://example.test/* --output *)")).toBe("command(regex:curl https://example\\.test/.*)");
  expect(translate("Bash(* publish)")).toBe("command(*)");
  expect(translate("command(kubectl delete)")).toBe("command(kubectl delete)");
  expect(translate("Write(/etc/*)")).toBeNull();

  const cfg = { gates: { extra: ["Bash(kubectl * delete)", "command(npm access)"] } } as any;
  const full = agyDenied(cfg, false, "linux");
  expect(full).toContain("command(gh pr merge)");
  expect(full).toContain("command(gh repo delete)");
  expect(full).toContain("command(kubectl)");

  const relaxed = agyDenied(cfg, true, "linux");
  expect(relaxed).not.toContain("command(gh pr merge)");
  expect(relaxed).toContain("command(gh repo delete)");
  expect(relaxed).toContain("command(pkill)");
  expect(relaxed).toContain("command(kubectl)");
  expect(relaxed).toContain("command(npm access)");
  const customPush = { gates: { extra: ["Bash(git push * main)"] } } as any;
  expect(agyDenied(customPush, true, "linux")).toContain("command(git push)");
});

test("agy push gates deny protected destinations and allow ordinary Git commands on POSIX", () => {
  // Model agy's documented POSIX matcher for these unquoted test commands.
  // It checks each subcommand and anchors each regex token independently.
  const denies = (line: string, override = false) => {
    return line.split(" && ").some((command) => {
      const tokens = command.split(" ");
      return agyDenied({} as any, override, "linux").some((rule) => {
        if (rule === "command(*)") return true;
        const [, regex, pattern] = rule.match(/^command\((regex:)?(.*)\)$/) ?? [];
        if (!pattern) return false;
        return pattern.split(" ").every((part, i) => tokens[i] !== undefined
          && (regex ? new RegExp(`^(?:${part})$`).test(tokens[i]!) : part === tokens[i]));
      });
    });
  };

  for (const push of [
    "git push origin main",
    "git push origin master",
    "cd . && git push origin main",
    "git push -u origin main",
    "git push origin HEAD:main --tags",
    "git -C project push -u origin main",
    "git push origin +master",
    "git push origin +agent/fix",
    "git push --force-with-lease origin agent/fix",
    "git push origin agent/fix --force-with-lease=agent/fix",
    "git -C project push origin HEAD:refs/heads/master",
    "git -C project -C nested push origin HEAD:refs/heads/main",
    "git push origin agent/fix HEAD:master",
    "git push -u --atomic --porcelain upstream +refs/heads/main",
    "git push origin --delete master",
    "git push --all upstream",
    "git push upstream --mirror",
    "git -C project push -f origin agent/fix",
    "git push origin :",
    "git push origin refs/heads/*:refs/heads/*",
    `git push origin${" --verbose".repeat(10)} master`,
    `git push origin${" --verbose".repeat(11)} agent/fix`,
    "git -C project -c a=b push origin main", "git -C project --no-pager push origin main", "git --no-pager push --force origin agent/fix",
    "git -c a=b -c c=d -C project --no-pager push origin HEAD:main", "git --git-dir=x --work-tree y push origin main",
  ]) {
    expect([push, denies(push)]).toEqual([push, true]);
    expect([push, denies(push, true)]).toEqual([push, false]);
  }
  for (const command of [
    "git status", "git checkout -b agent/fix", "zeno push", "git push origin feat+x",
    "git push origin agent/fix", "git push -u origin HEAD:agent/fix",
    "git -C project status --short", "git -C project log -1",
    "git -C project -C nested status --short",
    "git -C project push origin agent/fix", "git push origin main-docs",
    "git push origin HEAD:refs/heads/agent/main",
    `git push origin${" --verbose".repeat(10)} agent/fix`,
    "git -C project -c a=b push origin agent/fix", "git --no-pager log -n 5 -S foo -G bar -p", "rm -rf build",
  ]) {
    expect([command, denies(command)]).toEqual([command, false]);
  }
  for (const command of ["rm -rf ~", "rm -rf ~/", "rm -rf ~/work", "rm -rf /home"]) expect([command, denies(command), denies(command, true)]).toEqual([command, true, true]);
});

test("agy push gates match full command lines on Windows", () => {
  const denies = (line: string, override = false) => agyDenied({} as any, override, "win32").some((rule) => {
    const [, pattern] = rule.match(/^command\(regex:(.*)\)$/) ?? [];
    return pattern ? new RegExp(`^(?:${pattern})$`).test(line) : rule === `command(${line})`;
  });

  for (const push of [
    "git push -u origin main", "git push origin HEAD:main --tags",
    'git -C "C:/my project" push origin "HEAD:refs/heads/master"',
    "git push origin agent/fix HEAD:master", "git -C project push origin --mirror",
    "git push origin +agent/fix", "git push origin agent/fix --force-with-lease",
    "git -C project -c a=b push origin main", 'git --git-dir="C:/my project/.git" --no-pager push origin main',
  ]) {
    expect([push, denies(push)]).toEqual([push, true]);
    expect([push, denies(push, true)]).toEqual([push, false]);
  }
  expect(denies("git -C project --no-pager push origin agent/fix")).toBe(false);
  expect(denies("zeno push")).toBe(false);
  expect(denies("git status")).toBe(false);
  expect(denies("git -C project status --short")).toBe(false);
  expect(denies('git -C "C:/my project" status --short')).toBe(false);
  expect(denies("git -C project push origin agent/fix")).toBe(false);
  expect(denies("git push -u origin HEAD:agent/fix")).toBe(false);
  expect(denies("git push-extra")).toBe(false);
});

test("agy stream-json: parses init, tool steps, text deltas, result, and failures", () => {
  expect(JSON.parse(agyUserMessage("hello"))).toEqual({ event: "user", message: { content: "hello" } });
  expect(agyInitModel({ event: "init", init: { model: "gemini-4-neon-high" } })).toBe("gemini-4-neon-high");
  expect(agyToolStep({
    event: "step_update",
    step_update: { step_index: 2, state: "ACTIVE", step_type: "tool", tool_name: "run_command", tool_info: { parameters: { CommandLine: "bun test" } } },
  })).toEqual({ id: "2", state: "ACTIVE", name: "run_command", input: { CommandLine: "bun test" }, isSubagent: false });
  expect(agyToolStep({
    event: "step_update",
    step_update: { step_index: 3, state: "ACTIVE", step_type: "tool", tool_name: "invoke_subagent", subagent_info: { subagents: [] } },
  })?.isSubagent).toBe(true);
  expect(agyTextDelta({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "hi" } })).toBe("hi");

  expect(agyResult(JSON.parse(RESULT_OK))).toContain('"status":"done"');
  expect(agyError(JSON.parse(RESULT_OK))).toBeUndefined();
  expect(agyResult({ event: "step" })).toBeUndefined();
  expect(agyError(JSON.parse(RESULT_REGION))).toContain("not eligible for Antigravity");
  expect(agyMessages(`{"event":"step"}\n${RESULT_REGION}\nnoise`)).toStartWith("ERROR: Eligibility");
  expect(JSON.parse(agySettingsJson(["command(gh pr merge)"])).permissions.deny).toEqual(["command(gh pr merge)"]);
});

test("agy failures: a refused region and a missing sign-in are auth, a quota is quota", () => {
  const agy = { cli: "agy", name: "default", dir: "", default: true } as any, claude = { ...agy, cli: "claude", auth: "subscription" };
  const classify = (out: string) => classifyFor(agy, out);
  // another maker's CLI may still work from here: the task moves on to it
  expect(classify(agyMessages(RESULT_REGION))).toBe("auth");
  expect(classify('```json\n{"status":"failed","summary":"npm publish: authentication required"}\n```')).toBeNull(); // its task's words
  // what another tool says in a task's output is no sign-in of Claude's
  for (const out of ["npm publish failed: authentication required", "You are not signed in to Vercel", "authentication failed or timed out"]) expect(classifyFor(claude, out)).toBeNull();
  expect(classify("Error: No valid authentication found (none). Starting login...")).toBe("auth");
  // what 1.6.7 says without a sign-in: in its result, and on stderr
  expect(classify(agyMessages('{"event":"result","result":{"status":"ERROR","response":"","error":"authentication failed or timed out"}}'))).toBe("auth");
  expect(classify("Error: authentication required. Run 'antigravity login' or 'antigravity' to log in, then retry.")).toBe("auth");
  expect(classify("Error: not signed in; run 'antigravity login' to sign in")).toBe("auth");
  expect(classify("ERROR: quota exhausted, try again in 2h")).toBe("quota");
  const quotaOut =
    'ERROR: Individual quota reached. Resets in 2h6m7s.\n' +
    '[exit 3] error: Individual quota reached. Resets in 2h6m7s.\n' +
    'AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. Resets in 2h6m7s.","status":"RESOURCE_EXHAUSTED","error_code":429,"code_kind":"http","retryable":true}';
  // AGY_ERROR's bare JSON has a "status" field; parseResult must not mistake it for an agent result,
  // or cli.ts skips classify() and kills the task instead of parking the account on cooldown.
  expect(parseResult(quotaOut).status).toBe("failed");
  expect(classify(quotaOut)).toBe("quota");
});

test("agy command: stream-json stdin/stdout, session-only --settings with hard gates, model from config", () => {
  const cmd = cliCommand("agy", { clis: { agy: { model: "gemini-x" } } } as any);
  expect(cmd.slice(0, 6)).toEqual(["agy", "--input-format", "stream-json", "--output-format", "stream-json", "--disable-slash-commands"]);
  expect(cmd).not.toContain("--dangerously-skip-permissions");
  expect(cmd[cmd.indexOf("--model") + 1]).toBe("gemini-x");
  expect(cmd.some((c) => c.startsWith("-p"))).toBe(false);

  const settings = JSON.parse(cmd[cmd.indexOf("--settings") + 1]!);
  expect(settings.agentMode).toBe("accept-edits"); // "auto", its default, asks before it leaves the folder
  expect(settings.toolPermission).toBe("always-proceed");
  expect(settings.allowNonWorkspaceAccess).toBe(true);
  expect(settings.artifactReviewPolicy).toBe("always-proceed");
  expect(settings.permissions.deny).toContain(toAgyDenyRule("Bash(gh pr merge:*)"));
  expect(settings.permissions.deny).toEqual(agyDenied({} as any));

  const overrideCmd = cliCommand("agy", {} as any, true);
  const overrideSettings = JSON.parse(overrideCmd[overrideCmd.indexOf("--settings") + 1]!);
  expect(overrideSettings.permissions.deny).not.toContain(toAgyDenyRule("Bash(gh pr merge:*)"));
  expect(overrideSettings.permissions.deny).toContain(toAgyDenyRule("Bash(gh repo delete:*)"));
});

test("agy accounts: one sign-in per machine, asked for when nobody signed in, never used uninvited", () => {
  const a = { cli: "agy", name: "default", dir: "", default: true };
  expect(allAccounts({ accounts: [{ cli: "agy", name: "work" }] } as any, "agy")).toEqual([a]);
  expect(accountEnv(a)).toEqual({});
  expect(agySignedIn(true, () => false)).toBe(false);
  expect(agySignedIn(false, () => true)).toBe(false); // asked a moment ago
  expect(agySignedIn(true, () => true)).toBe(true);
  expect(loginArgv(a)).toEqual(["agy", "login", "--no-browser"]);
  expect(loginSpawn("agy", loginArgv(a), "linux", true)).toEqual({ argv: ["agy", "login", "--no-browser"], pty: false });
  expect(loginHint("agy")).toBe("agy login");
  expect(AGENT_CLIS).toContain("agy");
  expect(cliName("agy")).toBe("Antigravity");

  const all = () => true, out = { cli: "claude", name: "zz-none", dir: "" }, solo = { accounts: [{ cli: "claude", name: "zz-none" }, { cli: "codex", name: "zz-codex" }] } as any;
  const chosen = (...clis: string[]) => ({ ...solo, clis: { agents: { lead: clis } } });
  expect(failoverAccount(solo, out, ["claude", "codex"], (c) => c !== "codex", failoverAllowed({}, solo))).toBeNull(); // nobody chose Antigravity
  for (const order of [["claude", "agy"], ["claude", "agy", "codex"]])
    expect(failoverAccount(chosen(...order), out, allowedClis({}, chosen(...order)), all, failoverAllowed({}, chosen(...order)))?.cli).toBe("agy");
  expect(failoverAccount(chosen("agy", "codex"), a, ["agy", "codex"], all, failoverAllowed({}, chosen("agy", "codex")))?.cli).toBe("codex");
  expect(failoverAccount(chosen("agy"), a, ["agy"], all, failoverAllowed({}, chosen("agy")))).toBeNull();
});

test("agy's plan is read out of `zeno plan`, its tokens out of each answer", () => {
  const step = (CommandLine: string, name = "run_command") => agyPlan({ id: "1", state: "ACTIVE", name, input: { CommandLine }, isSubagent: false });
  expect(step(`zeno plan "[x] 读 \\"失败\\" 的测试" '[>] 改好它' "[ ] 开 PR"`)).toEqual([
    { text: '读 "失败" 的测试', state: "done" }, { text: "改好它", state: "active" }, { text: "开 PR", state: "todo" }]);
  const shown = AGY_PROGRESS.match(/`(zeno plan .*)`/)![1]!;
  expect(step(shown)?.map((i) => i.state)).toEqual(["done", "active", "todo"]);
  expect(step("zeno plan")).toBeUndefined();
  expect(step('echo zeno plan "[x] a"')).toBeUndefined();
  expect(step('zeno plan "[x] a"', "write_file")).toBeUndefined();
  const u = newUsage();
  const answer = (input_tokens: number, cache_read_tokens: number) => addUsage(u, { event: "step_update", step_update: { state: "DONE", step_type: "agent_response", usage: { input_tokens, cache_read_tokens } } });
  answer(400, 600); answer(100, 1900);
  addUsage(u, { event: "result", result: { usage: { input_tokens: 500, cache_read_tokens: 2500 } } }); // the sum, not one more request
  expect([u.total, u.cached, u.first]).toEqual([3000, 2500, { total: 1000, cached: 600 }]);
});

test("agy gets one thinking level, and the nearest one when the model has not the one chosen", () => {
  expect(agyModelArgs("gemini-4-neon-high", "low")).toEqual(["--model", "gemini-4-neon", "--effort", "low"]); // it refuses both
  expect(agyModelArgs("gemini-4-neon-high")).toEqual(["--model", "gemini-4-neon-high"]);
  expect(agyModelArgs("", "max")).toEqual(["--effort", "max"]);
  expect(agyModelArgs()).toEqual([]);
  // the words of agy 1.6.7
  expect(agyEffortInstead('ERROR: invalid model selection (--model "" --effort "max"): gemini-4-neon has no "max" effort (available: low, medium, high, xhigh)')).toBe("xhigh");
  expect(agyEffortInstead('gemini-4-carbon has no "xhigh" effort (available: low, medium, high)')).toBe("high");
  expect(agyEffortInstead('invalid model selection (--model "gemini-pro-orchestrator" --effort "low"): --effort is not supported for model "gemini-pro-orchestrator"')).toBe("");
  expect(agyEffortInstead('invalid model selection (--model "nope" --effort ""): model nope is not recognized')).toBeUndefined();
});

test("agy gets the shared MCP servers in a private folder of its workspace, which goes when the run ends", async () => {
  const cfg = { mcp_servers: [{ name: "docs", type: "http", url: "https://mcp.example.com", headers: { Authorization: "Bearer ${DOCS_KEY}" } }, { name: "local", type: "stdio", command: "node", args: ["server.js"], env: { KEY: "${DOCS_KEY}" } }] } as any;
  const { args, env, file } = await mcpLaunch("agy", cfg, { DOCS_KEY: "s3cret" });
  try {
    expect(args).toEqual(["--add-dir", file!]);
    expect(JSON.stringify([args, env])).not.toContain("s3cret");
    expect(JSON.parse(readFileSync(join(file!, ".agents", "mcp_config.json"), "utf8"))).toEqual({ mcpServers: {
      docs: { serverUrl: "https://mcp.example.com", headers: { Authorization: "Bearer s3cret" } },
      local: { command: "node", args: ["server.js"], env: { KEY: "s3cret" } } } });
  } finally { rmSync(file!, { recursive: true, force: true }); }
});

test.skipIf(process.platform === "win32")("runAgent streams a 200 KB prompt over agy stream-json stdin with no temp files", async () => {
  const bin = mkdtempSync(join(tmpdir(), "zeno-agy-"));
  // a fake agy: reads the NDJSON user message from stdin, checks the full prompt arrived, prints init + step_update + result
  writeFileSync(join(bin, "agy"), `#!/usr/bin/env bun
const line = (await Bun.stdin.text()).trim();
if (process.argv.includes("max")) {
  console.log(JSON.stringify({ event: "result", result: { status: "ERROR", response: "", error: 'invalid model selection (--model "" --effort "max"): gemini-4-neon has no "max" effort (available: low, medium, high, xhigh)' } }));
  process.exit(1);
}
const msg = JSON.parse(line);
const content = msg?.event === "user" && typeof msg?.message?.content === "string" ? msg.message.content : "";
console.log(JSON.stringify({ event: "init", init: { model: "gemini-4-neon-high" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 1, state: "ACTIVE", step_type: "tool", tool_name: "run_command", tool_info: { parameters: { CommandLine: "bun test" } } } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 1, state: "DONE", step_type: "tool", tool_name: "run_command" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 2, state: "DONE", step_type: "agent_response", usage: { input_tokens: 400, cache_read_tokens: 600 } } }));
const r = content.endsWith("END-OF-PROMPT") ? "ok " + content.length : "missing";
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: r, error: "" } }));
`);
  chmodSync(join(bin, "agy"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    const prompt = "x".repeat(200_000) + " END-OF-PROMPT"; // past Linux's 128 KB single-argument limit
    const launch: Launch = { prompt }, cfg = { clis: { agy: { effort: "max" } }, mcp_servers: [{ name: "local", type: "stdio", command: "node" }] } as any;
    const out = await runAgent("agy", launch, tmpdir(), cfg, P("logs", "runs", "T-9999-1234567890-agy.log"));
    expect(out.trim()).toBe(`ok ${prompt.length}`);
    expect(launch.usage!.total).toBe(1000);
    expect(readFileSync(P("logs", "runs", "T-9999-1234567890-agy.log"), "utf8")).toContain("[started again with thinking level xhigh]");
    expect(readdirSync(join(HOME_DIR, "run")).filter((f) => f.startsWith("agy-"))).toEqual([]); // the folder with the MCP keys is gone
  } finally { process.env.PATH = path; }
});
