// `zeno cloud deploy` and the deploys after an update, on an install of its own: with a stand-in for wrangler, and no network.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { withCloud } from "../src/cloud";

const W = mkdtempSync(join(tmpdir(), "zeno-cloud-deploy-")), SRC = resolve(import.meta.dir, "../..");
afterAll(() => rmSync(W, { recursive: true, force: true }));

/** An installed primary. Its HOME, its PATH and its data are folders of this test, `bunx` only writes down what it was asked. */
function primary(name: string, cloud: string, env: Record<string, string> = {}) {
  const dir = join(W, name), zeno = join(dir, "home", ".zeno"), app = join(zeno, "app"), data = join(zeno, "data"), bin = join(dir, "bin"), log = join(dir, "wrangler.log");
  for (const d of [join(app, "dist/web/zeno"), bin, ...["fleet/hosts", "journal", "logs", "decisions/open"].map((d) => join(data, d))]) mkdirSync(d, { recursive: true });
  for (const f of ["backend", "src", "bin", "package.json", "tsconfig.json"]) cpSync(join(SRC, f), join(app, f), { recursive: true, filter: (p) => !/node_modules|[\\/]test([\\/]|$)/.test(p) });
  symlinkSync(join(SRC, "node_modules"), join(app, "node_modules"));
  writeFileSync(join(app, "dist/web/zeno/index.html"), "built here");
  writeFileSync(join(zeno, "zeno.toml"), `[server]\ntoken = "t"\n`);
  writeFileSync(join(data, "config.toml"), `[owner]\nlanguage = "en"\n\n[fleet]\nprimary = "me"\n\n${cloud}\n[update]\nauto = true\n`);
  writeFileSync(join(data, "config.local.toml"), `[host]\nname = "me"\n`);
  writeFileSync(join(bin, "bunx"), `#!/bin/sh
echo "$*" >> "${log}"
case "$*" in
  *whoami*) [ ! -f "${dir}/signed-out" ] && echo "You are logged in" || echo "You are not logged in";;
  *"secret list"*) echo "[]";;
  *"secret bulk"*) cat >/dev/null;;
  *"wrangler deploy"*) [ ! -f "${dir}/offline" ] || { echo "fetch failed" >&2; exit 1; }; cat "${app}/dist/web/zeno/index.html" > "${dir}/served"; echo "https://zeno.example.workers.dev";;
esac
`);
  chmodSync(join(bin, "bunx"), 0o755);
  const run = (...args: string[]) => {
    const r = Bun.spawnSync([process.execPath, ...args], { cwd: app, env: { HOME: join(dir, "home"), PATH: `${bin}:/usr/bin:/bin`, HUB_DATA: data, ZENO_HOME: zeno, HUB_SYNC: "local", HUB_NO_MEDIC: "1", DO_NOT_TRACK: "1", ZENO_CLIENT_BASE_URL: "http://127.0.0.1:1", ...env }, stdout: "pipe", stderr: "pipe" });
    return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
  };
  return { dir, app, data, zeno, run, zenoCli: (...a: string[]) => run(join(app, "backend/src/cli.ts"), ...a),
    config: () => readFileSync(join(data, "config.toml"), "utf8"),
    asked: (what: string) => (existsSync(log) ? readFileSync(log, "utf8") : "").split("\n").filter((l) => l.startsWith(`wrangler ${what}`)).length };
}

describe("[cloud] in config.toml", () => {
  const cloud = (toml: string) => (Bun.TOML.parse(toml) as any).cloud;
  test("a list, a comment or a string with brackets and a table below stay whole", () => {
    const before = `# [cloud] is below\n[owner]\nname = "[cloud]"\n\n[cloud] # mine [really]\nurl = "https://old" # [the first]\nallow_ips = [ # [home], [office]\n  "203.0.113.0/24", # it's [A]\n  "198.51.100.7",\n]\nnote = """\n[x]\n"""\npoll_seconds = 5\n\n[cloud.extra]\nurl = "https://not-this"\n\n[[routine]]\nname = "r"\n`;
    for (const toml of [before, before.replaceAll("\n", "\r\n")]) {
      const after = withCloud(toml, { url: "https://new", name: "zeno", account: undefined });
      expect(cloud(after)).toEqual({ ...cloud(toml), url: "https://new", name: "zeno" });
      const eol = toml === before ? "\n" : "\r\n";
      expect(after).toBe(toml.replace(`url = "https://old" # [the first]`, `url = "https://new"`).replace(`poll_seconds = 5${eol}`, `poll_seconds = 5${eol}name = "zeno"${eol}`));
      expect(withCloud(after, { url: "https://new", name: "zeno" })).toBe(after);
    }
  });
  test("the allow-list from the app takes the place of a whole list", () => {
    expect(withCloud(`[cloud]\nallow_ips = [\n  "192.0.2.1",\n  "192.0.2.2",\n]\nurl = "u"\n`, { allow_ips: "192.0.2.3" })).toBe(`[cloud]\nallow_ips = "192.0.2.3"\nurl = "u"\n`);
  });
  test("it is made when it is missing, and a key can be taken out", () => {
    expect(withCloud("", { url: "u" })).toBe(`[cloud]\nurl = "u"\n`);
    expect(cloud(withCloud(`[cloud.extra]\na = 1`, { url: "u" }))).toEqual({ extra: { a: 1 }, url: "u" });
    expect(withCloud(`[cloud]\nurl = "u"`, { name: "n" })).toBe(`[cloud]\nurl = "u"\nname = "n"\n`);
    expect(withCloud(`[cloud]\ndomain = "d"\nurl = "u"\n`, { domain: null, account: null })).toBe(`[cloud]\nurl = "u"\n`);
  });
});

describe.skipIf(process.platform === "win32")("on an installed primary", () => {
  const list = `[cloud]\nurl = "http://127.0.0.1:1"\nname = "zeno"\nallow_ips = ["203.0.113.0/24", "198.51.100.7"]\npoll_seconds = 5\n`;
  test("a deploy leaves a config.toml that can be read, with the allow-list as a list", () => {
    const m = primary("list", list);
    expect(m.zenoCli("cloud", "deploy").out).toContain("Deployed");
    expect((Bun.TOML.parse(m.config()) as any).cloud).toEqual({ url: "https://zeno.example.workers.dev", name: "zeno", allow_ips: ["203.0.113.0/24", "198.51.100.7"], poll_seconds: 5 });
    expect(m.zenoCli("agents").code).toBe(0);
  });
  test("so does taking over a Worker that was made with the button", () => {
    const m = primary("adopt", `${list}account = "a"\ndomain = "zeno.example.com"\n`);
    expect(m.zenoCli("init", "--primary", "https://team.me.workers.dev", "--token", "t").code).toBe(0);
    expect((Bun.TOML.parse(m.config()) as any).cloud).toEqual({ url: "https://team.me.workers.dev", name: "team", allow_ips: ["203.0.113.0/24", "198.51.100.7"], poll_seconds: 5 });
    expect(m.asked("")).toBe(0);
  });
});
