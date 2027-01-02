// `zeno cloud deploy` and the deploys after an update, on an install of its own: with a stand-in for wrangler, and no network.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  *"wrangler deploy"*) [ ! -f "${dir}/offline" ] || { echo "fetch failed" >&2; exit 1; }; git -C "${app}" rev-parse HEAD >> "${dir}/heads" 2>/dev/null; while [ -f "${dir}/slow-deploy" ]; do sleep 0.05; done; git -C "${app}" rev-parse HEAD >> "${dir}/heads" 2>/dev/null
    cat "${app}/dist/web/zeno/index.html" > "${dir}/served"; echo "https://zeno.example.workers.dev";;
esac
`);
  chmodSync(join(bin, "bunx"), 0o755);
  const spawn = (...args: string[]) => Bun.spawn([process.execPath, ...args], { cwd: app, env: { HOME: join(dir, "home"), PATH: `${bin}:/usr/bin:/bin`, HUB_DATA: data, ZENO_HOME: zeno, HUB_SYNC: "local", HUB_NO_MEDIC: "1", DO_NOT_TRACK: "1", ZENO_CLIENT_BASE_URL: "http://127.0.0.1:1", ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const run = async (...args: string[]) => {
    const p = spawn(...args);
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { code, out: out + err };
  };
  return { dir, app, data, zeno, run, spawn, start: () => spawn(join(app, "backend/src/cli.ts"), "start", "--foreground"), zenoCli: (...a: string[]) => run(join(app, "backend/src/cli.ts"), ...a),
    config: () => readFileSync(join(data, "config.toml"), "utf8"),
    journal: () => readdirSync(join(data, "journal")).map((f) => readFileSync(join(data, "journal", f), "utf8")).join(""),
    served: () => readFileSync(join(dir, "served"), "utf8"),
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
  test("one that is not a section of its own is left alone, and it says what to write instead", () => {
    for (const toml of [`cloud = { url = "u", name = "n" }\n[owner]\nlanguage = "en"\n`, `cloud.url = "u"\ncloud.name = "n"\n[owner]\nlanguage = "en"\n`]) {
      expect(withCloud(toml, { url: "u", name: "n", domain: undefined, account: null })).toBe(toml); // it says so already
      expect(() => withCloud(toml, { url: "https://new", name: "n" })).toThrow(/\[cloud\].*url = "https:\/\/new".*name = "n"/s);
    }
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
  test("a deploy leaves a config.toml that can be read, with the allow-list as a list", async () => {
    const m = primary("list", list);
    expect((await m.zenoCli("cloud", "deploy")).out).toContain("Deployed");
    expect((Bun.TOML.parse(m.config()) as any).cloud).toEqual({ url: "https://zeno.example.workers.dev", name: "zeno", allow_ips: ["203.0.113.0/24", "198.51.100.7"], poll_seconds: 5 });
    expect((await m.zenoCli("agents")).code).toBe(0);
  });
  test("a deploy does not touch a config.toml whose [cloud] it cannot change", async () => {
    const m = primary("inline", "");
    writeFileSync(join(m.data, "config.toml"), `cloud = { url = "http://127.0.0.1:1", name = "zeno" }\n${m.config()}`);
    const before = m.config(), r = await m.zenoCli("cloud", "deploy");
    expect(m.config()).toBe(before);
    expect(r.out).toContain(`url = "https://zeno.example.workers.dev"`);
    expect(m.journal()).toContain("config.toml");
    expect((await m.zenoCli("agents")).code).toBe(0);
  });
  test("so does taking over a Worker that was made with the button", async () => {
    const m = primary("adopt", `${list}account = "a"\ndomain = "zeno.example.com"\n`);
    expect((await m.zenoCli("init", "--primary", "https://team.me.workers.dev", "--token", "t")).code).toBe(0);
    expect((Bun.TOML.parse(m.config()) as any).cloud).toEqual({ url: "https://team.me.workers.dev", name: "team", allow_ips: ["203.0.113.0/24", "198.51.100.7"], poll_seconds: 5 });
    expect(m.asked("")).toBe(0);
  });

  const git = (cwd: string, ...args: string[]) => {
    const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd });
    if (r.exitCode) throw new Error(`git ${args[0]}: ${r.stderr}`);
    return r.stdout.toString().trim();
  };
  /** The same with a repository to update from. `bun install` and the release's tests are stand-ins: they are not the matter here. */
  function updating(name: string, env?: Record<string, string>) {
    const m = primary(name, `[cloud]\nurl = "http://127.0.0.1:1"\nname = "zeno"\n`, env), origin = join(m.dir, "origin.git"), dev = join(m.dir, "dev");
    writeFileSync(join(m.dir, "bin", "bun"), `#!/bin/sh\n[ "$1" != test ] || while [ -f "${m.dir}/slow-tests" ]; do sleep 0.05; done\n`); chmodSync(join(m.dir, "bin", "bun"), 0o755);
    writeFileSync(join(m.app, ".gitignore"), "node_modules\ndist\n");
    git(m.app, "init", "-q", "-b", "main"); git(m.app, "add", "-A"); git(m.app, "commit", "-qm", "one");
    git(m.dir, "clone", "-q", "--bare", m.app, origin); git(m.dir, "clone", "-q", origin, dev);
    git(m.app, "remote", "add", "origin", origin); git(m.app, "fetch", "-q", "origin"); git(m.app, "branch", "-q", "-u", "origin/main");
    /** A commit on main that changes `file`. */
    const release = (file: string) => {
      mkdirSync(join(dev, file, ".."), { recursive: true }); writeFileSync(join(dev, file), "// new\n");
      git(dev, "add", "-A"); git(dev, "commit", "-qm", file); git(dev, "push", "-q", "origin", "main");
      return git(dev, "rev-parse", "HEAD");
    };
    return { ...m, offline: join(m.dir, "offline"), signedOut: join(m.dir, "signed-out"),
      release, head: () => git(m.app, "rev-parse", "HEAD"),
      /** What was in place at the start and at the end of each deploy. */
      heads: () => (existsSync(join(m.dir, "heads")) ? readFileSync(join(m.dir, "heads"), "utf8").trim().split("\n") : []),
      hold: (what: "tests" | "deploy") => writeFileSync(join(m.dir, `slow-${what}`), ""), letGo: (what: "tests" | "deploy") => rmSync(join(m.dir, `slow-${what}`)),
      update: async (file: string) => { release(file); expect((await m.zenoCli("update")).out).toContain("self-updated"); },
      /** The daemon's check that finds the code current, some hours from now. */
      check: async (hours = 0) => { const r = await m.run("-e", `await (await import(${JSON.stringify(join(m.app, "backend/src/setup.ts"))})).catchUpWorker(Date.now() + ${hours} * 3600e3)`); expect(r).toMatchObject({ code: 0 }); },
      told: () => m.journal().match(/⚠️[^\n]*/g) ?? [] };
  }

  test("a Worker that could not be updated with the code is told once and tried again, ever more seldom", async () => {
    const m = updating("offline");
    writeFileSync(m.offline, "");
    await m.update("backend/cloud/src/new.ts");
    expect([m.asked("deploy"), m.told().length]).toEqual([1, 1]);
    expect(m.told()[0]).toMatch(/fetch failed.*tries again by itself/);
    await m.check(0.1);
    expect(m.asked("deploy")).toBe(1); // not yet
    for (let h = 1; h <= 24; h++) await m.check(h);
    expect(m.asked("deploy")).toBeGreaterThan(3);
    expect(m.asked("deploy")).toBeLessThan(8);
    await m.update("backend/cloud/src/newer.ts"); // fails as well
    expect(m.told().length).toBe(1);
    rmSync(m.offline); // the network is back
    const tries = m.asked("deploy");
    await m.check(24 * 9);
    await m.check(24 * 10); await m.check(24 * 11);
    expect([m.asked("deploy") - tries, m.served()]).toEqual([1, "built here"]);
    writeFileSync(m.offline, "");
    writeFileSync(join(m.data, "config.toml"), m.config().replace("auto = true", "auto = false")); // no checks, so nothing tries again
    await m.update("backend/cloud/src/newest.ts");
    expect(m.told().length).toBe(2); // another failure
    expect(m.told()[1]).not.toContain("by itself");
  }, 120_000);

  test("code that came without a deploy, by the installer or in an update that was cut off, goes up at the next check", async () => {
    const m = updating("moved");
    await m.zenoCli("cloud", "deploy");
    await m.check();
    expect(m.asked("deploy")).toBe(1);
    for (const [file, deploys] of [["backend/src/new.ts", 1], ["src/new.ts", 2]] as const) {
      writeFileSync(join(m.app, file), "// new\n"); git(m.app, "add", "-A"); git(m.app, "commit", "-qm", file); git(m.app, "push", "-q", "origin", "main");
      await m.check(); await m.check();
      expect([file, m.asked("deploy")]).toEqual([file, deploys]);
    }
  }, 120_000);

  test("the daemon does so by itself", async () => {
    const m = updating("daemon");
    writeFileSync(join(m.zeno, "worker-deployed.json"), JSON.stringify({ rev: "0000000", client: "", failed: 1, next: 1 }));
    writeFileSync(join(m.data, "config.local.toml"), `[host]\nname = "me"\ntick_seconds = 1\n`);
    // not the primary, which would open the port that a Zeno of this computer has
    writeFileSync(join(m.data, "config.toml"), m.config().replace(`primary = "me"`, `primary = "another"`).replace("[cloud]", `[cloud]\ndeploy_host = "me"`));
    const daemon = m.start();
    try {
      for (const end = Date.now() + 60_000; Date.now() < end && !/"rev":"[0-9a-f]{40}"/.test(readFileSync(join(m.zeno, "worker-deployed.json"), "utf8")); ) await Bun.sleep(100);
      expect([m.asked("deploy"), JSON.parse(readFileSync(join(m.zeno, "worker-deployed.json"), "utf8"))]).toEqual([1, { rev: git(m.app, "rev-parse", "HEAD"), client: "" }]);
    } finally { daemon.kill("SIGKILL"); await daemon.exited; }
  }, 120_000);

  const until = async (what: string, ok: () => boolean) => { for (const end = Date.now() + 60_000; !ok(); await Bun.sleep(50)) if (Date.now() > end) throw new Error(`still no ${what}`); };
  test("an update waits for a deploy, and a deploy for an update and its tests, also in another terminal", async () => {
    const m = updating("apart"), one = m.head(), cli = (...a: string[]) => m.spawn(join(m.app, "backend/src/cli.ts"), ...a);
    m.hold("deploy");
    const deploy = cli("cloud", "deploy");
    await until("deploy", () => m.heads().length === 1);
    const two = m.release("src/two.ts"), update = cli("update");
    await Bun.sleep(1500);
    expect(m.head()).toBe(one);
    m.letGo("deploy");
    expect([await deploy.exited, await update.exited, m.head()]).toEqual([0, 0, two]);
    expect(m.heads()).toEqual([one, one, two, two]);

    m.hold("tests");
    const three = m.release("src/three.ts"), next = cli("update");
    await until("new code", () => m.head() === three);
    await m.check(); // leaves it alone
    const asked = cli("cloud", "deploy");
    await Bun.sleep(1500);
    expect(m.heads().length).toBe(4);
    m.letGo("tests");
    expect([await next.exited, await asked.exited]).toEqual([0, 0]);
    expect(m.heads().slice(4)).toEqual([three, three, three, three]);

    m.hold("tests");
    const four = m.release("src/four.ts"), killed = cli("update");
    await until("new code", () => m.head() === four);
    killed.kill("SIGKILL"); await killed.exited;
    await m.check();
    expect(m.heads().length).toBe(8);
    expect((await m.zenoCli("cloud", "deploy")).out).toContain("Deployed"); // what was there before
    expect([m.heads().slice(8), m.head()]).toEqual([[three, three], three]);
    m.letGo("tests");
    await m.check(); // a deploy that was cut off leaves nothing to take back
    writeFileSync(join(m.zeno, "update-testing"), `${three} ${three} 999999999`);
    rmSync(join(m.zeno, "update-rejected"));
    expect((await m.zenoCli("update")).out).toContain("self-updated");
    expect(m.head()).toBe(four);
  }, 180_000);

  test("the daemon takes no update below its own deploy, and a stop waits for that", async () => {
    const m = updating("below"), one = m.head();
    writeFileSync(join(m.zeno, "worker-deployed.json"), JSON.stringify({ rev: "0000000", client: "", failed: 1, next: 1 }));
    writeFileSync(join(m.data, "config.local.toml"), `[host]\nname = "me"\ntick_seconds = 1\n`);
    writeFileSync(join(m.data, "config.toml"), m.config().replace(`primary = "me"`, `primary = "another"`).replace("[cloud]", `[cloud]\ndeploy_host = "me"`));
    m.hold("deploy");
    const daemon = m.start();
    try {
      await until("deploy", () => m.heads().length === 1);
      const two = m.release("backend/src/two.ts");
      writeFileSync(join(m.data, "fleet/update.json"), JSON.stringify({ at: new Date().toISOString(), by: "owner" }));
      await Bun.sleep(2500);
      expect(m.head()).toBe(one);
      daemon.kill("SIGTERM");
      await Bun.sleep(500);
      expect(daemon.exitCode).toBe(null);
      m.letGo("deploy");
      expect(await daemon.exited).toBe(0);
      expect(m.heads()).toEqual([one, one]);
      expect([m.head(), two === one]).toEqual([one, false]);
    } finally { daemon.kill("SIGKILL"); await daemon.exited; }
  }, 120_000);

  test("a computer that is not signed in to Cloudflare deploys nothing, and one that never deployed asks nobody", async () => {
    const m = updating("signed-out");
    await m.check();
    expect(m.asked("")).toBe(0);
    writeFileSync(m.signedOut, "");
    await m.update("backend/cloud/src/new.ts");
    for (let h = 1; h <= 24; h++) await m.check(h);
    expect(m.asked("whoami")).toBeLessThan(8);
    expect([m.asked("deploy"), m.told().length]).toEqual([0, 1]);
    expect(m.told()[0]).toContain("bunx wrangler login");
  }, 120_000);

  test("the web client of a release goes up when it is published, which is after its code", async () => {
    const files: Record<string, Uint8Array | string> = {}, requests: string[] = [];
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (q) => { const f = new URL(q.url).pathname.slice(1); requests.push(f); return new Response(files[f] ?? null, { status: f in files ? 200 : 404 }); } });
    const publish = (v: string) => {
      const d = join(W, `client-${v}`); mkdirSync(d); writeFileSync(join(d, "index.html"), v);
      Bun.spawnSync(["tar", "-czf", "../client.tar.gz", "."], { cwd: d });
      files["zeno-web.tar.gz"] = new Uint8Array(readFileSync(join(W, "client.tar.gz")));
      files.sha256sums = `${new Bun.CryptoHasher("sha256").update(files["zeno-web.tar.gz"]).digest("hex")}  zeno-web.tar.gz\n`;
    };
    try {
      const m = updating("web", { ZENO_CLIENT_BASE_URL: `http://127.0.0.1:${server.port}` });
      rmSync(join(m.app, "dist"), { recursive: true });
      publish("1.0.0");
      await m.update("src/version.ts"); // the code of 1.0.1, whose release is still being built
      expect(m.served()).toBe("1.0.0");
      requests.length = 0;
      await m.check();
      expect([requests, m.asked("deploy")]).toEqual([["sha256sums"], 1]);
      publish("1.0.1"); requests.length = 0;
      await m.check();
      expect([requests, m.served(), m.asked("deploy")]).toEqual([["sha256sums", "zeno-web.tar.gz"], "1.0.1", 2]);
      publish("1.0.2");
      await m.run("-e", `await (await import(${JSON.stringify(join(m.app, "backend/src/webclient.ts"))})).ensureWebClient()`); // a daemon that starts takes it for itself
      await m.check();
      expect(m.served()).toBe("1.0.2");
      expect(m.told()).toEqual([]);
    } finally { server.stop(true); }
  }, 120_000);
});
