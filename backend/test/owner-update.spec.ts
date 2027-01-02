// "Update every machine" in Settings, on a real daemon in an install of its own: what the owner is told at the end.
import { afterAll, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "zeno-owner-update-")), SRC = resolve(import.meta.dir, "../..");
const origin = join(dir, "origin.git"), dev = join(dir, "dev"), home = join(dir, "home"), zeno = join(home, ".zeno"), app = join(zeno, "app"), data = join(zeno, "data");
let daemon: Bun.Subprocess | undefined;
afterAll(async () => { daemon?.kill("SIGKILL"); await daemon?.exited; rmSync(dir, { recursive: true, force: true }); });
const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.toString().trim();
};
/** A release whose whole test suite is this one line. */
const release = (line: string) => {
  writeFileSync(join(dev, "backend/test/one.spec.ts"), `import { expect, test } from "bun:test";\ntest("the release", () => ${line});\n`);
  git(dev, "add", "-A"); git(dev, "commit", "-qm", line);
};

test.skipIf(process.platform === "win32")("a release that failed its tests is reported as such, and the newest code as current", async () => {
  mkdirSync(dev, { recursive: true });
  for (const f of ["backend", "src", "bin", "package.json", "bun.lock", "bunfig.toml", "tsconfig.json"]) cpSync(join(SRC, f), join(dev, f), { recursive: true, filter: (p) => !/node_modules|\.spec\.ts$/.test(p) });
  writeFileSync(join(dev, ".gitignore"), "node_modules\ndist\n");
  git(dev, "init", "-q", "-b", "main");
  release("expect(1).toBe(1)");
  git(dir, "clone", "-q", "--bare", dev, origin);
  git(dir, "clone", "-q", origin, app);
  cpSync(join(SRC, "node_modules"), join(app, "node_modules"), { recursive: true, dereference: true });
  for (const d of ["fleet/hosts", "journal", "logs", "decisions/open", "decisions/closed", "memory", "policies", ...["proposed", "rejected", "waiting", "inbox", "active", "blocked", "failed", "done"].map((s) => `tasks/${s}`)]) mkdirSync(join(data, d), { recursive: true });
  writeFileSync(join(data, "config.toml"), `[owner]\nlanguage = "en"\n[fleet]\nprimary = "another"\n[medic]\nenabled = false\n[update]\nauto = false\n`);
  writeFileSync(join(data, "config.local.toml"), `[host]\nname = "me"\ntick_seconds = 1\n`);

  const state = () => { try { return JSON.parse(readFileSync(join(zeno, "update-state.json"), "utf8")); } catch { return {}; } };
  const ask = async () => {
    const at = new Date().toISOString();
    writeFileSync(join(data, "fleet/update.json"), JSON.stringify({ at, by: "owner" }));
    for (const end = Date.now() + 60_000; Date.now() < end; await Bun.sleep(100)) if (state().at === at && /failed|restarting|current/.test(state().state)) break;
    const said = readdirSync(join(data, "journal")).map((f) => readFileSync(join(data, "journal", f), "utf8")).join("").match(/⬆️[^\n]*/g)?.at(-1);
    return { state: state().state, said };
  };
  const works = git(app, "rev-parse", "HEAD");
  daemon = Bun.spawn([process.execPath, join(app, "backend/src/cli.ts"), "start", "--foreground"], { cwd: app, stdin: "ignore", stdout: "ignore", stderr: "ignore",
    env: { HOME: home, PATH: [dirname(process.execPath), dirname(Bun.which("git")!), "/usr/bin", "/bin"].join(":"), HUB_DATA: data, ZENO_HOME: zeno, HUB_SYNC: "local", HUB_NO_MEDIC: "1" } });
  expect(await ask()).toEqual({ state: "current", said: expect.stringContaining(`already at ${works.slice(0, 7)}`) });

  // a branch name that became a folder: `git fetch` complains each time, and main came through all the same
  git(app, "push", "-q", "origin", "main:refs/heads/topic");
  git(origin, "branch", "-D", "topic"); git(origin, "branch", "topic/two", "main");
  expect(Bun.spawnSync(["git", "fetch", "-q", "origin"], { cwd: app }).exitCode).not.toBe(0);
  expect(await ask()).toMatchObject({ state: "current" });

  release("expect(1).toBe(2)");
  git(dev, "push", "-q", origin, "main");
  expect(await ask()).toEqual({ state: "failed", said: expect.stringContaining("failing tests") });
  expect(git(app, "rev-parse", "HEAD")).toBe(works); // taken back

  // the install was left on another branch, and git cannot go back to main: another checkout holds it
  git(app, "checkout", "-q", "-b", "wip"); git(app, "push", "-q", "-u", "origin", "wip");
  git(app, "worktree", "add", "-q", join(dir, "other"), "main");
  expect(await ask()).toEqual({ state: "failed", said: expect.stringContaining("not updated") });
  expect(git(app, "rev-parse", "HEAD")).toBe(works);

  git(app, "remote", "set-url", "origin", join(dir, "gone"));
  expect(await ask()).toEqual({ state: "failed", said: expect.stringContaining("could not reach GitHub") });
}, 150_000);
