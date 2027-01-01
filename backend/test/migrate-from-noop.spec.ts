import { afterAll, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inZenosWords, keepWorkerName, migrate, ownRepairs, renameIn, type Services, swaps } from "../../scripts/migrate-from-noop";

const OLD = new Date("2026-12-01T00:00:00Z"), win = process.platform === "win32";
const homes: string[] = [];
afterAll(() => { for (const h of homes) rmSync(h, { recursive: true, force: true }); });
const put = (path: string, text: string | Buffer, mode = 0o644) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text, { mode }); utimesSync(path, OLD, OLD); return path; };
const read = (...p: string[]) => readFileSync(join(...p), "utf8");
const newHome = () => { const h = mkdtempSync(join(tmpdir(), "zeno-migrate-")); homes.push(h); return h; };
const git = (cwd: string, ...a: string[]) => { const r = Bun.spawnSync(["git", "-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a]); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };

/** A machine as a primary of some weeks looks: what the team wrote names the folder, and so do its tools. */
function machine() {
  const home = newHome(), old = join(home, ".noop");
  put(join(old, "noop.toml"), `# machine-local Noop bootstrap\n[cloud]\nurl = "https://noop.me.workers.dev"\n[server]\ntoken = "secret"\n`, 0o600);
  put(join(old, "sync.json"), `{"rev":7,"from":"/home/me/.noop/data"}`);
  put(join(old, "sync-base", "config.toml"), "~/.noop/work\n");
  put(join(old, "data", "config.toml"), `[fleet]\nprimary = "mac"\n[medic]\nenabled = true\npush = true                           # framework fixes → branch + PR on the Noop repo\n[update]\npush = true\n`);
  put(join(old, "data", "config.local.toml"), `[host]\nname = "mac"\n[resources]\nworkspace_dir = "~/.noop/work"\nother = "~/.noop-archive"\n`);
  put(join(old, "data", "policies", "autonomy.md"), "Merge with `noop pr merge <url>`. Tools go in ~/.noop/work/shared-x; Noop deletes the rest.\n");
  put(join(old, "data", "agents", "architect", "memory.md"), "# architect memory\n\n- 代码在 ~/.noop/app\n");
  put(join(old, "data", "tasks", "waiting", "T-0062.md"), "wait_check: noop status && ~/.noop/work/T-0062-logs/ci.sh\n");
  put(join(old, "data", "tasks", "done", "T-0001.md"), "Ran noop pr merge in ~/.noop/work/T-0001. Noop was happy.\n");
  put(join(old, "accounts", "state.json"), JSON.stringify({ dir: join(old, "accounts", "claude-a") }));
  put(join(old, "app", "bin", "noop"), "old code");
  put(join(old, "install.log"), "x");
  put(join(old, "work", "shared-tools", "env.sh"), `export SDK=${old}/work/sdk # not ~/.noop-archive\n`, 0o755);
  put(join(old, "work", "shared-tools", "lib.o"), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(`${old}/work/src`), Buffer.from([0, 255])]));
  put(join(old, "work", "shared-tools", "signed.apk"), Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.from(`${old}/work/src`)]));
  return { home, old, zeno: join(home, ".zeno") };
}
function run(home: string, apply: boolean, o: { running?: string[]; env?: Record<string, string>; host?: string } = {}) {
  const lines: string[] = [], calls: string[] = [];
  const services: Services = { running: () => o.running ?? [], remove: () => { calls.push("remove"); return []; } };
  return { code: migrate({ home, env: o.env ?? {}, apply, services, host: o.host ?? "mac", log: (l) => lines.push(l) }), text: lines.join("\n"), calls };
}
/** Every file with its text and date, every link with its target. */
const snapshot = (dir: string) => readdirSync(dir, { recursive: true }).map(String).sort().map((f) => {
  const p = join(dir, f), st = lstatSync(p);
  return [f, st.isSymbolicLink() ? readlinkSync(p) : st.isFile() ? `${st.mtimeMs} ${readFileSync(p).toString("latin1")}` : ""];
});

test("without --apply it only says what it would do", () => {
  const { home, old } = machine(), before = snapshot(old);
  const r = run(home, false, { running: ["noop.service"], env: { NOOP_MODEL: "x" } });
  expect(r.code).toBe(0);
  expect(r.text).toContain("Would move data");
  expect(r.text).toContain("would name the new folder");
  expect(r.text).toContain("1 signed or compressed files still name the old one");
  expect(r.text).toContain("policies/autonomy.md");
  expect(r.text).toContain("NOOP_MODEL");
  expect(r.calls).toEqual([]);
  expect(readdirSync(home)).toEqual([".noop"]);
  expect(snapshot(old)).toEqual(before);
});

test("--apply turns the folder itself into Zeno's, unfinished work included, and nothing of the old one stays", () => {
  const { home, old, zeno } = machine(), r = run(home, true);
  expect([r.code, r.calls]).toEqual([0, ["remove"]]);
  expect(readdirSync(home)).toEqual([".zeno"]);
  expect(readdirSync(zeno).sort()).toEqual(["accounts", "data", "sync-base", "sync.json", "work", "zeno.toml"]);
  expect(Bun.TOML.parse(read(zeno, "zeno.toml")) as any).toEqual({ cloud: { url: "https://noop.me.workers.dev", name: "noop" }, server: { token: "secret" } });
  if (!win) expect(statSync(join(zeno, "zeno.toml")).mode & 0o777).toBe(0o600);
  expect(read(zeno, "data", "config.local.toml")).toContain(`workspace_dir = "~/.zeno/work"\nother = "~/.noop-archive"`);
  expect(JSON.parse(read(zeno, "accounts", "state.json"))).toEqual({ dir: join(zeno, "accounts", "claude-a") });
  // what the sync compares with the cloud stays as it was, and a changed shared file has a new date, or it would never go up
  expect(read(zeno, "sync.json")).toContain(".noop");
  expect(read(zeno, "sync-base", "config.toml")).toBe("~/.noop/work\n");
  expect(statSync(join(zeno, "data", "tasks", "done", "T-0001.md")).mtimeMs).toBeGreaterThan(OLD.getTime());
  // work keeps its dates and sizes: a build goes on, and an idle folder stays idle
  const tools = join(zeno, "work", "shared-tools");
  expect(read(tools, "env.sh")).toBe(`export SDK=${zeno}/work/sdk # not ~/.noop-archive\n`);
  expect(readFileSync(join(tools, "lib.o")).includes(`${zeno}/work/src`)).toBe(true);
  for (const f of ["env.sh", "lib.o"]) expect(statSync(join(tools, f)).mtimeMs).toBe(OLD.getTime());
  if (!win) expect(statSync(join(tools, "env.sh")).mode & 0o777).toBe(0o755);
  expect(readFileSync(join(tools, "signed.apk")).includes(`${old}/work/src`)).toBe(true); // a changed byte would break it
  expect(run(home, true).text).toContain("nothing to do");
});

test("what is in force and still open speaks of Zeno, what happened keeps its words", () => {
  const { home, zeno } = machine(), r = run(home, true), data = join(zeno, "data");
  expect(read(data, "policies", "autonomy.md")).toBe("Merge with `zeno pr merge <url>`. Tools go in ~/.zeno/work/shared-x; Zeno deletes the rest.\n");
  expect(read(data, "tasks", "waiting", "T-0062.md")).toBe("wait_check: zeno status && ~/.zeno/work/T-0062-logs/ci.sh\n");
  expect(read(data, "tasks", "done", "T-0001.md")).toBe("Ran noop pr merge in ~/.zeno/work/T-0001. Noop was happy.\n");
  expect(read(data, "agents", "architect", "memory.md")).toMatch(/代码在 ~\/\.zeno\/app\n- 这个团队在 .* 搬到了 Zeno/);
  const config = Bun.TOML.parse(read(data, "config.toml")) as any;
  expect([config.medic.push, config.update.push, config.fleet.primary]).toEqual([false, true, "mac"]);
  expect(r.text).toContain("no longer sent to its repository");
});

test("another machine of the team leaves the shared files to the primary", () => {
  const { home, zeno } = machine();
  put(join(home, ".noop", "data", "config.local.toml"), `[host]\nname = "pc"\n[resources]\nworkspace_dir = "~/.noop/work"\n`);
  const r = run(home, true);
  expect(r.text).toContain("changed on the primary, mac");
  expect(read(zeno, "data", "policies", "autonomy.md")).toContain("~/.noop/work");
  expect(read(zeno, "data", "config.local.toml")).toContain("~/.zeno/work");
  expect(read(zeno, "work", "shared-tools", "env.sh")).toContain(".zeno/work/sdk");
});

test("it stops before touching anything while Noop runs or when Zeno already has data", () => {
  const a = machine(), before = snapshot(a.old);
  expect(run(a.home, true, { running: ["noop.service"] })).toMatchObject({ code: 1, calls: [] });
  expect([snapshot(a.old), existsSync(a.zeno)]).toEqual([before, false]);
  const b = machine();
  put(join(b.zeno, "zeno.toml"), "mine");
  expect(run(b.home, true)).toMatchObject({ code: 1, calls: [] });
  expect([readdirSync(b.zeno), readdirSync(b.home).sort()]).toEqual([["zeno.toml"], [".noop", ".zeno"]]);
});

test("Zeno's checkout from an installer that ran first is kept, and Noop's goes", () => {
  const { home, zeno } = machine();
  put(join(zeno, "app", "bin", "zeno"), "new code");
  expect(run(home, true).code).toBe(0);
  expect([read(zeno, "app", "bin", "zeno"), existsSync(join(zeno, "app", "bin", "noop")), existsSync(join(zeno, "noop-app"))]).toEqual(["new code", false, false]);
  expect([existsSync(join(zeno, "data", "config.toml")), existsSync(join(home, ".noop"))]).toEqual([true, false]);
});

test("a run that was interrupted goes on where it stopped", () => {
  const whole = machine(), cut = machine();
  run(whole.home, true);
  // half the folder has moved, one file is done, the rest is not
  mkdirSync(cut.zeno);
  put(join(cut.zeno, "moving-to-zeno"), "x");
  for (const name of ["data", "work"]) Bun.spawnSync([process.execPath, "-e", "require('fs').renameSync(process.argv[1], process.argv[2])", join(cut.old, name), join(cut.zeno, name)]);
  put(join(cut.zeno, "work", "shared-tools", "env.sh"), `export SDK=${cut.zeno}/work/sdk # not ~/.noop-archive\n`);
  const r = run(cut.home, true);
  expect(r.code).toBe(0);
  expect(r.text).toContain("Going on with data");
  const texts = (m: { home: string }) => snapshot(m.home).map(([f, t]) => [f, t!.replace(/^[\d.]+ /, "").replaceAll(m.home, "HOME").replaceAll(m.home.replaceAll("\\", "\\\\"), "HOME")]);
  expect(texts(cut)).toEqual(texts(whole));
});

test("links, commands and the settings of Claude Code and Codex follow", () => {
  const { home, old, zeno } = machine(), enc = (p: string) => p.replace(/[^A-Za-z0-9]/g, "-");
  const link = join(old, "work", "tools"), kind = win ? "junction" : undefined;
  symlinkSync(join(old, "work", "shared-tools"), link, kind);
  if (!win) { mkdirSync(join(home, ".local", "bin"), { recursive: true }); symlinkSync(join(old, "app", "bin", "noop"), join(home, ".local", "bin", "hub")); symlinkSync("/usr/bin/true", join(home, ".local", "bin", "gh")); }
  put(join(home, ".claude", "CLAUDE.md"), "- mine\n@~/.noop/rules.md\n");
  put(join(home, ".claude.json"), JSON.stringify({ projects: { [join(old, "work", "a")]: { trusted: true }, [join(home, "noop")]: {} } }));
  put(join(home, ".claude", "projects", `${enc(old)}-data`, "s.jsonl"), "{}");
  put(join(home, ".zshrc"), "export NOOP_HOME=~/.noop\n");
  put(join(old, "learn", "state.json"), JSON.stringify({ [join(home, ".claude", "projects", `${enc(old)}-data`, "s.jsonl")]: 1 }));
  const r = run(home, true);
  expect(readdirSync(join(zeno, "work", "tools")).sort()).toEqual(["env.sh", "lib.o", "signed.apk"]);
  expect(readlinkSync(join(zeno, "work", "tools"))).toContain(".zeno");
  if (!win) expect(readdirSync(join(home, ".local", "bin"))).toEqual(["gh"]);
  expect(read(home, ".claude", "CLAUDE.md")).toBe("- mine\n@~/.zeno/rules.md\n");
  expect(Object.keys(JSON.parse(read(home, ".claude.json")).projects)).toEqual([join(zeno, "work", "a"), join(home, "noop")]);
  const seen = Object.keys(JSON.parse(read(zeno, "learn", "state.json")))[0]!; // a conversation learnt from once is not read again
  expect([seen.includes(enc(zeno)), existsSync(seen)]).toEqual([true, true]);
  expect(read(home, ".zshrc")).toContain("NOOP_HOME");
  expect(r.text).toContain("look at them yourself: ~/.zshrc");
});

test("a task's worktree of the owner's repository still works, and unpublished work on Noop's code is kept", () => {
  const { home, old, zeno } = machine(), repo = join(home, "code", "web"), app = join(old, "app");
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q", "-b", "main"); put(join(repo, "a"), "a"); git(repo, "add", "."); git(repo, "commit", "-qm", "a");
  git(repo, "worktree", "add", "-q", "-b", "agent/T-1", join(old, "work", "web-T-1"));
  git(app, "init", "-q", "-b", "main"); git(app, "add", "."); git(app, "commit", "-qm", "mine");
  git(app, "worktree", "add", "-q", "-b", "agent/evolve", join(old, "work", "evolve"));
  const r = run(home, true);
  expect(git(join(zeno, "work", "web-T-1"), "status", "-sb")).toBe("## agent/T-1");
  expect(git(repo, "worktree", "list", "--porcelain").replaceAll("\\", "/")).toContain(".zeno/work/web-T-1");
  git(repo, "worktree", "prune");
  expect(git(repo, "worktree", "list").split("\n")).toHaveLength(2);
  expect(r.text).toContain("unpublished work");
  expect(git(join(zeno, "work", "evolve"), "log", "--format=%s")).toBe("mine");
  expect(existsSync(join(zeno, "app"))).toBe(false);
}, 60_000);

test("a folder under another name moves too, though a binary can only name one of the same length", () => {
  const { home, old } = machine(), from = join(home, "hub-noop"), to = join(home, "team");
  Bun.spawnSync([process.execPath, "-e", "require('fs').renameSync(process.argv[1], process.argv[2])", old, from]);
  put(join(from, "work", "a.sh"), `cd ${from}/work; ls ${from}2\n`);
  put(join(from, "work", "b.o"), Buffer.concat([Buffer.from([0]), Buffer.from(`${from}/work`)]));
  const r = run(home, true, { env: { NOOP_HOME: from, ZENO_HOME: to } });
  expect(r.code).toBe(0);
  expect(read(to, "work", "a.sh")).toBe(`cd ${to}/work; ls ${from}2\n`);
  expect(readFileSync(join(to, "work", "b.o")).includes(from)).toBe(true);
  expect(r.text).toContain("signed or compressed files still name");
});

test("a guest's home moves too, and a machine without Noop has nothing to do", () => {
  const home = newHome();
  expect(run(home, true)).toMatchObject({ code: 0, calls: [] });
  put(join(home, ".noop-guest", "guest.json"), `{"dir":"~/.noop-guest/work","hub":"~/.noop/x"}`);
  expect(run(home, true).code).toBe(0);
  expect(readdirSync(home)).toEqual([".zeno-guest"]);
  expect(read(home, ".zeno-guest", "guest.json")).toBe(`{"dir":"~/.zeno-guest/work","hub":"~/.noop/x"}`);
});

test("the name is found in every spelling, also where two blocks of a large file meet", () => {
  const unix = swaps("/home/me/.noop", "/home/me/.zeno"), pc = swaps("C:\\Users\\me\\.noop", "C:\\Users\\me\\.zeno");
  expect(renameIn("~/.noop /x/.noop/a .noop my.noop/ /.noop_old '/.noop'", unix)).toBe("~/.zeno /x/.zeno/a .noop my.noop/ /.noop_old '/.zeno'");
  expect(renameIn("/home/me/.claude/projects/-home-me--noop-data and -home-me--noopy", unix)).toBe("/home/me/.claude/projects/-home-me--zeno-data and -home-me--noopy");
  expect(renameIn(String.raw`"C:\\Users\\me\\.noop\\data" C:\Users\me\.noop C:/Users/me/.noop/work C--Users-me--noop-data`, pc)).toBe(String.raw`"C:\\Users\\me\\.zeno\\data" C:\Users\me\.zeno C:/Users/me/.zeno/work C--Users-me--zeno-data`);
  const { home, old, zeno } = machine(), edge = 8 << 20, at = [edge - 1, edge * 2 - 3, edge * 2 + 10];
  const big = Buffer.alloc(edge * 2 + 100, 0x61);
  for (const i of at) big.write("/.noop/", i);
  put(join(old, "work", "big.bin"), big);
  run(home, true);
  const now = readFileSync(join(zeno, "work", "big.bin"));
  expect([now.length, ...at.map((i) => now.toString("latin1", i, i + 7))]).toEqual([big.length, "/.zeno/", "/.zeno/", "/.zeno/"]);
});

test("only Noop's commands and name change in a text, not addresses, paths or words that contain it", () => {
  expect(inZenosWords("Run `noop pr merge`, then noop status. Noop's code: https://github.com/huacnlee/noop, EggFine/Noop, a noop function, NoopLogger")).toBe(
    "Run `zeno pr merge`, then zeno status. Zeno's code: https://github.com/huacnlee/noop, EggFine/Noop, a noop function, NoopLogger");
  expect(inZenosWords(`[cloud]\nname = "noop"\nurl = "https://noop.me.workers.dev"`)).toBe(`[cloud]\nname = "noop"\nurl = "https://noop.me.workers.dev"`);
  expect(ownRepairs(`[medic]\npush = false\n`)).toBe(`[medic]\npush = false\n`);
});

test("the Worker keeps its name, so a deploy updates it instead of making an empty one", () => {
  const url = `url = "https://x"\n`;
  expect(keepWorkerName(`[cloud]\n${url}`, "")).toBe(`[cloud]\nname = "noop"\n${url}`);
  expect(keepWorkerName(`[server]\ntoken = "t"\n`, `[cloud]\n${url}`)).toBe(`[server]\ntoken = "t"\n\n[cloud]\nname = "noop"\n`);
  expect(keepWorkerName(`[cloud]\n${url}`, `[cloud]\n${url}name = "mine"\n`)).toBe(`[cloud]\n${url}`); // named already
  expect(keepWorkerName(`[server]\ntoken = "t"\n`, "")).toBe(`[server]\ntoken = "t"\n`); // no Worker yet
});
