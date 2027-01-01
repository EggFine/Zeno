// The order for every member (Settings → Members) also holds for the team's own calls: one left off it is not asked to plan
// a task or to rule on a card, and an outage is told by the CLIs that somebody may run on.
import { afterEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reportFailure } from "../src/accounts";
import { HOME_DIR, P, teamClis } from "../src/core";
import * as notifications from "../src/notify";
import { ask, quickAsk } from "../src/runner";

const dir = mkdtempSync(join(tmpdir(), "team-clis-")), log = join(dir, "x.log");
const ALL = ["claude", "codex", "agy"];
const account = (cli: string) => ({ cli, name: `team-${cli}`, dir: join(dir, cli) });
const cfg = (clis: object = {}, more: object = {}) => ({ accounts: ALL.map(account), clis, ...more }) as any;
const spies: { mockRestore(): void }[] = [];
afterEach(() => { for (const s of spies.splice(0)) s.mockRestore(); });

/** The CLIs started, in order, when each of them answers nothing of use. */
async function asked(run: () => Promise<unknown>, installed = ALL): Promise<string[]> {
  const seen: string[] = [];
  spies.push(spyOn(Bun, "which").mockImplementation((c: string) => (installed.includes(c) ? c : null)),
    spyOn(Bun, "spawn").mockImplementation(((cmd: string[]) => {
      const cli = ALL.find((c) => cmd[0]!.includes(c));
      if (cli && !cmd.includes("--version")) seen.push(cli);
      return { stdout: new Response("?").body, stderr: new Response("").body, exited: Promise.resolve(0), exitCode: 0, kill() {} };
    }) as any));
  await run();
  for (const s of spies.splice(0)) s.mockRestore();
  return [...new Set(seen)];
}

test("the order for every member, else what work runs on", () => {
  expect(teamClis(cfg({ preference: ["codex", "sh", "agy"] }))).toEqual(["codex", "agy"]);
  for (const none of [{}, { preference: [] }, { preference: ["sh"] }]) expect(teamClis(cfg(none)).length).toBeGreaterThan(0);
});

test("planning asks the ones on the order, in that order, and nobody else", async () => {
  mkdirSync(P("journal"), { recursive: true });
  const plan = (c: any) => () => quickAsk("Which member?", c, log);
  expect(await asked(plan(cfg()), ["claude", "codex"])).toEqual(["claude", "codex"]);
  expect(await asked(plan(cfg({ preference: ["codex"] })))).toEqual(["codex"]);
  expect(await asked(plan(cfg({ preference: ["agy", "claude"] })))).toEqual(["agy", "claude"]);
  // `[router] cli` goes first where the order has it
  expect(await asked(plan(cfg({ preference: ["claude", "codex"] }, { router: { cli: "codex" } })))).toEqual(["codex", "claude"]);
  expect(await asked(plan(cfg({ preference: ["codex"] }, { router: { cli: "claude", model: "haiku" } })))).toEqual(["codex"]);
});

test("a ruling comes from the ones on the order as well", async () => {
  mkdirSync(P("journal"), { recursive: true });
  const rule = (c: any) => () => ask("Merge it?", c, log);
  expect(await asked(rule(cfg({}, { judge: { cli: "claude" } })), ["claude", "codex"])).toEqual(["claude", "codex"]);
  expect(await asked(rule(cfg({ preference: ["codex"] }, { judge: { cli: "claude", model: "claude-opus-5-6" } })))).toEqual(["codex"]);
  expect(await asked(rule(cfg({ preference: ["agy", "codex"] }, { judge: { cli: "codex" } })))).toEqual(["agy", "codex"]);
});

test("the team is out of accounts when nobody's order has a usable one, not when only the order for all ran dry", async () => {
  const state = join(HOME_DIR, "accounts", "state.json"), previous = existsSync(state) ? readFileSync(state) : undefined;
  mkdirSync(join(HOME_DIR, "accounts"), { recursive: true });
  mkdirSync(P("journal"), { recursive: true });
  const said: string[] = [], out = (cli: string, c: any) => reportFailure(account(cli), "quota", "You've hit your usage limit.", c);
  const paused = () => said.splice(0).some((t) => /so the team is paused|团队先暂停/.test(t));
  spies.push(spyOn(Bun, "which").mockImplementation((c: string) => (ALL.includes(c) ? c : null)),
    spyOn(notifications, "notify").mockImplementation((async (text: string) => { said.push(text); return []; }) as any));
  try {
    writeFileSync(state, JSON.stringify({ accounts: {} }));
    mkdirSync(P("agents", "lead"), { recursive: true });
    writeFileSync(P("agents", "lead", "profile.md"), "# Lead\n");
    const own = cfg({ preference: ["codex"], agents: { lead: ["claude"], gone: ["agy"] } }); // `gone` was removed
    await out("codex", own);
    expect(paused()).toBe(false); // the lead still has Claude
    await out("claude", own);
    expect(paused()).toBe(true);
    writeFileSync(state, JSON.stringify({ accounts: {} }));
    const unset = cfg({ preference: [] }); // "let the team pick" saves an empty order
    await out("claude", unset);
    expect(paused()).toBe(false);
    await out("codex", unset);
    expect(paused()).toBe(true);
  } finally { if (previous) writeFileSync(state, previous); else rmSync(state, { force: true }); }
});
