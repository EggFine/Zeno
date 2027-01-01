import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { alive } from "../src/bench";
import { describeLeftovers, leftovers, parseProcs, reapLeftovers, taskMarkEnv } from "../src/leftovers";

const mark = (id: string, data?: string) => `ZENO_TASK=${taskMarkEnv(id, data).ZENO_TASK}`;

test("ps lines give each process the task that started it, of this data folder only", () => {
  const procs = parseProcs([
    `  10  1  9 /usr/bin/cargo check HOME=/h ${mark("T-1")} LANG=C`,
    `  11  1  9 grep  ${mark("T-1")} HOME=/h ${mark("T-J2")}`, // arguments may quote another task's mark
    `  12  1  9 cargo build ${mark("T-1", "/other/data")}`,
    "  13  1  9 cargo build",
    "not a process",
  ].join("\n"));
  expect(procs.map((p) => [p.pid, p.group, p.task])).toEqual([[10, 9, "T-1"], [11, 9, "T-J2"], [12, 9, undefined], [13, 9, undefined]]);
});

test("closed tasks' processes are picked with their hidden shells; the daemon, open tasks and shared servers are not", () => {
  const p = (pid: number, group: number, command: string, task?: string, parent = 1) => ({ pid, parent, group, command, task });
  const procs = [
    p(100, 1, "bun cli.ts daemon"), p(2, 1, "node mcp.js", "T-closed"), p(3, 1, "caffeinate"), // the daemon's own group
    p(4, 4, "/bin/bash check.sh"), p(5, 4, "/h/.cargo/bin/cargo check", "T-closed"),
    p(6, 6, "bash"), p(7, 6, "cargo check", "T-open"),
    p(8, 8, "/opt/sdk/platform-tools/adb -L tcp:5037 fork-server server", "T-closed"),
    p(9, 9, "java -cp x org.gradle.launcher.daemon.bootstrap.GradleDaemon 8.9", "T-closed"),
    p(10, 10, "/sdk/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless -avd a", "T-closed"),
    p(11, 11, "vim"),
    p(12, 12, "/sdk/emulator/netsimd --host-dns", "T-closed"),
    p(13, 1, "claude -p", "T-closed", 100), p(14, 14, "cargo check", "T-closed", 13), // under the daemon
  ];
  const got = leftovers(procs, (id) => id === "T-closed", 100);
  expect(got.map((x) => x.pid)).toEqual([2, 4, 5]);
  expect(describeLeftovers(got)).toBe("T-closed: node, bash, cargo");
  expect(leftovers([p(100, 1, "bun daemon", "T-closed")], () => true, 100)).toEqual([]);
  // an agent started the daemon in a loop: the loop keeps it up
  expect(leftovers([p(90, 90, "zsh -c while :; do zeno start; done", "T-closed"), p(100, 1, "bun daemon", "T-closed", 90)], () => true, 100)).toEqual([]);
});

test("what other tasks share stays, with all that runs under it", () => {
  const p = (pid: number, command: string, parent = 1) => ({ pid, parent, group: pid, command, task: "T-closed" });
  const shared = [
    p(10, "tmux new-session -d -s a"), p(11, "-bash", 10), p(12, "/h/.cargo/bin/cargo test", 11), // perhaps another task's window
    p(20, "/usr/local/bin/sccache"), p(21, "ssh: /h/.ssh/cm-git@github.com:22 [mux]"), p(22, "tmux: server"),
    p(23, "/Applications/Docker.app/Contents/MacOS/Docker Desktop"), p(24, "gpg-agent --daemon"),
    p(25, "/Applications/Xcode.app/Contents/Developer/Applications/Simulator.app/Contents/MacOS/Simulator"),
    p(26, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome PATH=/Applications/Xcode.app/Contents/Developer/usr/bin"),
  ];
  expect(leftovers(shared, () => true, 100)).toEqual([]);
  // names that only look alike, and an app the task built
  const own = [p(30, "node tmux-tests.js"), p(31, "/w/target/debug/My.app/Contents/MacOS/My"), p(32, "ssh host sleep 999"), p(33, "bun screen.ts"),
    p(34, "/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild -scheme A"), p(35, "docker logs -f web"), p(36, "/usr/local/bin/sccache rustc --crate-name a HOME=/h")];
  expect(leftovers(own, () => true, 100).map((x) => x.pid)).toEqual([30, 31, 32, 33, 34, 35, 36]);
});

const gone = async (pid: number) => { for (let i = 0; i < 100 && alive(pid); i++) await Bun.sleep(50); return !alive(pid); };

// Real processes: the shell that started them is gone, as after an agent's run
test.skipIf(process.platform === "win32")("processes left by a closed task end, one that ignores SIGTERM on the next pass; an open task keeps its own", async () => {
  const dir = mkdtempSync(join(tmpdir(), "leftovers-"));
  const leave = async (id: string, name: string, script: string) => {
    const file = join(dir, name);
    // bun, not sleep: macOS shows the environment of programs that are not its own
    const p = Bun.spawn(["bash", "-c", `"$BUN" -e "$SCRIPT" >/dev/null 2>&1 &`], { detached: true,
      env: { ...process.env, ...taskMarkEnv(id), BUN: process.execPath,
        SCRIPT: `${script}; require("fs").writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => {}, 1000)` } });
    await p.exited;
    for (let i = 0; i < 200 && !(existsSync(file) && readFileSync(file, "utf8")); i++) await Bun.sleep(50);
    return Number(readFileSync(file, "utf8"));
  };
  const closed = await leave("T-test-closed", "a", "0"), stubborn = await leave("T-test-closed", "b", "process.on('SIGTERM', () => {})");
  const open = await leave("T-test-open", "c", "0");
  // only this test's tasks: it may itself run inside a task of the real Zeno
  const isClosed = (id: string) => id === "T-test-closed";
  const pass = (graceMs: number) => reapLeftovers(isClosed, { graceMs, everyMs: 0 });
  try {
    expect(await pass(60_000)).toEqual([]); // the grace period
    expect(alive(closed)).toBe(true);
    expect((await pass(0)).map((p) => p.pid).sort()).toEqual([closed, stubborn].sort());
    expect(await gone(closed)).toBe(true);
    expect(alive(stubborn)).toBe(true);
    expect(await pass(0)).toEqual([]); // already reported
    expect(await gone(stubborn)).toBe(true);
    expect(alive(open)).toBe(true);
  } finally {
    for (const pid of [closed, stubborn, open]) try { process.kill(pid, "SIGKILL"); } catch {}
  }
}, 30_000);
