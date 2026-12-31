import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { keepWorkerName, migrate, type Services } from "../../scripts/migrate-from-noop";

const put = (path: string, text: string, mode = 0o644) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text, { mode }); };

function machine() {
  const home = mkdtempSync(join(tmpdir(), "zeno-migrate-")), old = join(home, ".noop");
  put(join(old, "noop.toml"), `[cloud]\nurl = "https://noop.me.workers.dev"\n[server]\ntoken = "secret"\n`, 0o600);
  put(join(old, "sync.json"), `{"rev":7}`);
  put(join(old, "data", "config.toml"), `[fleet]\nprimary = "mac"\n`);
  put(join(old, "data", "config.local.toml"), `[resources]\nworkspace_dir = "~/.noop/work"\nother = "~/.noop-archive"\n`);
  put(join(old, "accounts", "state.json"), JSON.stringify({ dir: join(old, "accounts", "claude-a") }));
  put(join(old, "app", "bin", "noop"), "old code");
  put(join(old, "work", "T-0001", "file"), "worktree");
  return { home, old, zeno: join(home, ".zeno") };
}
function run(home: string, apply: boolean, running: string[] = [], env: Record<string, string> = {}) {
  const lines: string[] = [], calls: string[] = [];
  const services: Services = { running: () => running, disable: () => { calls.push("disable"); return []; } };
  return { code: migrate({ home, env, apply, services, log: (l) => lines.push(l) }), text: lines.join("\n"), calls };
}
const snapshot = (dir: string) => readdirSync(dir, { recursive: true }).map(String).sort();

test("without --apply it only says what it would do", () => {
  const { home, old } = machine(), before = snapshot(old);
  const r = run(home, false, ["noop.service"], { NOOP_MODEL: "x" });
  expect(r.code).toBe(0);
  expect(r.text).toContain("Would copy data");
  expect(r.text).toContain("1 task folder(s) stay");
  expect(r.text).toContain("NOOP_MODEL");
  expect(r.calls).toEqual([]);
  expect(readdirSync(home)).toEqual([".noop"]);
  expect(snapshot(old)).toEqual(before);
});

test("--apply copies the data under Zeno's names and leaves Noop's folder as it was", () => {
  const { home, old, zeno } = machine(), before = snapshot(old);
  const r = run(home, true);
  expect(r.code).toBe(0);
  expect(r.calls).toEqual(["disable"]);
  expect(readdirSync(zeno).sort()).toEqual(["accounts", "data", "sync.json", "zeno.toml"]);
  const toml = Bun.TOML.parse(readFileSync(join(zeno, "zeno.toml"), "utf8")) as any;
  expect(toml).toEqual({ cloud: { url: "https://noop.me.workers.dev", name: "noop" }, server: { token: "secret" } });
  if (process.platform !== "win32") expect(statSync(join(zeno, "zeno.toml")).mode & 0o777).toBe(0o600);
  expect(readFileSync(join(zeno, "data", "config.local.toml"), "utf8")).toBe(`[resources]\nworkspace_dir = "~/.zeno/work"\nother = "~/.noop-archive"\n`);
  expect(JSON.parse(readFileSync(join(zeno, "accounts", "state.json"), "utf8"))).toEqual({ dir: join(zeno, "accounts", "claude-a") });
  expect(snapshot(old)).toEqual(before);
  expect(readFileSync(join(old, "noop.toml"), "utf8")).not.toContain("name");
});

test("it stops before touching anything while Noop runs or when Zeno already has data", () => {
  const a = machine();
  expect(run(a.home, true, ["noop.service"]).code).toBe(1);
  expect(existsSync(a.zeno)).toBe(false);
  const b = machine();
  put(join(b.zeno, "zeno.toml"), "mine");
  const r = run(b.home, true);
  expect(r.code).toBe(1);
  expect(r.calls).toEqual([]);
  expect(readdirSync(b.zeno)).toEqual(["zeno.toml"]);
});

test("Zeno's checkout from an installer that ran first is kept", () => {
  const { home, zeno } = machine();
  put(join(zeno, "app", "bin", "zeno"), "new code");
  expect(run(home, true).code).toBe(0);
  expect(readFileSync(join(zeno, "app", "bin", "zeno"), "utf8")).toBe("new code");
  expect(existsSync(join(zeno, "data", "config.toml"))).toBe(true);
  expect(existsSync(`${zeno}.migrating`)).toBe(false);
});

test("a guest's home moves too, and a machine without Noop has nothing to do", () => {
  const home = mkdtempSync(join(tmpdir(), "zeno-migrate-"));
  expect(run(home, true)).toMatchObject({ code: 0, calls: [] });
  put(join(home, ".noop-guest", "guest.json"), "{}");
  expect(run(home, true).code).toBe(0);
  expect(existsSync(join(home, ".zeno-guest", "guest.json"))).toBe(true);
});

test("the Worker keeps its name, so a deploy updates it instead of making an empty one", () => {
  const url = `url = "https://x"\n`;
  expect(keepWorkerName(`[cloud]\n${url}`, "")).toBe(`[cloud]\nname = "noop"\n${url}`);
  expect(keepWorkerName(`[server]\ntoken = "t"\n`, `[cloud]\n${url}`)).toBe(`[server]\ntoken = "t"\n\n[cloud]\nname = "noop"\n`);
  expect(keepWorkerName(`[cloud]\n${url}`, `[cloud]\n${url}name = "mine"\n`)).toBe(`[cloud]\n${url}`); // named already
  expect(keepWorkerName(`[server]\ntoken = "t"\n`, "")).toBe(`[server]\ntoken = "t"\n`); // no Worker yet
});
