// Which model a member runs on and how hard it thinks (Settings → Members), and a choice the owner makes for one task.
import { afterAll, expect, spyOn, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { writeOp } from "../cloud/src/tools";
import { runWithPatch, validModel } from "../cloud/src/models";
import { loadConfig, modelLabel, P, runConfig, runWith } from "../src/core";
import { cliCommand } from "../src/runner";
import { clisPatch, saveSettings, settingsView } from "../src/server";

// Where Antigravity is the only CLI it is the default; a release is tested on such a machine too before it updates.
const which = Bun.which, noAgy = spyOn(Bun, "which").mockImplementation((c, o) => (c === "agy" ? null : which(c, o)));
afterAll(() => { noAgy.mockRestore(); });
const cfg = { clis: { claude: { effort: "low" }, codex: { model: "gpt-x" }, members: { lead: { claude: { model: "sonnet", effort: "high" } } } } } as any;
const flags = (cli: string, meta: Record<string, string>) => cliCommand(cli, runConfig(cfg, meta, cli)).join(" ");

test("a task's own choice comes first, then its member's, then everyone's", () => {
  expect(runWith(cfg, { agent: "lead" }, "claude")).toEqual({ model: "sonnet", effort: "high" });
  expect(runWith(cfg, { agent: "reporter" }, "claude")).toEqual({ model: undefined, effort: "low" });
  expect(runWith(cfg, { agent: "lead", ask_model: "fable", ask_effort: "max" }, "claude")).toEqual({ model: "fable", effort: "max" });
  expect(runWith(cfg, { agent: "lead", ask_model: "fable" }, "codex").model).toBe("gpt-x"); // named for the other CLI
  expect(runWith(cfg, {}, "claude").model).toBe("sonnet"); // a task without an agent is the lead's
});

test("the choice reaches each CLI as its own flags; without one nothing is added", () => {
  expect(flags("claude", { agent: "lead" })).toContain("--model sonnet --effort high");
  expect(flags("codex", { agent: "lead", ask_effort: "xhigh" })).toContain('-m gpt-x -c model_reasoning_effort="xhigh"');
  const plain = cliCommand("claude", runConfig({} as any, {}, "claude"));
  expect(plain[plain.indexOf("--model") + 1]).toBe("claude-opus-5-6");
  expect(plain).not.toContain("--effort");
});

test("only a plain model id and a known level are taken: they end up on a command line", () => {
  for (const m of ["opus", "claude-opus-5-6", "claude-opus-5-6[1m]", "us.anthropic.claude-opus-5-6-v1:0", "openai/gpt-x"]) expect(validModel(m)).toBe(true);
  for (const m of ["", "--help", "a b", "x;calc", "x&calc", "x|y", "%PATH%", "$(id)", "x\ny", "a".repeat(101), 7]) expect(validModel(m)).toBe(false);
  expect(runWithPatch("claude", { model: "x & calc", effort: "ultra", command: ["rm"] })).toEqual({});
  expect(runWithPatch("claude", { model: "", effort: "" })).toEqual({ model: "", effort: "" }); // back to the default
  expect(clisPatch({ claude: { model: "opus", command: ["sh"], permission_mode: "x" }, timeout_minutes: 1, members: { "../x": { claude: { model: "opus" } }, lead: { claude: { effort: "max" }, sh: {} } } }))
    .toEqual({ claude: { model: "opus" }, timeout_minutes: 10, members: { lead: { claude: { effort: "max" } } } }); // one minute would end every run
});

test("a choice saved in the app is in force and shown, and can be taken back", async () => {
  mkdirSync(P("agents", "lead"), { recursive: true });
  writeFileSync(P("agents", "lead", "profile.md"), "# Lead\n");
  try {
    await saveSettings({ clis: { members: { lead: { claude: { model: "haiku", effort: "medium" } } } }, assistant: { model: "opus" } });
    expect(runWith(loadConfig(), { agent: "lead" }, "claude")).toEqual({ model: "haiku", effort: "medium" });
    const view = settingsView();
    expect(view.effective.agents.find((a) => a.id === "lead")!.use.claude).toEqual({ model: "haiku", effort: "medium" });
    expect(view.effective.assistant).toMatchObject({ model: "opus", use: { claude: { model: "opus" }, codex: {}, agy: {} } }); // an app from before the list reads and writes Claude's alone
    expect(view.effective.agents.find((a) => a.id === "lead")).toMatchObject({ clis: ["claude", "codex"], follows: true });
    expect([view.effective.clis, view.effective.clis_auto]).toEqual([["claude", "codex"], true]);
    await saveSettings({ clis: { preference: ["codex", "agy"], agents: { lead: ["claude", "sh", "claude"] } }, assistant: { clis: ["codex"], codex: { effort: "high" } } });
    const own = settingsView().effective;
    expect([own.clis, own.clis_auto, own.agents.find((a) => a.id === "lead")?.clis, own.agents.find((a) => a.id === "lead")?.follows]).toEqual([["codex", "agy"], undefined, ["claude"], undefined]);
    expect(own.assistant).toMatchObject({ clis: ["codex"], use: { claude: { model: "opus" }, codex: { effort: "high" } } });
    await saveSettings({ clis: { agents: { lead: [] } } }); // back to the one for all
    expect(settingsView().effective.agents.find((a) => a.id === "lead")).toMatchObject({ clis: ["codex", "agy"], follows: true });
    expect((settingsView().current as any).clis.agents).toEqual({}); // an app from before that order lays what it finds here over the rest
    await saveSettings({ assistant: { model: "sonnet" } }); // such an app changes the assistant's model, and finds its own choice again
    expect([(settingsView().current as any).assistant.model, settingsView().effective.assistant.use.claude.model]).toEqual(["sonnet", "sonnet"]);
    await saveSettings({ clis: { preference: [] } });
    expect(settingsView().effective).toMatchObject({ clis: ["claude", "codex"], clis_auto: true, clis_usual: ["claude", "codex"] });
    expect(view.options.models).toMatchObject({ default: "Opus 5.6", assistant: "Sonnet 5.6" });
    await saveSettings({ clis: { members: { lead: { claude: { model: "" } } } } });
    expect(runWith(loadConfig(), { agent: "lead" }, "claude")).toEqual({ model: undefined, effort: "medium" });
  } finally { rmSync(P("settings.json"), { force: true }); }
});

test("the owner can name a model for one task in the chat", () => {
  const st = { read: () => "" } as any;
  expect(writeOp("create_task", { title: "Redraw it", model: "opus", effort: "max" }, st)).toMatchObject({ model: "opus", effort: "max" });
  expect(writeOp("create_task", { title: "Redraw it", model: "x; rm", effort: "loads" }, st)).not.toHaveProperty("model");
  expect(modelLabel("opus")).toBe("Opus");
});
