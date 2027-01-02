import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cliCommand, codexWritableDirs } from "../src/runner";
import { slackDir } from "../src/slack";
import { discordDir } from "../src/discord";

const tmp = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

test("codex can write to the owner's configured work_dirs, wherever they are", () => {
  const home = tmp("zeno-home-");
  const elsewhere = tmp("zeno-repos-"); // e.g. a repo root on another drive, outside the home dir
  mkdirSync(join(home, "projects"));
  const dirs = codexWritableDirs(home, [elsewhere, elsewhere, "~/projects", join(home, "missing")]);
  expect(dirs).toContain(elsewhere);
  expect(dirs.filter((d) => d === elsewhere).length).toBe(1); // listed twice, added once
  expect(dirs).toContain(join(home, "projects")); // "~" expands to the home dir
  expect(dirs).not.toContain(join(home, "missing")); // dirs that do not exist are left out
});

test("without work_dirs the writable dirs are unchanged", () => {
  const home = tmp("zeno-home-");
  mkdirSync(join(home, "work"));
  expect(codexWritableDirs(home)).toEqual(codexWritableDirs(home, []));
  expect(codexWritableDirs(home)).toContain(join(home, "work"));
});

test("codex can write the hub's feed, where `zeno notify` appends, and the outbox its message waits in", () => {
  const home = tmp("zeno-home-");
  const root = join(home, "data");
  mkdirSync(root);
  const dirs = codexWritableDirs(home, [], root);
  // next to the data dir, not inside it; made here, as a sandboxed run cannot make them
  for (const d of ["feed", "outbox"]) expect(dirs).toContain(realpathSync(join(home, d)));
  expect(dirs).toContain(root);
});

test("the codex command passes the configured work_dirs as --add-dir", () => {
  const elsewhere = tmp("zeno-repos-");
  const cmd = cliCommand("codex", { resources: { work_dirs: [elsewhere] } } as any);
  const added = cmd.filter((_, i) => cmd[i - 1] === "--add-dir");
  expect(added).toContain(elsewhere);
  expect(cmd.at(-1)).toBe("-");
  expect(() => cliCommand("codex", {} as any)).not.toThrow(); // no [resources] section at all
});

test("codex can write the Slack and Discord state, where a sent reply is recorded", () => {
  for (const d of [slackDir(), discordDir()]) {
    rmSync(d, { recursive: true, force: true }); // a machine that never listened has no such dir yet
    expect(codexWritableDirs(tmp("zeno-home-"))).toContain(realpathSync(d));
  }
});
