// What comes back from a guest machine. The agent works in a fresh clone that is deleted afterwards, so whatever is not handed in
// then is gone.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_RESULT } from "../cloud/src/guests";
import { fitResult } from "../src/guest";

const W = mkdtempSync(join(tmpdir(), "zeno-guest-run-")), bin = join(W, "bin"), repo = join(W, "repo"), home = join(W, "guest"), empty = join(W, "empty");
const posts: any[] = [], log: string[] = [];
let answers: number[] = [], tasks: any[] = [];
const server = Bun.serve({ port: 0, async fetch(req) {
  const p = new URL(req.url).pathname;
  if (p === "/api/guest/next") { log.push("next"); return Response.json({ task: tasks.shift() ?? null }); }
  if (p !== "/api/guest/result") return new Response("", { status: 404 });
  const raw = await req.text(), status = answers.shift() ?? (raw.length > MAX_RESULT ? 413 : 200);
  log.push(`result ${status}`);
  if (status === 200) posts.push(JSON.parse(raw));
  return Response.json({}, { status });
} });
const git = (cwd: string, ...a: string[]) => Bun.spawnSync([Bun.which("git")!, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd });
/** What the agent does in the clone. */
const agent = (script: string) => { writeFileSync(join(bin, "claude"), `#!/bin/sh\ncat >/dev/null\n${script}\n`); chmodSync(join(bin, "claude"), 0o755); };
beforeAll(() => {
  for (const d of [bin, repo, home, empty]) mkdirSync(d, { recursive: true });
  mkdirSync(join(repo, "conf")); writeFileSync(join(repo, "conf/.env.test"), "old\n");
  writeFileSync(join(repo, "a.txt"), "one\n"); writeFileSync(join(repo, ".gitignore"), "out/\n");
  git(empty, "init", "-q"); git(repo, "init", "-q"); git(repo, "add", "-A"); git(repo, "commit", "-qm", "x");
  // the repository is an https:// one; this stands in for its server
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$*" in *" clone "*/empty*) exec ${Bun.which("git")} clone -q ${empty} repo;; *" clone "*) exec ${Bun.which("git")} clone -q ${repo} repo;; esac\nexec ${Bun.which("git")} "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  writeFileSync(join(home, "guest.json"), JSON.stringify({ url: server.url.origin, id: "G-1", token: "g_x" }));
});
beforeEach(() => { posts.length = log.length = 0; answers = []; tasks = []; });
afterAll(() => { server.stop(true); rmSync(W, { recursive: true, force: true }); });
/** One round of `zeno guest run` as the service runs it. */
async function round() {
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "../src/cli.ts"), "guest", "run", "--once", "--cli", "claude"], { env: { ...process.env, ZENO_GUEST_HOME: home, PATH: `${bin}:${process.env.PATH}` }, stdout: "pipe", stderr: "pipe" });
  await p.exited;
}
const task = (id: string, name = "r") => ({ id, title: "Write a test", body: "", repo: `https://127.0.0.1:1/o/${name}` });
/** The folder the answer names, and all there are. */
const kept = (p: any) => p.text.match(/The whole folder is still at (\S+) on this machine for 30 days/)?.[1] ?? "none";
const folders = () => readdirSync(home).filter((f) => f.startsWith("zeno-work-")).map((f) => join(home, f));
const unix = test.skipIf(process.platform === "win32"); // the stand-ins are shell scripts

unix("all the agent changed comes back as a patch that applies: new files, pictures, and what it staged", async () => {
  tasks = [task("T-1")];
  agent(`echo two >> a.txt; git add a.txt; mkdir -p test out; echo 'the new test' > test/new.spec.ts; echo built > out/x; printf 'P\\000\\001' > logo.png; echo "Wrote a test"`);
  await round();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ id: "T-1", ok: true, text: "Wrote a test\n" });
  const copy = join(W, "copy");
  git(W, "clone", "-q", repo, copy); writeFileSync(join(W, "p.patch"), posts[0].patch);
  expect(git(copy, "apply", join(W, "p.patch")).exitCode).toBe(0);
  expect(readFileSync(join(copy, "a.txt"), "utf8")).toBe("one\ntwo\n");
  expect(readFileSync(join(copy, "test/new.spec.ts"), "utf8")).toBe("the new test\n");
  expect([...readFileSync(join(copy, "logo.png"))]).toEqual([80, 0, 1]);
  expect(existsSync(join(copy, "out"))).toBe(false); // the repository ignores it
  expect(folders()).toEqual([]); // all is in the result, so nothing of it stays here
});

unix("a repository without a commit, and one that is still locked, bring their work back too", async () => {
  tasks = [task("T-9", "empty"), task("T-10")];
  agent("echo new > b.txt; touch .git/index.lock; echo done");
  await round(); await round();
  expect(posts.map((p) => [p.text, p.patch.match(/^\+\w.*/gm)])).toEqual([["done\n", ["+new"]], ["done\n", ["+new"]]]);
});

unix("what cannot be in the patch is named in the answer, and the folder stays", async () => {
  tasks = [task("T-8"), task("T-11"), task("T-12", "empty")];
  agent("echo two >> a.txt; git init -q inner; echo draft > inner/f; echo done");
  await round(); // git cannot add that one
  expect(posts[0].patch).toContain("+two");
  expect(posts[0].text).toMatch(/^done\n\n\n\[Git could not take in all the changes.*inner/);
  expect(readFileSync(join(kept(posts[0]), "repo/inner/f"), "utf8")).toBe("draft\n");

  agent(`echo two >> a.txt; git init -q inner; cd inner; echo draft > f; git add f; git -c user.name=t -c user.email=t@t commit -qm x; echo done`);
  await round(); // of this one it would hand in only the number of the commit
  expect(posts[1].patch).toContain("+two");
  expect(posts[1].patch).not.toContain("Subproject");
  expect(posts[1].text).toContain("Not in the patch, as they are repositories of their own: inner.");
  expect(readFileSync(join(kept(posts[1]), "repo/inner/f"), "utf8")).toBe("draft\n");

  git(home, "init", "-q"); // people keep their home folder in git: that one is not meant
  agent("echo two >> a.txt; echo broken > .git/HEAD; echo done");
  await round();
  expect(posts[2]).toMatchObject({ id: "T-12", ok: true });
  expect(posts[2].text).toMatch(/^done\n\n\n\[Git could not take in all the changes/);
  expect(posts[2].patch).toBeUndefined();
  expect(readFileSync(join(kept(posts[2]), "repo/a.txt"), "utf8")).toBe("two\n");

  // for some weeks, not for good
  const last = Date.now() / 1000 - 31 * 86_400;
  utimesSync(kept(posts[0]), last, last);
  await round();
  expect(folders().sort()).toEqual([kept(posts[1]), kept(posts[2])].sort());
});

unix("a file that looks like a secret stays on the guest machine, and the answer names it", async () => {
  tasks = [task("T-14")];
  agent(`for f in .env conf/.env.local conf/tls.pem id_ed25519; do echo not-for-others > $f; done; for f in .env.example .envrc id_map env.ts conf/.env.test; do echo fine > $f; done; echo done`);
  await round();
  expect(posts[0].text).toStartWith("done\n\n\n[Left out, as they look like secrets: .env, conf/.env.local, conf/tls.pem, id_ed25519.]\n\n[The whole folder is still at ");
  expect(JSON.stringify(posts[0])).not.toContain("not-for-others");
  expect(posts[0].patch.match(/^\+\+\+ .*/gm)).toEqual(["+++ b/.env.example", "+++ b/.envrc", "+++ b/conf/.env.test", "+++ b/env.ts", "+++ b/id_map"]); // one of them the repository has already
  expect(readFileSync(join(kept(posts[0]), "repo/.env"), "utf8")).toBe("not-for-others\n"); // it may be all the work there was
});

unix("finished work waits for the Worker, also over a restart, and comes before new work", async () => {
  tasks = [task("T-2"), task("T-3")]; answers = [503, 429];
  agent("echo done");
  await round(); // not taken
  await round(); // five minutes later: still not, and nothing new is begun
  expect(log).toEqual(["next", "result 503", "result 429"]);
  await round();
  expect(log.slice(3)).toEqual(["result 200", "next", "result 200"]);
  expect(posts.map((p) => p.id)).toEqual(["T-2", "T-3"]);
  // refused for good (the first try had arrived after all): it does not hold up the next
  tasks = [task("T-4"), task("T-5")]; answers = [503, 403];
  await round(); await round();
  expect(posts.map((p) => p.id)).toEqual(["T-2", "T-3", "T-5"]);
  expect(existsSync(join(home, "result.json"))).toBe(false);
});

unix("a patch of the usual size comes whole; what does not fit in a result is named and kept on the guest machine", async () => {
  const lines = (n: number) => `yes 'a line "quoted" of forty characters or so' | head -n ${n}`;
  tasks = [task("T-6")];
  agent(`${lines(3000)} > long.txt; echo "Wrote a long file"`); // over 120,000 characters
  await round();
  expect(posts[0].patch.match(/^\+a line/gm)).toHaveLength(3000);
  expect(posts[0].text).toBe("Wrote a long file\n");

  tasks = [task("T-7")];
  agent(`echo first > a1.txt; ${lines(9000)} > 很长.txt; echo last > z.txt; ${lines(9000)}; echo "Wrote a huge file"`);
  await round();
  expect(log.at(-1)).toBe("result 200");
  const { text, patch } = posts[1];
  expect(text).toContain(`Wrote a huge file\n\n\n[The changes are too long for one result. Not in the patch: 很长.txt. All of them are in ${join(home, "T-7.patch")}`);
  expect(patch.match(/^\+\+\+ .*/gm)).toEqual(["+++ b/a1.txt", "+++ b/z.txt"]); // whole files only
  expect(readFileSync(join(home, "T-7.patch"), "utf8").match(/^\+a line/gm)).toHaveLength(9000);

  // it stays for some weeks, not for good
  const last = Date.now() / 1000 - 31 * 86_400;
  for (const name of ["T-5.patch", "driver.patch"]) { writeFileSync(join(home, name), ""); utimesSync(join(home, name), last, last); }
  for (const name of ["zeno-work-aB3dE6", "work-projects"]) { mkdirSync(join(home, name)); utimesSync(join(home, name), last, last); }
  await round();
  expect(readdirSync(home).filter((f) => /patch$|^work-/.test(f)).sort()).toEqual(["T-7.patch", "driver.patch", "work-projects"]); // the last two are somebody else's
  expect(existsSync(join(home, "zeno-work-aB3dE6"))).toBe(false);
  rmSync(join(home, "work-projects"), { recursive: true }); rmSync(join(home, "driver.patch"));
});

test("a result never grows over what the Worker takes, whatever is in it", () => {
  const file = (name: string, body: string) => `diff --git a/${name} b/${name}\n${body}`;
  for (const [text, patch] of [['"\n'.repeat(300_000), ""], ["\u0001".repeat(100_000), file("x", "+y\n".repeat(90_000))], ["字".repeat(300_000), file("x", "+\t\"\n".repeat(20_000)) + file("y", "+z\n")]] as const) {
    const r = fitResult(text, patch);
    expect(JSON.stringify({ id: "T-0001", ok: true, text: r.text, patch: r.patch }).length).toBeLessThan(MAX_RESULT - 3_000);
    expect(r.text.length).toBeGreaterThan(5_000);
    expect(text.endsWith(r.text)).toBe(true);
  }
});
