import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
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
  for (const d of [zeno, join(home, ".noop"), join(home, ".noop-guest"), join(home, ".zeno-guest")]) put(join(d, ".DS_Store"), "the Finder was here");
  expect(run(home, true).code).toBe(0);
  expect([existsSync(join(zeno, ".DS_Store")), existsSync(join(home, ".noop-guest"))]).toEqual([false, false]);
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

test("rows that are still in a database's write-ahead log survive the move", () => {
  const { home, old, zeno } = machine(), dir = join(old, "accounts", "codex-a"), live = join(home, "live.sqlite");
  mkdirSync(dir, { recursive: true });
  const db = new Database(live, { create: true });
  db.run("PRAGMA journal_mode = WAL"); db.run("PRAGMA wal_autocheckpoint = 0");
  db.run("CREATE TABLE threads (cwd TEXT)");
  db.run("PRAGMA wal_checkpoint(TRUNCATE)");
  for (let i = 0; i < 50; i++) db.run("INSERT INTO threads VALUES (?)", [`${old}/work/T-${i}`]);
  for (const s of ["", "-wal"]) copyFileSync(live + s, join(dir, `state.sqlite${s}`)); // as a program that was killed leaves it
  db.close();
  expect(run(home, true).text).toContain("signed or compressed files still name the old one");
  const moved = new Database(join(zeno, "accounts", "codex-a", "state.sqlite"));
  try { expect((moved.query("SELECT COUNT(*) AS n FROM threads").get() as { n: number }).n).toBe(50); } finally { moved.close(); }
});

/** A program as Apple's linker writes it: the last load command says where the SHA-256 of every page of 4096 bytes is. */
function macProgram(text: string): Buffer {
  const code = Buffer.alloc(16384);
  [0xfeedfacf, 0x0100000c, 0, 2, 1, 16, 0, 0, 0x1d, 16, code.length].forEach((n, i) => code.writeUInt32LE(n, i * 4));
  code.write(text, 9000);
  return Buffer.concat([code, ...pages(code)]);
}
const pages = (code: Buffer) => [0, 1, 2, 3].map((i) => createHash("sha256").update(code.subarray(i * 4096, (i + 1) * 4096)).digest());

test("files that check themselves stay as they are: programs of a Mac, a rollback journal, a tar archive", () => {
  const { home, old, zeno } = machine(), name = `${old}/work/T-1/main.rs\0`, at = (f: string) => join("work", "T-1", f);
  const tar = Buffer.alloc(1024); tar.write(`${old.slice(1)}/work/T-1/a`); tar.write("ustar\0", 257); // the header has a checksum over the name
  const files: Record<string, Buffer> = {
    app: macProgram(name), tar,
    universal: Buffer.concat([Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2]), macProgram(name)]),
    "db-journal": Buffer.concat([Buffer.from([0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7]), Buffer.from(name)]),
  };
  for (const f in files) put(join(old, at(f)), files[f]!);
  put(join(old, at("Main.class")), Buffer.concat([Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52]), Buffer.from(name)])); // begins like a universal program, and checks nothing
  run(home, true);
  for (const f in files) expect([f, readFileSync(join(zeno, at(f))).equals(files[f]!)]).toEqual([f, true]);
  const app = readFileSync(join(zeno, at("app")));
  expect(Buffer.concat(pages(app)).equals(app.subarray(16384))).toBe(true); // what macOS looks at before it runs a page
  expect(readFileSync(join(zeno, at("Main.class"))).includes(`${zeno}/work/T-1`)).toBe(true);
});

test("a work folder on another disk, linked in, is changed there; another linked folder is only named", () => {
  const { home, old } = machine(), disk = join(home, "disk2"), kind = win ? "junction" : undefined, sdk = `export SDK=${old}/work/sdk\n`;
  put(join(disk, "accounts", "env.sh"), sdk); put(join(disk, "photos", "env.sh"), sdk);
  rmSync(join(old, "accounts"), { recursive: true });
  for (const name of ["accounts", "photos"]) symlinkSync(join(disk, name), join(old, name), kind);
  expect(run(home, false).text).toContain(join(disk, "accounts"));
  expect(read(disk, "accounts", "env.sh")).toBe(sdk);
  const r = run(home, true);
  expect(read(disk, "accounts", "env.sh")).toBe(sdk.replace(".noop", ".zeno"));
  expect(statSync(join(disk, "accounts", "env.sh")).mtimeMs).toBe(OLD.getTime());
  expect(read(disk, "photos", "env.sh")).toBe(sdk); // may be anybody's
  expect(r.text).toContain(`not looked into: photos → ${realpathSync(join(disk, "photos"))}`); // a Mac's temporary folder is a link itself
});

test("edits that Noop's installer stashed in its code are kept", () => {
  const { home, old, zeno } = machine(), app = join(old, "app"), origin = join(home, "origin");
  git(app, "init", "-q", "-b", "main"); git(app, "add", "."); git(app, "commit", "-qm", "a");
  git(home, "clone", "-q", "--bare", app, origin); git(app, "remote", "add", "origin", origin); git(app, "fetch", "-q", "origin");
  put(join(app, "bin", "noop"), "my fix"); git(app, "stash", "push", "-q", "-m", "install: local edits before update");
  expect(run(home, true).text).toContain("unpublished work");
  expect(git(join(zeno, "work", "noop-code"), "stash", "show", "-p")).toContain("+my fix");
});

test("a Mac is known by the name its owner gave it, whatever the network calls it today", () => {
  const { home, zeno } = machine();
  put(join(home, ".noop", "data", "config.local.toml"), "");
  const p = Bun.spawnSync([process.execPath, "-e", `
    const { mock } = await import("bun:test"), os = { ...await import("node:os") }, spawn = Bun.spawnSync;
    mock.module("node:os", () => ({ ...os, hostname: () => "dhcp-17.local" }));
    Object.defineProperty(process, "platform", { value: "darwin" });
    Bun.spawnSync = (cmd, o) => String(cmd[0]).endsWith("scutil") ? { exitCode: 0, stdout: Buffer.from("mac\\n") } : spawn(cmd, o);
    const { migrate } = await import(${JSON.stringify(join(import.meta.dir, "../../scripts/migrate-from-noop.ts"))});
    migrate({ home: ${JSON.stringify(home)}, env: {}, apply: true, services: { running: () => [], remove: () => [] }, log: console.log });`], { env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" });
  expect(p.stdout.toString() + p.stderr.toString()).not.toContain("changed on the primary");
  expect(read(zeno, "data", "policies", "autonomy.md")).toContain("zeno pr merge");
});

test.skipIf(win)("a Noop that still finishes its tasks counts as running", () => {
  const home = newHome(), bin = join(home, "bin");
  put(join(home, ".config", "systemd", "user", "noop.service"), "[Service]\n");
  put(join(home, "Library", "LaunchAgents", "dev.noop.daemon.plist"), "");
  const says = (file: string, text: string, code: number) => { put(join(bin, file), `#!/bin/sh\nprintf '${text}'\nexit ${code}\n`, 0o755); chmodSync(join(bin, file), 0o755); };
  // in a process of its own: this one looks programs up where it did when it started, and would ask the real systemd
  const running = (platform: NodeJS.Platform) => { const p = Bun.spawnSync([process.execPath, "-e", `console.log(JSON.stringify((await import(${JSON.stringify(join(import.meta.dir, "../../scripts/migrate-from-noop.ts"))})).systemServices("${platform}", ${JSON.stringify(home)}).running()))`], { env: { HOME: home, PATH: bin } }); return JSON.parse(p.stdout.toString()) as string[]; };
  for (const [state, code, there] of [["active", 0, true], ["deactivating", 3, true], ["activating", 3, true], ["inactive", 3, false], ["failed", 3, false]] as const) {
    says("systemctl", `${state}\\n`, code);
    expect([state, running("linux").length > 0]).toEqual([state, there]);
  }
  for (const [text, there] of [["\\tstate = running\\n\\tpid = 7\\n", true], ["\\tstate = SIGTERMed\\n\\tpid = 7\\n", true], ["\\tstate = not running\\n", false]] as const) {
    says("launchctl", text, 0);
    expect([text, running("darwin").length > 0]).toEqual([text, there]);
  }
});

test("everything of Zeno's that is in the way is named at once, before anything moves", () => {
  const { home, old, zeno } = machine(), before = snapshot(old);
  for (const f of ["zeno.toml", "data/config.toml", "sync.json", "sync-base/config.toml", "app/bin/zeno", "web/x"]) put(join(zeno, f), "zeno's");
  const first = run(home, true);
  expect(first.code).toBe(1);
  expect(first.text.match(/\((.*)\)\. Move/)![1]!.split(", ").sort()).toEqual(["data", "sync-base", "sync.json", "zeno.toml"]);
  rmSync(join(zeno, "data"), { recursive: true }); rmSync(join(zeno, "zeno.toml"));
  expect(run(home, true)).toMatchObject({ code: 1, calls: [] }); // the rest is still there
  expect(snapshot(old)).toEqual(before);
  rmSync(join(zeno, "sync-base"), { recursive: true }); rmSync(join(zeno, "sync.json"));
  expect(run(home, true).code).toBe(0);
  expect([existsSync(old), read(zeno, "app", "bin", "zeno"), read(zeno, "web", "x"), read(zeno, "sync-base", "config.toml")]).toEqual([false, "zeno's", "zeno's", "~/.noop/work\n"]);
});

test("a move that stands half way with a folder on both sides says so, and goes on once one is gone", () => {
  const { home, old, zeno } = machine();
  put(join(zeno, "moving-to-zeno"), "x"); put(join(zeno, "work", "theirs"), "x");
  const r = run(home, true);
  expect(r).toMatchObject({ code: 1, calls: [] });
  expect(r.text).toContain("both have work");
  expect(existsSync(join(old, "work", "shared-tools"))).toBe(true);
  rmSync(join(zeno, "work"), { recursive: true });
  expect(run(home, true).code).toBe(0);
  expect([existsSync(old), existsSync(join(zeno, "work", "shared-tools"))]).toEqual([false, true]);
});

test("a zeno.toml made while the move stood half way is not written over", () => {
  const moved = (from: string, to: string) => Bun.spawnSync([process.execPath, "-e", "require('fs').renameSync(process.argv[1], process.argv[2])", from, to]);
  for (const already of [false, true]) { // Noop's own settings: still there, or moved
    const { home, old, zeno } = machine(), toml = `[server]\ntoken = "new"\n`;
    put(join(zeno, "moving-to-zeno"), "x"); put(join(zeno, "zeno.toml"), toml);
    if (already) moved(join(old, "noop.toml"), join(zeno, "noop.toml"));
    const r = run(home, true);
    expect(r).toMatchObject({ code: 1, calls: [] });
    expect(r.text).toContain("zeno.toml");
    expect(read(zeno, "zeno.toml")).toBe(toml);
    rmSync(join(zeno, "zeno.toml"));
    expect(run(home, true).code).toBe(0);
    expect(read(zeno, "zeno.toml")).toContain("secret");
  }
});

test.skipIf(win)("a Noop folder that is itself a link joins what Zeno's installer made", () => {
  const { home, old, zeno } = machine(), real = join(home, "disk2");
  Bun.spawnSync([process.execPath, "-e", "require('fs').renameSync(process.argv[1], process.argv[2])", old, real]);
  symlinkSync(real, old);
  put(join(zeno, "app", "bin", "zeno"), "new code");
  expect(run(home, true).code).toBe(0);
  expect([lstatSync(old, { throwIfNoEntry: false }), existsSync(join(zeno, "data", "config.toml")), existsSync(join(zeno, "moving-to-zeno"))]).toEqual([undefined, true, false]);
});

/** Another file system, where a rename from the temporary folder fails. */
const otherDisk = ["/dev/shm"].find((d) => existsSync(d) && statSync(d).dev !== statSync(tmpdir()).dev);
test.skipIf(!otherDisk)("Noop's code with work of its own is kept beside a work folder that is on another disk", () => {
  const { home, old, zeno } = machine(), app = join(old, "app"), disk = mkdtempSync(join(otherDisk!, "zeno-migrate-")); homes.push(disk);
  rmSync(join(old, "work"), { recursive: true }); symlinkSync(disk, join(old, "work"));
  git(app, "init", "-q", "-b", "main"); git(app, "add", "."); git(app, "commit", "-qm", "mine");
  git(app, "worktree", "add", "-q", "-b", "agent/evolve", join(old, "work", "evolve"));
  const r = run(home, true);
  expect(r.code).toBe(0);
  expect(r.text).toContain(`kept as ${join(zeno, "noop-code")}`);
  expect(git(join(zeno, "noop-code"), "log", "--format=%s")).toBe("mine");
  expect(git(join(zeno, "work", "evolve"), "log", "--format=%s")).toBe("mine"); // its worktree still finds it
  expect([existsSync(join(zeno, "app")), existsSync(join(zeno, "moving-to-zeno"))]).toEqual([false, false]);
});
