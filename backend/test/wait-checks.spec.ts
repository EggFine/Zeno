// The checks of waiting tasks run beside the tick: one that hangs holds up nothing, and what it says late counts only
// for the wait it was started for.
import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { finishedWaits, parkedWaitBase, runWaitCheck, startWaitChecks, wakeParents } from "../src/cli";
import { P, readDoc, writeDoc } from "../src/core";
import { MAX_WAKES } from "../src/waits";
import { tickCases } from "./tick-cases";

/** Bash reads a Windows "C:\..." path as an escape. */
const posix = (p: string) => p.replace(/\\/g, "/");
const dir = () => posix(mkdtempSync(join(tmpdir(), "zeno-checks-")));
const until = async (ok: () => boolean) => { for (let i = 0; i < 600 && !ok(); i++) await Bun.sleep(50); expect(ok()).toBe(true); };
const waiting = (id: string) => P("tasks", "waiting", `${id}.md`);
const park = (id: string, cmd: string, extra: Record<string, string> = {}) =>
  writeDoc(waiting(id), { id, title: "wait", wait_kind: "event", parked_at: "2026-12-31T10:00:00Z", wait_check: cmd, wait_check_base: `1 ${cmd}`, ...extra }, "x");
/** A check that says when it runs, and exits 0 once `go` is there. */
const held = (d: string) => `echo x >> ${d}/runs; until test -f ${d}/go; do sleep 0.05; done`;
const runs = (d: string) => existsSync(`${d}/runs`) ? readFileSync(`${d}/runs`, "utf8").trim().split("\n").length : 0;

tickCases({
  "a tick does not wait for a check that hangs; a later tick takes its answer": `
    const dir = P("check").replace(/\\\\/g, "/");
    mkdirSync(dir, { recursive: true });
    const cmd = "until test -f " + dir + "/go; do sleep 0.05; done; echo over > " + dir + "/over";
    writeDoc(file("waiting", "T-9701"), { id: "T-9701", title: "wait", wait_kind: "event", parked_at: core.now(), wait_check: cmd, wait_check_base: "1 " + cmd }, "x");
    here = "primary";
    await tick(cfg, true);
    assert.ok(existsSync(file("waiting", "T-9701")), "woken without an answer");
    writeFileSync(dir + "/go", "");
    for (let i = 0; i < 400 && !existsSync(dir + "/over"); i++) await Bun.sleep(50);
    assert.ok(existsSync(dir + "/over"), "the tick waited until the check was ended");
    for (let i = 0; i < 100 && existsSync(file("waiting", "T-9701")); i++) { await Bun.sleep(100); await tick(cfg, true); }
    assert.ok(!existsSync(file("waiting", "T-9701")), "its answer was lost");`,
  "a tick by hand ends at its limit, however many checks hang, and leaves none running": `
    const dir = P("check").replace(/\\\\/g, "/");
    mkdirSync(dir, { recursive: true });
    for (let i = 10; i < 20; i++) {
      const id = "T-97" + i, cmd = "touch " + dir + "/" + id + "; until test -f " + dir + "/go; do sleep 0.05; done; touch " + dir + "/over";
      writeDoc(file("waiting", id), { id, title: "wait", wait_kind: "event", parked_at: core.now(), wait_check: cmd, wait_check_base: "1 " + cmd }, "x");
    }
    here = "primary";
    const t0 = Date.now();
    await tick(cfg, false, 1500);
    assert.ok(Date.now() - t0 < 30_000, "it took " + (Date.now() - t0) + " ms");
    const begun = list(dir, /^T-/).length;
    await Bun.sleep(500);
    assert.equal(list(dir, /^T-/).length, begun, "another check was started");
    writeFileSync(dir + "/go", "");
    await Bun.sleep(500);
    if (process.platform !== "win32") assert.ok(!existsSync(dir + "/over"), "a check was left running");`, // see the last test
});

test("one check per task at a time, and its answer is taken once", async () => {
  const d = dir(), id = "T-9711";
  park(id, held(d));
  const t0 = Date.now();
  const first = startWaitChecks(t0);
  await until(() => runs(d) === 1);
  await startWaitChecks(t0 + 3600_000); // due again by the clock, but the first has not ended
  expect(finishedWaits().size).toBe(0);
  writeFileSync(`${d}/go`, "");
  await first;
  await startWaitChecks(t0 + 7200_000); // ended, and its answer not taken yet
  expect(runs(d)).toBe(1);
  expect([...finishedWaits()]).toEqual([id]);
  expect(finishedWaits().size).toBe(0);
  rmSync(waiting(id));
});

test("an answer for a wait that is over by then is thrown away", async () => {
  const change: Record<string, (id: string, cmd: string) => void> = {
    "T-9721": (id) => rmSync(waiting(id)), // woken, or closed
    "T-9722": (id, cmd) => park(id, cmd, { parked_at: "2026-12-31T11:00:00Z" }), // ran and parked again on the same check
    "T-9723": (id) => park(id, "false"), // parked on something else
    "T-9724": (id, cmd) => park(id, cmd, { paused: "yes" }),
  };
  const d = dir(), cmd = held(d), ids = Object.keys(change);
  for (const id of [...ids, "T-9725"]) park(id, cmd);
  const all = startWaitChecks();
  await until(() => runs(d) === 5);
  for (const id of ids) change[id](id, cmd);
  writeFileSync(`${d}/go`, "");
  await all;
  expect([...finishedWaits()]).toEqual(["T-9725"]); // the one that still waits
  expect(readDoc(waiting("T-9723")).meta.wait_check_base).toBe("1 false"); // not overwritten by the old check
  for (const id of [...ids.slice(1), "T-9725"]) rmSync(waiting(id));
});

test("eight checks run at once, the others after them", async () => {
  const d = dir(), ids = Array.from({ length: 11 }, (_, i) => `T-97${30 + i}`);
  for (const id of ids) park(id, held(d));
  const all = startWaitChecks();
  await until(() => runs(d) === 8);
  await Bun.sleep(300);
  expect(runs(d)).toBe(8);
  writeFileSync(`${d}/go`, "");
  await all;
  expect(runs(d)).toBe(11);
  expect([...finishedWaits()].sort()).toEqual(ids);
  for (const id of ids) rmSync(waiting(id));
});

// Git Bash's children are not in the Windows process tree
test.skipIf(process.platform === "win32")("a check over its time limit ends with everything it started", async () => {
  const d = dir();
  expect(await runWaitCheck(`(while sleep 0.05; do echo x >> ${d}/runs; done) & wait`, 1500)).toBeUndefined();
  await Bun.sleep(200);
  const last = runs(d);
  await Bun.sleep(600);
  expect(runs(d)).toBe(last);
});

test.skipIf(process.platform === "win32")("a check that cannot reach GitHub says nothing about the wait", async () => {
  const d = dir(), path = process.env.PATH;
  // gh, as it exits and speaks: with the checks still pending, and without a connection
  writeFileSync(`${d}/gh`, `#!/bin/sh\nif [ -e "${d}/says" ]; then cat "${d}/says" >&2; exit 1; fi\necho pending; exit 8\n`);
  chmodSync(`${d}/gh`, 0o755);
  process.env.PATH = `${d}${delimiter}${path}`;
  try {
    const cmd = "gh pr checks 123 -R acme/app", id = "T-9741";
    park(id, cmd, { wait_kind: "ci", wait_check_base: `8 ${cmd}` });
    for (const says of ["error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com", "error connecting to proxy.example\ncheck your internet connection or https://githubstatus.com",
      'Post "https://api.github.com/graphql": proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused', 'failed to get run: Get "https://api.github.com/repos/acme/app/actions/runs/1": net/http: TLS handshake timeout',
      "HTTP 502: Bad Gateway (https://api.github.com/graphql)", "HTTP 503 (https://api.github.com/graphql)", "gh: Server Error (HTTP 502)", "gh: HTTP 502",
      "GraphQL: API rate limit already exceeded for user ID 1.", "HTTP 403: API rate limit exceeded for user ID 1. (https://api.github.com/graphql)", "gh: You have exceeded a secondary rate limit. Please wait a few minutes before you try again. (HTTP 403)",
      "fatal: unable to access 'https://github.com/acme/app/': Failed to connect to 127.0.0.1 port 9 after 0 ms: Couldn't connect to server", "fatal: unable to access 'https://github.com/acme/app/': The requested URL returned error: 502",
      "curl: (6) Could not resolve host: github.com", "ssh: connect to host github.com port 22: Connection timed out"]) {
      writeFileSync(`${d}/says`, `${says}\n`);
      expect([says, await runWaitCheck(cmd)]).toEqual([says, undefined]);
      expect(await runWaitCheck(`test "$(gh pr view 123 --json state -q .state)" != OPEN`)).toBeUndefined(); // no answer is not another state
    }
    await startWaitChecks();
    expect(finishedWaits().size).toBe(0);
    rmSync(`${d}/says`);
    expect(await runWaitCheck(cmd)).toBe(8);
    // what other programs say, GitHub's name in it or not, and what GitHub did answer
    for (const says of ["no pull requests found", "error connecting to /tmp/tmux-1000/github-ci (No such file or directory)", "error connecting to /tmp/tmux-1000/github.com (No such file or directory)",
      "github.com/acme/app/store: dial tcp 127.0.0.1:5432: connect: connection refused", "--- FAIL: github.com/acme/app/net TestSlow: i/o timeout", "toomanyrequests: API rate limit exceeded", "glab: secondary rate limit reached",
      "HTTP 503: Service Unavailable (https://ci.example/hooks/github.com/acme)", "curl: (6) Could not resolve host: github.com.example", "curl: (22) The requested URL returned error: 503",
      "fatal: unable to access 'https://github.com/acme/app/': The requested URL returned error: 403", "HTTP 404: Not Found (https://api.github.com/repos/acme/app)"]) {
      writeFileSync(`${d}/says`, `${says}\n`);
      expect([says, await runWaitCheck(cmd)]).toEqual([says, 1]);
    }
    rmSync(waiting(id));
  } finally { process.env.PATH = path; }
  // another server that refuses connections is what such a check asks about
  expect(await runWaitCheck("echo 'curl: (7) Failed to connect to localhost port 3000: Connection refused' >&2; exit 7")).toBe(7);
  // and nobody waits for a process the check left behind with its output open
  const t0 = Date.now();
  expect(await runWaitCheck("sleep 20 & exit 3")).toBe(3);
  expect(Date.now() - t0).toBeLessThan(10_000);
});

test.skipIf(process.platform === "win32")("a wait that began while GitHub was out of reach ends with the first answer", async () => {
  const d = dir(), path = process.env.PATH, cmd = "gh pr checks 123 -R acme/app";
  writeFileSync(`${d}/gh`, `#!/bin/sh\n. "${d}/now"\n`);
  chmodSync(`${d}/gh`, 0o755);
  process.env.PATH = `${d}${delimiter}${path}`;
  const now = (line: string) => writeFileSync(`${d}/now`, `${line}\n`);
  const offline = `echo 'Post "https://api.github.com/graphql": dial tcp: lookup api.github.com: no such host' >&2; exit 1`;
  try {
    // the checks passed meanwhile, or failed, for which gh exits as it does without a connection; still pending, it is woken once for nothing
    for (const [id, line] of [["T-9751", "exit 0"], ["T-9752", "echo failing; exit 1"], ["T-9753", "exit 8"]]) {
      now(offline);
      const base = await parkedWaitBase(cmd);
      park(id, cmd, { wait_kind: "human", wait_check_base: base! }); // without an end by the clock
      await startWaitChecks();
      expect(finishedWaits().size).toBe(0); // no connection still
      now(line);
      await startWaitChecks(Date.now() + 3600_000);
      expect([...finishedWaits()]).toEqual([id]);
      expect(base).toBe(`-1 ${cmd}`);
      rmSync(waiting(id));
    }
  } finally { process.env.PATH = path; }
});

test.skipIf(process.platform === "win32")("a computer that never reaches GitHub does not take a wait up again without end", async () => {
  const d = dir(), path = process.env.PATH, cmd = "gh pr checks 123 -R acme/app", id = "T-9754";
  writeFileSync(`${d}/gh`, `#!/bin/sh\ntest -e "${d}/reached" || { echo 'Get "https://api.github.com/user": EOF' >&2; exit 1; }\nexit 8\n`);
  chmodSync(`${d}/gh`, 0o755);
  process.env.PATH = `${d}${delimiter}${path}`;
  const inbox = P("tasks", "inbox", `${id}.md`), blocked = P("tasks", "blocked", `${id}.md`);
  let wakes: string | undefined, woken = 0;
  mkdirSync(P("journal"), { recursive: true });
  try {
    for (; woken <= MAX_WAKES && !existsSync(blocked); woken++) {
      rmSync(`${d}/reached`, { force: true });
      const base = await parkedWaitBase(cmd); // on the computer that runs the task
      park(id, cmd, { wait_kind: "ci", wait_check_base: base!, parked_at: new Date(Date.now() + woken).toISOString(), wake_at: new Date(Date.now() + 3600_000).toISOString(), ...(wakes ? { wakes } : {}) });
      writeFileSync(`${d}/reached`, "");
      await startWaitChecks(Date.now() + woken * 7200_000); // on the primary, which reaches it: still pending
      wakeParents("primary", finishedWaits());
      if (existsSync(inbox)) { wakes = readDoc(inbox).meta.wakes; rmSync(inbox); }
    }
    expect(existsSync(blocked)).toBe(true); // and the owner was told
  } finally { process.env.PATH = path; rmSync(blocked, { force: true }); rmSync(waiting(id), { force: true }); }
});
