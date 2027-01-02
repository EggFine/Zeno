// The judge must run on a usable account like a task does: the bare default login sat on a quota cooldown and
// every judge call came back empty, so each decision card reached the owner as a judge "error" (2026-11-27 →).
import { expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accounts, onAccounts, usable } from "../src/accounts";
import { P } from "../src/core";
import { ask, quickAsk } from "../src/runner";

const dir = mkdtempSync(join(tmpdir(), "judge-ask-"));
mkdirSync(P("journal"), { recursive: true }); // reportFailure journals the cooldown
const cfg = (names: string[]) => ({ accounts: names.map((name) => ({ cli: "claude", name, dir: join(dir, name) })) }) as any;

test("onAccounts moves to the next account when the first hits its usage limit, and parks the first", async () => {
  const c = cfg(["judge-sub", "judge-spare"]);
  const seen: string[] = [];
  const attempt = async (a: { name: string }) => {
    seen.push(a.name);
    return a.name === "judge-sub" ? { result: null, output: "Claude AI usage limit reached" } : { result: { verdict: "hold", answer: "A" }, output: "" };
  };
  expect(await onAccounts(c, "claude", attempt)).toEqual({ verdict: "hold", answer: "A" });
  expect(seen).toEqual(["judge-sub", "judge-spare"]);
  const [sub, spare] = accounts(c, "claude");
  expect(usable(sub)).toBe(false);
  expect(usable(spare)).toBe(true);
  seen.length = 0;
  await onAccounts(c, "claude", attempt); // the next call starts on the spare
  expect(seen).toEqual(["judge-spare"]);
});

test("onAccounts does not try other accounts after a miss that is not an account wall", async () => {
  let calls = 0;
  expect(await onAccounts(cfg(["judge-a", "judge-b"]), "claude", async () => { calls++; return { result: null, output: "I am not sure." }; })).toBeNull();
  expect(calls).toBe(1);
});

test("onAccounts still tries the first account when every account is parked", async () => {
  const c = cfg(["judge-x"]);
  await onAccounts(c, "claude", async () => ({ result: null, output: "usage limit reached" }));
  let calls = 0;
  expect(await onAccounts(c, "claude", async () => { calls++; return { result: 1, output: "" }; })).toBe(1);
  expect(calls).toBe(1);
});

/** Runs `call` with CLIs that all answer `text`: the commands that were started, and what came of it. */
async function answered(text: string, call: () => Promise<unknown>) {
  const cmds: string[][] = [];
  const spies = [spyOn(Bun, "which").mockImplementation((c: string) => c), spyOn(Bun, "spawn").mockImplementation(((cmd: string[]) => {
    if (!cmd.includes("--version")) cmds.push(cmd);
    return { stdout: new Response(text).body, stderr: new Response("").body, exited: Promise.resolve(0), exitCode: 0, kill() {} };
  }) as any)];
  try { return { result: await call(), cmds }; } finally { for (const s of spies) s.mockRestore(); }
}
const ALL = ["claude", "codex", "agy"], ruling = '{"verdict":"hold","answer":"A"}';
const judge = (own: object, more: object = {}) => ({ accounts: ALL.map((cli) => ({ cli, name: `ask-${cli}`, dir: join(dir, `ask-${cli}`) })), judge: own, ...more }) as any;
const rule = (c: any, text = ruling) => answered(text, () => ask("Merge it?", c, join(dir, "ask.log")));
/** The model each started CLI was told to use. */
const model = (cmd: string[]) => cmd[Math.max(cmd.indexOf("-m"), cmd.indexOf("--model")) + 1];

test("the judge runs on the model chosen for it, with every CLI", async () => {
  for (const cli of ["claude", "codex"]) {
    const { result, cmds } = await rule(judge({ cli, model: "my-judge" }));
    expect(result).toEqual({ verdict: "hold", answer: "A" });
    expect([cmds.length, model(cmds[0]!)]).toEqual([1, "my-judge"]);
  }
  // Codex's own choice stands without one, and a model chosen for another CLI, or left from when Claude was the judge, is not for Codex
  const none = (await rule(judge({ cli: "codex" }))).cmds[0]!, other = (await rule(judge({ cli: "claude", model: "my-judge" }, { clis: { preference: ["codex"] } }))).cmds[0]!,
    left = (await rule(judge({ cli: "codex", model: "claude-opus-5-6" }))).cmds[0]!;
  for (const cmd of [none, other, left]) { expect(cmd.join(" ")).toContain("codex exec"); expect(cmd).not.toContain("-m"); expect(cmd.at(-1)).toBe("-"); }
});

test("a ruling or a plan is read behind words with braces in them", async () => {
  const text = `The option \`{ id }\` is the safer one.\n\n${ruling}\n`, c = judge({ cli: "codex" });
  expect((await rule(c, text)).result).toEqual({ verdict: "hold", answer: "A" });
  expect((await answered(text, () => quickAsk("Who?", c, join(dir, "quick.log")))).result).toEqual({ verdict: "hold", answer: "A" });
  // cut off: no ruling, and none that it quotes
  for (const cut of [`{"verdict":"hold","options":[{"a":1}, `, `{"verdict":"hold","why":"it quotes\n{"verdict":"approve"}`, `So: {"verdict":"hold","why":"it quotes\n{"verdict":"approve"}`])
    expect((await rule(c, cut)).result).toBeNull();
});
