// The chat assistant on Claude Code, Codex or Antigravity: who answers, and how each CLI is asked.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assistantChoices, assistantFor, assistantOrder, assistantView, codexChatCommand, codexMcpOff } from "../src/assistant";
import { BRAIN_DIR } from "../src/brain";
import { DEFAULT_ASSISTANT_MODEL } from "../src/core";
import { discuss } from "../src/discuss";
import { ATTACH_DIR, picturesIn } from "../src/server";
import { assistantPatch } from "../cloud/src/models";

const on = (...clis: string[]) => (c: string) => clis.includes(c);
const pick = (cfg: any, has = on("claude", "codex", "agy"), ready = has) => assistantChoices(cfg, has, ready).map((c) => [c.cli, c.model, c.effort].filter(Boolean).join(" "));
const order = (cfg: any, ...here: string[]) => assistantOrder(cfg, on(...here));
const claude = `claude ${DEFAULT_ASSISTANT_MODEL}`, haiku = "claude claude-haiku-5-5";

test("the assistant answers with the list, in its order; without one with what is installed, Antigravity only where it is alone", () => {
  expect(order({ assistant: { clis: ["codex", "agy", "claude"] } }, "claude")).toEqual(["codex", "agy", "claude"]);
  expect(order({ assistant: { clis: ["sh", "codex", "codex"] } }, "claude")).toEqual(["codex"]);
  expect(order({}, "claude", "codex", "agy")).toEqual(["claude", "codex"]);
  expect(order({ assistant: { clis: [] } }, "codex", "agy")).toEqual(["codex"]);
  expect(order({}, "agy")).toEqual(["agy"]);
  expect(order({})).toEqual(["claude"]);
  expect(order({ assistant: { model: "opus" } }, "codex")).toEqual(["claude", "codex"]); // saved before there was a list
  expect(order({ router: { cli: "codex" } }, "claude", "codex")).toEqual(["codex", "claude"]);
  // a wrapper of Claude Code answers with the model named for it, as before
  expect(pick({ router: { cli: "claude-work", model: "our-model", fallback: ["our-small"] } })).toEqual(["claude our-model", "claude our-small"]);
  const view = assistantView({ assistant: { clis: ["codex", "claude"], model: "opus", codex: { model: "gpt-6-luna", effort: "minimal" } } } as any);
  expect(view).toEqual({ model: "opus", clis: ["codex", "claude"], use: { claude: { model: "opus" }, codex: { model: "gpt-6-luna", effort: "minimal" }, agy: {} } });
});

test("nobody answers who is not on the list", () => {
  expect(pick({ assistant: { clis: ["codex"] } })).toEqual(["codex low"]);
  expect(pick({ assistant: { clis: ["agy"] } })).toEqual(["agy"]);
  expect(pick({ assistant: { clis: ["claude"] } })).toEqual([claude, haiku]); // a small Claude is still Claude
  expect(pick({ assistant: { clis: ["codex"] }, router: { fallback: ["haiku", "gpt-6-luna"] } })).toEqual(["codex low", "codex gpt-6-luna"]);
});

test("each on the list is tried in turn with its own model and thinking level", () => {
  expect(pick({ assistant: { clis: ["claude", "codex", "agy"], claude: { model: "opus", effort: "high" }, codex: { model: "gpt-6-luna" }, agy: { effort: "max" } } })).toEqual(["claude opus high", "codex gpt-6-luna low", "agy max", haiku]);
  expect(pick({ assistant: { clis: ["codex", "claude"], claude: { model: "haiku" } } })).toEqual(["codex low", "claude haiku", haiku]);
  // one nobody signed in to is passed over, but the first is tried: its error says what is missing
  expect(pick({ assistant: { clis: ["claude", "codex", "agy"] } }, undefined, on("agy"))).toEqual([claude, "agy", haiku]);
  expect(pick({ assistant: { clis: ["codex", "claude"] } }, undefined, on())).toEqual(["codex low"]);
  expect(pick({})).toEqual([claude, "codex low", haiku]);
  expect(pick({ assistant: { claude: { model: "haiku", effort: "max" } }, router: { fallback: ["gpt-6-luna", "gemini-4-neon"] } })).toEqual(["claude haiku max", "codex gpt-6-luna", "agy gemini-4-neon"]);
});

test("the assistant's choices as the app saves them", () => {
  expect(assistantPatch({ clis: ["codex", "sh", "claude"] })).toEqual({ clis: ["codex", "claude"] });
  expect(assistantPatch({ codex: { model: "gpt-6-luna", effort: "minimal" }, agy: { effort: "minimal" } })).toEqual({ codex: { model: "gpt-6-luna", effort: "minimal" }, agy: {} });
  expect(assistantPatch({ model: "opus", effort: "high" })).toEqual({ model: "opus", effort: "high", claude: { model: "opus", effort: "high" } }); // an app from before the list
  expect(assistantPatch({ claude: { model: "opus" } })).toEqual({ model: "opus", claude: { model: "opus" } }); // which reads Claude's there too
  expect(assistantPatch({ model: "opus", claude: { model: "" } })).toEqual({ model: "", claude: { model: "" } });
  expect(assistantPatch({ codex: { model: "rm -rf /" }, sh: { model: "x" } })).toEqual({ codex: {} });
  expect(assistantPatch("codex")).toEqual({});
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
  const cli = `import { assistantOrder } from "./src/assistant"; console.log(JSON.stringify(assistantOrder({ router: { cli: "claude-work" } })));`;
  expect(onMachine({ "claude-work": "", codex: "", agy: "" }, cli)).toEqual(["claude"]);
  expect(onMachine({ claude: "", agy: "" }, cli)).toEqual(["claude"]); // the wrapper is gone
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
  const a = assistantFor({ assistant: { clis: ["codex"] } } as any);
  const conv = await a.model.open("SYSTEM");
  const say = async (t: string, p?: any) => JSON.parse(await conv.send(t, p));
  expect(await say("one", [{ type: "image/png", data: "aGk=" }])).toEqual({ messages: 1, answers: 0, system: true, pics: 1, lean: true });
  expect(await say("two")).toEqual({ messages: 2, answers: 1, system: true, pics: 1, lean: true });
  expect((await say("OLD")).lean).toBe(false);
  await expect(conv.send("LIMIT")).rejects.toThrow("a strange failure");
  conv.close();
  expect(readdirSync(join(BRAIN_DIR, "codex"))).toEqual([]);
  expect(assistantFor({ assistant: { clis: ["codex"] } } as any, a)).toBe(a); // nothing changed: the same one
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
  const a = assistantFor({ assistant: { clis: ["agy"] } } as any);
  const conv = await a.model.open("SYSTEM");
  expect(JSON.parse(await conv.send("one"))).toEqual({ n: 1, system: true, shell: false });
  expect(JSON.parse(await conv.send("two")).n).toBe(2);
  await expect(conv.send("look", [{ type: "image/png", data: "aGk=" }])).rejects.toThrow("image"); // cli.ts asks again without it
  conv.close();
  const next = await a.model.open("SYSTEM");
  await expect(next.send("FAIL")).rejects.toThrow("a strange failure");
  next.close();
  a.cool();
  const files = () => readdirSync(join(BRAIN_DIR, "agy", ".agents", "agents")).filter((f) => f.startsWith("zeno-chat-"));
  const before = files().length;
  expect(before).toBeGreaterThan(0);
  const other = await a.model.open("SYSTEM for a task's page"); // other instructions: a file of their own, so the one a waiting process reads stays as it is
  await other.send("one");
  other.close();
  a.cool();
  expect(files().length).toBe(before + 1);
  // it reads no pictures: a question on a task's page that came with one is answered from its words
  const picture = join(ATTACH_DIR, "screen.png");
  mkdirSync(ATTACH_DIR, { recursive: true });
  writeFileSync(picture, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  const question = `What is wrong here?\nAttached files from the owner (read them):\n- ${picture}`;
  expect(picturesIn(question).length).toBe(1);
  expect(await discuss("T-9790", question, { cfg: { assistant: { clis: ["agy"] } } as any })).toMatchObject({ mode: "reply" });
  rmSync(picture);
});

posix("the next on the list answers what the first could not, and nobody off the list does", () => {
  const here = {
    codex: `await Bun.stdin.text(); console.log(JSON.stringify({ type: "turn.failed", error: { message: "codex is stuck" } })); process.exit(1);`,
    agy: `if (process.argv[2] === "login") process.exit(0);
for await (const line of console) console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "from agy", error: "" } }));`,
    claude: `process.exit(1);`,
  };
  const say = (clis: string[]) => onMachine(here, `import { mkdirSync } from "node:fs"; import { assistantFor } from "./src/assistant"; import { ROOT } from "./src/core"; mkdirSync(ROOT, { recursive: true });
const a = assistantFor({ assistant: { clis: ${JSON.stringify(clis)} } }), c = await a.model.open("SYSTEM");
const said = await c.send("hello").catch((e) => String(e.message)); c.close(); a.cool(); console.log(JSON.stringify([a.clis, said])); process.exit(0);`);
  expect(say(["codex", "agy"])).toEqual([["codex", "agy"], "from agy"]);
  expect(say(["codex"])).toEqual([["codex"], "codex is stuck"]);
});
