// Updating a real daemon in an install of its own, from Settings and with the command: what ends up running, and what the owner is told.
import { afterAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const W = mkdtempSync(join(tmpdir(), "zeno-owner-update-")), SRC = resolve(import.meta.dir, "../..");
const started: Bun.Subprocess[] = [];
afterAll(async () => { for (const p of started) { p.kill("SIGKILL"); await p.exited; } rmSync(W, { recursive: true, force: true }); });
const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.toString().trim();
};
/** Without an error of its own when it takes too long: then the test times out, which an update takes for a slow machine and not for a bad release. */
const until = async (ok: () => boolean) => { for (const end = Date.now() + 300_000; Date.now() < end && !ok(); ) await Bun.sleep(50); };

/** Zeno installed on a release that works, with the repository it gets the next ones from. */
function install(name: string, auto = false) {
  const dir = join(W, name), origin = join(dir, "origin.git"), dev = join(dir, "dev"), home = join(dir, "home"), zeno = join(home, ".zeno"), app = join(zeno, "app"), data = join(zeno, "data"), gate = join(dir, "gate");
  /** A release whose whole test suite is this one line. */
  const release = (line: string) => {
    writeFileSync(join(dev, "backend/test/one.spec.ts"), `import { expect, test } from "bun:test";\nimport { existsSync } from "node:fs";\ntest("the release", async () => { ${line}; });\n`);
    git(dev, "add", "-A"); git(dev, "commit", "-qm", line);
    if (existsSync(origin)) git(dev, "push", "-q", origin, "main");
    return git(dev, "rev-parse", "HEAD");
  };
  mkdirSync(dev, { recursive: true });
  for (const f of ["backend", "src", "bin", "package.json", "bun.lock", "bunfig.toml", "tsconfig.json"]) cpSync(join(SRC, f), join(dev, f), { recursive: true, filter: (p) => !/node_modules|\.spec\.ts$/.test(p) });
  writeFileSync(join(dev, ".gitignore"), "node_modules\ndist\n");
  git(dev, "init", "-q", "-b", "main");
  const works = release("expect(1).toBe(1)");
  git(dir, "clone", "-q", "--bare", dev, origin);
  git(dir, "clone", "-q", origin, app);
  cpSync(join(SRC, "node_modules"), join(app, "node_modules"), { recursive: true, dereference: true });
  for (const d of ["fleet/hosts", "journal", "logs", "decisions/open", "decisions/closed", "memory", "policies", ...["proposed", "rejected", "waiting", "inbox", "active", "blocked", "failed", "done"].map((s) => `tasks/${s}`)]) mkdirSync(join(data, d), { recursive: true });
  writeFileSync(join(data, "config.toml"), `[owner]\nlanguage = "en"\n[fleet]\nprimary = "another"\n[medic]\nenabled = false\n[update]\nauto = ${auto}\ncheck_minutes = 0.01\n`);
  writeFileSync(join(data, "config.local.toml"), `[host]\nname = "me"\ntick_seconds = 1\n`);

  const env = { HOME: home, PATH: [dirname(process.execPath), dirname(Bun.which("git")!), "/usr/bin", "/bin"].join(":"), HUB_DATA: data, ZENO_HOME: zeno, HUB_SYNC: "local", HUB_NO_MEDIC: "1" };
  const cli = (...args: string[]) => { const p = Bun.spawn([process.execPath, join(app, "backend/src/cli.ts"), ...args], { cwd: app, stdin: "ignore", stdout: "pipe", stderr: "ignore", env }); started.push(p); return p; };
  const json = (f: string) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } };
  const state = () => json(join(zeno, "update-state.json")), head = () => git(app, "rev-parse", "HEAD");
  const press = () => { const at = new Date().toISOString(); writeFileSync(join(data, "fleet/update.json"), JSON.stringify({ at, by: "owner" })); return at; };
  return {
    dir, origin, app, data, env, works, release, state, head, press,
    start: () => cli("start", "--foreground"),
    /** `zeno update` in a terminal: what it says, and whether it calls that a success. */
    update: async () => { const p = cli("update"), said = (await new Response(p.stdout as ReadableStream).text()).trim(); return { said, ok: (await p.exited) === 0 }; },
    /** The release that runs here, by the heartbeat. */
    runs: () => json(join(data, "fleet/hosts/me.json")).rev,
    journal: () => readdirSync(join(data, "journal")).map((f) => readFileSync(join(data, "journal", f), "utf8")).join(""),
    /** The local edits that updates had to remove. */
    patches: () => { const d = join(zeno, "update-discarded"); return existsSync(d) ? readdirSync(d).map((f) => readFileSync(join(d, f), "utf8")) : []; },
    /** Presses "update every machine" and waits for what comes of it. */
    ask: async function () {
      const at = press();
      await until(() => state().at === at && /failed|restarting|current/.test(state().state));
      return { state: state().state, said: this.journal().match(/⬆️[^\n]*/g)?.at(-1) };
    },
    /** A release whose tests go on until `finish`. */
    slow: (line: string) => release(`while (!existsSync(${JSON.stringify(gate)})) await Bun.sleep(50); ${line}`),
    finish: () => writeFileSync(gate, ""),
  };
}

test.skipIf(process.platform === "win32")("a release that failed its tests is reported as such, and the newest code as current", async () => {
  const m = install("refused"), { dir, origin, app, works, release } = m, ask = () => m.ask();
  m.start();
  expect(await ask()).toEqual({ state: "current", said: expect.stringContaining(`already at ${works.slice(0, 7)}`) });

  // a branch name that became a folder: `git fetch` complains each time, and main came through all the same
  git(app, "push", "-q", "origin", "main:refs/heads/topic");
  git(origin, "branch", "-D", "topic"); git(origin, "branch", "topic/two", "main");
  expect(Bun.spawnSync(["git", "fetch", "-q", "origin"], { cwd: app }).exitCode).not.toBe(0);
  expect(await ask()).toMatchObject({ state: "current" });

  release("expect(1).toBe(2)");
  expect(await ask()).toEqual({ state: "failed", said: expect.stringContaining("failing tests") });
  expect(git(app, "rev-parse", "HEAD")).toBe(works); // taken back
  expect(await m.update()).toEqual({ said: expect.stringContaining("failed its tests"), ok: false }); // by hand it says the same

  // the install was left on another branch, and git cannot go back to main: another checkout holds it
  git(app, "checkout", "-q", "-b", "wip"); git(app, "push", "-q", "-u", "origin", "wip");
  git(app, "worktree", "add", "-q", join(dir, "other"), "main");
  expect(await ask()).toEqual({ state: "failed", said: expect.stringContaining("not updated") });
  expect(git(app, "rev-parse", "HEAD")).toBe(works);

  git(app, "remote", "set-url", "origin", join(dir, "gone"));
  expect(await ask()).toEqual({ state: "failed", said: expect.stringContaining("could not reach GitHub") });
  expect(await m.update()).toEqual({ said: expect.stringContaining("Couldn't reach GitHub"), ok: false });
}, 240_000);

test.skipIf(process.platform === "win32")("an update that is stopped while it tests is waited for, and one that is killed is taken back at the next start", async () => {
  const m = install("cut"), broken = m.slow("expect(1).toBe(2)");
  let daemon = m.start();
  m.press();
  await until(() => m.head() === broken);
  const mine = (line: string) => writeFileSync(join(m.app, ".gitignore"), `node_modules\ndist\n${line}\n`), patches = () => m.patches().join("");
  mine("# while it tested");
  daemon.kill("SIGTERM"); // `zeno stop`, a shutdown
  await Bun.sleep(1000);
  expect([daemon.exitCode, m.head()]).toEqual([null, broken]);
  m.finish();
  expect(await daemon.exited).toBe(0);
  expect([m.head(), m.state().state]).toEqual([m.works, "failed"]);
  expect(patches()).toContain("+# while it tested"); // a local edit is never just gone

  rmSync(join(m.dir, "gate"));
  daemon = m.start();
  m.press();
  await until(() => m.head() === broken);
  mine("# before the power cut");
  daemon.kill("SIGKILL");
  await daemon.exited;
  daemon = m.start(); // on the untested release
  expect(await new Response(daemon.stdout as ReadableStream).text()).toContain("run: zeno start --foreground"); // for who started it in a terminal
  expect(await daemon.exited).toBe(0);
  expect(readFileSync(join(m.app, ".gitignore"), "utf8")).not.toContain("# before the power cut");
  expect(patches()).toContain("+# before the power cut");
  expect(m.journal()).toMatch(/interrupted before its tests were over[^\n]*\.gitignore \(saved to [^\n]*update-discarded[^\n]*\.patch\)/);
  expect(m.head()).toBe(m.works);
  expect(m.state()).toMatchObject({ state: "failed", detail: expect.stringContaining("interrupted") });
  daemon = m.start();
  await until(() => m.runs() === m.works);
  await Bun.sleep(2500); // it stays: the owner's request is not taken up again by itself, and nothing restarts
  expect([daemon.exitCode, m.head(), m.state().state]).toEqual([null, m.works, "failed"]);

  // the same with the command, beside a Zeno that runs
  const p = Bun.spawn([process.execPath, join(m.app, "backend/src/cli.ts"), "update"], { cwd: m.app, stdin: "ignore", stdout: "ignore", stderr: "ignore", env: m.env });
  started.push(p);
  await until(() => m.head() === broken);
  await Bun.sleep(1500); // being tested: nobody else touches it
  expect(m.head()).toBe(broken);
  p.kill("SIGKILL");
  await until(() => m.head() === m.works);
  expect(daemon.exitCode).toBe(null);
  m.finish();
}, 240_000);

test.skipIf(process.platform === "win32")("Zeno ends up on a release that was put in place by hand", async () => {
  const m = install("by-hand"), second = m.release("expect(2).toBe(2)");
  let daemon = m.start();
  await until(() => m.runs() === m.works);
  writeFileSync(join(m.data, "logs/last-restart"), new Date().toISOString()); // the hour between two restarts is for those nobody asked for
  expect(await m.update()).toEqual({ said: expect.stringContaining("updated"), ok: true });
  expect(m.head()).toBe(second);
  expect(await daemon.exited).toBe(0); // as `zeno restart`; the service starts it again
  daemon = m.start();
  await until(() => m.runs() === second);
  expect(await m.update()).toEqual({ said: "up to date", ok: true });

  // the installer puts code in place and leaves the running Zeno alone; the button in Settings restarts it
  const third = m.release("expect(3).toBe(3)");
  git(m.app, "pull", "-q", "--ff-only");
  expect(await m.ask()).toEqual({ state: "restarting", said: expect.stringContaining(`${third.slice(0, 7)} was here already`) });
  expect(await daemon.exited).toBe(0);
  daemon = m.start();
  await until(() => m.runs() === third && m.state().state === "done");

  // commits of somebody who works in this checkout are no release: nothing restarts for them
  git(m.app, "commit", "-q", "--allow-empty", "-m", "mine");
  await Bun.sleep(2500);
  expect([daemon.exitCode, m.runs()]).toEqual([null, third]);
}, 240_000);

test.skipIf(process.platform === "win32")("with automatic updates Zeno finds by itself that it is older than what is here, and leaves a refused release alone", async () => {
  const m = install("auto", true);
  const second = m.release("expect(2).toBe(2)");
  writeFileSync(join(m.data, "logs/last-restart"), new Date().toISOString()); // restarted just now: no look at updates yet
  let daemon = m.start();
  await until(() => m.runs() === m.works);
  git(m.app, "pull", "-q", "--ff-only");
  rmSync(join(m.data, "logs/last-restart"));
  expect(await daemon.exited).toBe(0);
  expect(m.journal()).toContain("was updated by hand");

  const broken = m.release("expect(1).toBe(2)");
  rmSync(join(m.data, "logs/last-restart"));
  daemon = m.start();
  await until(() => existsSync(join(m.dir, "home/.zeno/update-rejected")));
  await until(() => m.runs() === second);
  daemon.kill("SIGKILL"); await daemon.exited;
  git(m.app, "reset", "-q", "--hard", second);
  daemon = m.start();
  await until(() => m.journal().split("daemon started").length === 4);
  git(m.app, "reset", "-q", "--hard", broken); // by hand, over the refusal
  await Bun.sleep(2500);
  expect(daemon.exitCode).toBe(null);
}, 240_000);
