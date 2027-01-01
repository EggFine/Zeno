// The chat assistant on Claude Code, Codex or Antigravity: who answers, and how each CLI is asked.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assistantChoices, assistantCli, assistantFor, assistantView, codexChatCommand, codexMcpOff } from "../src/assistant";
import { BRAIN_DIR } from "../src/brain";
import { DEFAULT_ASSISTANT_MODEL } from "../src/core";
import { assistantPatch } from "../cloud/src/models";

const on = (...clis: string[]) => (c: string) => clis.includes(c);
const pick = (cfg: any, has = on("claude", "codex", "agy"), ready = has) => assistantChoices(cfg, has, ready).map((c) => [c.cli, c.model, c.effort].filter(Boolean).join(" "));

test("the assistant runs on the CLI chosen for it, else on the first that is installed", () => {
  expect(assistantCli({} as any, on("claude", "codex"))).toBe("claude");
  expect(assistantCli({} as any, on("codex"))).toBe("codex");
  expect(assistantCli({} as any, on("agy"))).toBe("agy");
  expect(assistantCli({} as any, on())).toBe("claude");
  expect(assistantCli({ assistant: { model: "opus" } } as any, on("codex"))).toBe("claude"); // saved before there was a choice
  expect(assistantCli({ assistant: { cli: "codex" } } as any, on("claude"))).toBe("codex");
  expect(assistantCli({ assistant: { cli: "sh" } } as any, on("claude"))).toBe("claude");
  expect(assistantCli({ router: { cli: "codex" } } as any, on("claude", "codex"))).toBe("codex");
  // a wrapper of Claude Code answers with the model named for it, as before
  expect(pick({ router: { cli: "claude-work", model: "our-model", fallback: ["our-small"] } })).toEqual(["claude our-model", "claude our-small"]);
  expect(assistantView({ assistant: { cli: "codex", model: "gpt-6-luna", effort: "minimal" } } as any)).toEqual({ cli: "codex", model: "gpt-6-luna", effort: "minimal" });
});

test("another CLI answers when the chosen one cannot, but only one somebody signed in to, and never Antigravity uninvited", () => {
  const claude = `claude ${DEFAULT_ASSISTANT_MODEL}`, haiku = "claude claude-haiku-5-5";
  expect(pick({})).toEqual([claude, haiku, "codex low"]);
  expect(pick({}, on("claude"))).toEqual([claude, haiku]);
  expect(pick({}, on("claude", "codex"), on("claude"))).toEqual([claude, haiku]); // Codex is installed, nobody signed in
  expect(pick({ assistant: { cli: "codex" } })).toEqual(["codex low", haiku]);
  expect(pick({ assistant: { cli: "codex", model: "gpt-6-luna", effort: "high" } })).toEqual(["codex gpt-6-luna high", haiku]);
  expect(pick({ assistant: { cli: "agy" } })).toEqual(["agy", haiku, "codex low"]);
  expect(pick({ assistant: { cli: "claude", model: "haiku", effort: "max" }, router: { fallback: ["gpt-6-luna", "gemini-4-neon"] } })).toEqual(["claude haiku max", "codex gpt-6-luna", "agy gemini-4-neon"]);
});

test("a switch to another CLI drops the model and thinking level of the last one", () => {
  expect(assistantPatch({ cli: "codex" }, { cli: "claude" })).toEqual({ cli: "codex", model: "", effort: "" });
  expect(assistantPatch({ cli: "codex", model: "gpt-6-luna", effort: "minimal" }, { cli: "claude" })).toEqual({ cli: "codex", model: "gpt-6-luna", effort: "minimal" });
  expect(assistantPatch({ cli: "codex", effort: "high" }, { cli: "codex" })).toEqual({ cli: "codex", effort: "high" });
  expect(assistantPatch({ model: "opus" })).toEqual({ model: "opus" }); // an app from before the choice
  expect(assistantPatch({ model: "opus" }, { cli: "codex" })).toEqual({ cli: "claude", model: "opus", effort: "" });
  expect(assistantPatch({ effort: "high" }, { cli: "codex" })).toEqual({ effort: "high" });
  expect(assistantPatch({ cli: "rm -rf", effort: "minimal" })).toEqual({});
});

test("Codex answers without tools, and no picture swallows the word after it", () => {
  const cmd = codexChatCommand({ model: "", effort: "low" }, ["/a.png", "/b.png"]);
  expect(cmd.slice(0, 7)).toEqual(["codex", "exec", "-i", "/a.png", "-i", "/b.png", "--json"]);
  expect(cmd.join(" ")).toContain("--sandbox read-only");
  expect(cmd.join(" ")).toContain("--disable shell_tool");
  expect(cmd.at(-1)).toBe("-");
  expect(codexChatCommand({ model: "gpt-6-luna", effort: "" }, [], false)).not.toContain("--ephemeral");
});

// ---------------------------------------------------------------- with fake CLIs

const bin = mkdtempSync(join(tmpdir(), "zeno-assistant-")), path = process.env.PATH;
const fake = (name: string, code: string) => { writeFileSync(join(bin, name), `#!/usr/bin/env bun\n${code}`); chmodSync(join(bin, name), 0o755); };
beforeAll(() => { process.env.PATH = `${bin}:${path}`; });
afterAll(() => { process.env.PATH = path; rmSync(bin, { recursive: true, force: true }); });
const posix = test.skipIf(process.platform === "win32");

/** What `code` prints on a machine that has only these commands: `Bun.which` keeps to the PATH its process started with. */
function onMachine(clis: Record<string, string>, code: string): any {
  const only = mkdtempSync(join(tmpdir(), "zeno-only-"));
  try {
    for (const [name, text] of Object.entries(clis)) { writeFileSync(join(only, name), `#!${process.execPath}\n${text}`); chmodSync(join(only, name), 0o755); }
    const run = Bun.spawnSync([process.execPath, "--preload", "./test/preload.ts", "--eval", code], { cwd: join(import.meta.dir, ".."), env: { ...process.env, PATH: only } });
    return JSON.parse(run.stdout.toString().trim().split("\n").at(-1) || JSON.stringify(run.stderr.toString()));
  } finally { rmSync(only, { recursive: true, force: true }); }
}

posix("with Claude Code under another name, nobody else answers uninvited", () => {
  const cli = `import { assistantCli } from "./src/assistant"; console.log(JSON.stringify(assistantCli({ router: { cli: "claude-work" } })));`;
  expect(onMachine({ "claude-work": "", codex: "", agy: "" }, cli)).toBe("claude");
  expect(onMachine({ claude: "", agy: "" }, cli)).toBe("claude"); // the wrapper is gone
});

posix("Codex starts without the MCP servers of the owner's own work", () => {
  writeFileSync(join(bin, "config.toml"), `model = "x"\n[mcp_servers.linear]\ncommand = "a"\n[mcp_servers."a b"]\ncommand = "b"\n`);
  expect(codexMcpOff(bin)).toEqual(["-c", "mcp_servers.linear.enabled=false"]);
  expect(codexMcpOff(join(bin, "nowhere"))).toEqual([]);
});

posix("with Antigravity the only CLI here, cards are judged and messages routed by it, and with none nothing breaks", () => {
  const both = `import { mkdirSync } from "node:fs"; import { ask, quickAsk } from "./src/runner"; import { P, ROOT } from "./src/core"; mkdirSync(ROOT, { recursive: true });
console.log(JSON.stringify([await ask("judge this", { judge: { model: "opus" } }, P("judge.log")), await quickAsk("route this", {}, P("route.log"))]));`;
  expect(onMachine({}, both)).toEqual([null, null]);
  expect(onMachine({ agy: `if (process.argv[2] === "login") process.exit(0);
for await (const line of console) { console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: JSON.stringify({ model: process.argv.includes("--model") }), error: "" } })); break; }` }, both))
    .toEqual([{ model: false }, { model: false }]); // a Claude model is not for it
});

posix("Codex gets the whole conversation with each message, the pictures as files that go again, and an older one fewer flags", async () => {
  fake("codex", `import { existsSync } from "node:fs";
const a = process.argv.slice(2), text = await Bun.stdin.text();
if (a.includes("--ephemeral") && text.includes("OLD")) { console.error("error: unexpected argument '--ephemeral' found"); process.exit(2); }
if (text.includes("LIMIT")) { console.log(JSON.stringify({ type: "turn.failed", error: { message: "a strange failure" } })); process.exit(1); }
const pics = a.flatMap((x, i) => (a[i - 1] === "-i" ? [x] : []));
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify({ messages: text.split("# Message").length - 1, answers: text.split("# Your answer").length - 1, system: text.startsWith("SYSTEM"), pics: pics.filter((p) => existsSync(p)).length, lean: a.includes("--ephemeral") }) } }));`);
  const a = assistantFor({ assistant: { cli: "codex" }, router: { fallback: [] } } as any);
  const conv = await a.model.open("SYSTEM");
  const say = async (t: string, p?: any) => JSON.parse(await conv.send(t, p));
  expect(await say("one", [{ type: "image/png", data: "aGk=" }])).toEqual({ messages: 1, answers: 0, system: true, pics: 1, lean: true });
  expect(await say("two")).toEqual({ messages: 2, answers: 1, system: true, pics: 1, lean: true });
  expect((await say("OLD")).lean).toBe(false);
  await expect(conv.send("LIMIT")).rejects.toThrow("a strange failure");
  conv.close();
  expect(readdirSync(join(BRAIN_DIR, "codex"))).toEqual([]);
  expect(assistantFor({ assistant: { cli: "codex" }, router: { fallback: [] } } as any, a)).toBe(a); // nothing changed: the same one
});

posix("Antigravity keeps one process per conversation, with its instructions in an agent of their own", async () => {
  fake("agy", `import { readFileSync } from "node:fs";
const a = process.argv.slice(2), md = readFileSync(".agents/agents/" + a[a.indexOf("--agent") + 1] + ".md", "utf8"), deny = JSON.parse(a[a.indexOf("--settings") + 1]).permissions.deny;
let n = 0;
for await (const line of console) {
  const text = JSON.parse(line).message.content;
  const result = text === "FAIL" ? { status: "ERROR", response: "", error: "a strange failure" } : { status: "SUCCESS", response: JSON.stringify({ n: ++n, system: md.includes("SYSTEM") && md.includes("tools: []"), shell: !deny.includes("command(*)") }), error: "" };
  console.log(JSON.stringify({ event: "result", result }));
}`);
  const a = assistantFor({ assistant: { cli: "agy" }, router: { fallback: [] } } as any);
  const conv = await a.model.open("SYSTEM");
  expect(JSON.parse(await conv.send("one"))).toEqual({ n: 1, system: true, shell: false });
  expect(JSON.parse(await conv.send("two")).n).toBe(2);
  await expect(conv.send("look", [{ type: "image/png", data: "aGk=" }])).rejects.toThrow("image"); // cli.ts asks again without it
  conv.close();
  const next = await a.model.open("SYSTEM");
  await expect(next.send("FAIL")).rejects.toThrow("a strange failure");
  next.close();
  a.cool();
  expect(existsSync(join(BRAIN_DIR, "agy", ".agents", "agents", "zeno-chat.md"))).toBe(true);
});
