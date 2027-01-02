// install.sh as people run it, piped into bash: with a home of its own, no network, and stand-ins for git's remote, the service manager
// and the AI tools, which only write down that they were asked.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const W = mkdtempSync(join(tmpdir(), "zeno-install-")), SRC = resolve(import.meta.dir, "../.."), origin = join(W, "origin");
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const path = new URL(req.url).pathname, code = (await req.json().catch(() => ({})) as any).code;
  if (code === "DOWNDOWN") return Response.json({ error: "try later" }, { status: 503 });
  if (code === "GOODCODE") return Response.json({ session: "s" });
  if (path === "/api/auth/pair" || path === "/api/guest/join") return Response.json({ error: "wrong or expired code" }, { status: 401 });
  return path === "/api/host/join" ? Response.json({ token: "m" }) : new Response("down", { status: 503 }); // the sync breaks
} });
const url = `http://127.0.0.1:${server.port}`;
afterAll(() => { server.stop(true); rmSync(W, { recursive: true, force: true }); });

async function install(name: string, ...args: string[]) {
  const home = join(W, name, "home"), bin = join(W, name, "bin"), asked = join(W, name, "asked"), git = Bun.which("git")!;
  for (const d of [home, bin]) mkdirSync(d, { recursive: true });
  const fake = (cmd: string, script: string) => { writeFileSync(join(bin, cmd), `#!/bin/bash\n${script}\n`); chmodSync(join(bin, cmd), 0o755); };
  fake("git", `args=(); for a in "$@"; do [ "$a" = "https://github.com/EggFine/Zeno.git" ] && a="${origin}"; args+=("$a"); done\nexec "${git}" "\${args[@]}"`);
  fake("bun", `case "$1" in upgrade) exit 0;; install) ln -s "${SRC}/node_modules" node_modules; exit;; esac\nexec "${process.execPath}" "$@"`);
  for (const cli of ["claude", "codex"]) fake(cli, `[ "$1" = --version ] || echo "AI" >> "${asked}"; cat >/dev/null`);
  for (const cmd of ["systemctl", "launchctl", "loginctl", "journalctl", "gh", "curl"]) fake(cmd, `echo "${cmd} $*" >> "${asked}"; exit 1`);
  const env = { HOME: home, USER: "me", PATH: `${bin}:/usr/bin:/bin` };
  const p = Bun.spawn(["bash", "-s", "--", ...args], { cwd: home, stdin: new Blob([readFileSync(join(SRC, "install.sh"))]), env, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  const calls = existsSync(asked) ? readFileSync(asked, "utf8") : "";
  return { code, out: out + err, ai: /^AI$/m.test(calls), service: /^(systemctl|launchctl) .*(enable|bootstrap|start)/m.test(calls) };
}

describe.skipIf(process.platform === "win32")("install.sh", () => {
  beforeAll(() => { // the repository as it is here
    for (const f of ["backend", "src", "bin", "package.json", "bun.lock", "tsconfig.json"]) cpSync(join(SRC, f), join(origin, f), { recursive: true, filter: (p) => !/node_modules|\.spec\.ts$/.test(p) });
    for (const a of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-qm", "x"]]) Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: origin });
  });
  test("a pairing link that was refused ends with what to do, not with an AI that repairs", async () => {
    const r = await install("link", `${url}/#pair=AB12CD34`);
    expect(r).toMatchObject({ code: 1, ai: false, service: false });
    expect(r.out).toContain("wrong or expired code");
    expect(r.out).toContain("zeno pair");
  });
  test("so does a guest's code", async () => {
    const r = await install("guest", "--guest", url, "AB12CD34");
    expect(r).toMatchObject({ code: 1, ai: false, service: false });
    expect(r.out).toContain("wrong or expired code");
    expect(r.out).toContain("zeno guest invite");
  });
  test("a server that is down is no used-up link, nor is no server at all", async () => {
    const r = await install("down", `${url}/#pair=DOWNDOWN`);
    expect(r.out).toContain("verification failed (503)");
    expect([r.code, /new one/.test(r.out), r.service]).toEqual([1, false, false]);
    const none = await install("none", "--guest", "http://127.0.0.1:1", "AB12CD34");
    expect(none.out).toContain("join failed");
    expect([none.code, /new one/.test(none.out), none.ai, none.service]).toEqual([1, false, false, false]);
  });
  test("an installation that breaks still gets the medic", async () => {
    const r = await install("broken", `${url}/#pair=GOODCODE`);
    expect(r.out).toContain("could not sync");
    expect({ failed: r.code !== 0, ai: r.ai, service: r.service }).toEqual({ failed: true, ai: true, service: false });
  });
});
