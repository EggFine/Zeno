// `zeno start` / `zeno stop` without a real service manager: what they wait for, and when they may say it worked.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropOldRequest, type ServiceState, stopWinDaemons, takeStop, whenUp, winDaemons, type WinProcess } from "../src/setup";

let dir = "", flag = "", said: string[] = [];
let log: ReturnType<typeof spyOn>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "zeno-service-"));
  flag = join(dir, "restart-requested");
  said = [];
  log = spyOn(console, "log").mockImplementation((...a: unknown[]) => { said.push(a.join(" ")); });
});
afterEach(() => { log.mockRestore(); rmSync(dir, { recursive: true, force: true }); });

const CLI = "C:\\Users\\张 三\\.zeno\\app\\backend\\src\\cli.ts", LOG = "C:\\Users\\张 三\\.zeno\\data\\logs\\daemon.log";
const proc = (ProcessId: number, ParentProcessId: number, Name: string, CommandLine: string | null): WinProcess => ({ ProcessId, ParentProcessId, Name, CommandLine });

test("Windows: the service's daemon is found by its command line, whether or not its conhost.exe is still there", () => {
  // as Windows lists it: conhost.exe passes the task's command on with the quotes moved
  const shell = `cmd.exe /d /c "C:\\bun\\bun.exe C:\\Users\\张" "三\\.zeno\\app\\backend\\src\\cli.ts start --foreground >> C:\\Users\\张" "三\\.zeno\\data\\logs\\daemon.log 2>&1"`;
  const daemon = [proc(20, 10, "cmd.exe", shell), proc(30, 20, "bun.exe", "C:\\bun\\bun.exe  cli.ts start --foreground ")];
  expect(winDaemons(daemon, CLI, LOG)).toEqual([{ shell: 20, pid: 30 }]);
  // as the task writes it, in another case; the daemon itself is not up yet
  expect(winDaemons([proc(20, 10, "CMD.EXE", `cmd.exe /d /c ""C:\\bun\\bun.exe" "${CLI.toUpperCase()}" start --foreground >> "D:\\other.log" 2>&1"`)], CLI, LOG)).toEqual([{ shell: 20, pid: undefined }]);
  // a checkout elsewhere asks about the same data
  expect(winDaemons(daemon, "D:\\src\\zeno\\backend\\src\\cli.ts", LOG)).toEqual([{ shell: 20, pid: 30 }]);
});

test("Windows: a daemon run by hand, another install's and other programs are left alone", () => {
  expect(winDaemons([
    proc(1, 9, "bun.exe", `"C:\\bun\\bun.exe" "${CLI}" start --foreground`),
    proc(2, 9, "cmd.exe", `cmd.exe /d /c ""C:\\bun\\bun.exe" "D:\\b\\cli.ts" start --foreground >> "D:\\b\\daemon.log" 2>&1"`),
    proc(3, 9, "cmd.exe", `cmd.exe /c type "${LOG}"`),
    proc(4, 9, "powershell.exe", `powershell "${CLI}" start --foreground >> "${LOG}" 2>&1`),
    proc(5, 9, "cmd.exe", null),
  ], CLI, LOG)).toEqual([]);
});

test("a request to stop is taken once; a restart is not a stop", () => {
  expect(takeStop(flag)).toBe(false);
  writeFileSync(flag, "2027-01-01T00:00:00.000Z force");
  expect([takeStop(flag), existsSync(flag)]).toEqual([false, true]);
  writeFileSync(flag, "2027-01-01T00:00:00.000Z force stop");
  expect([takeStop(flag), existsSync(flag), takeStop(flag)]).toEqual([true, false, false]);
});

test("a request left from before the daemon started does not end it; a newer one stays", () => {
  const started = Date.parse("2027-01-01T12:00:00.000Z");
  for (const [text, stays] of [["2027-01-01T11:59:59.000Z force stop", false], ["2027-01-01T11:00:00.000Z", false], ["", false], ["2027-01-01T12:00:01.000Z force stop", true]] as const) {
    writeFileSync(flag, text);
    dropOldRequest(flag, started);
    expect([text, existsSync(flag)]).toEqual([text, stays]);
  }
  rmSync(flag, { force: true });
  dropOldRequest(flag, started); // nothing there
});

/** Daemons as `zeno stop` sees them. Time passes with each look at a process, so no test depends on a clock. */
function fleet(...list: { shell: number; hears?: boolean; busy?: number; unkillable?: boolean }[]) {
  const up = new Map(list.map((d) => [d.shell, { ...d, draining: false, left: d.busy ?? 0 }]));
  const killed: number[] = [], asked: string[] = [];
  return {
    up, killed, asked, flag, step: 1,
    find: async () => [...up.keys()].map((shell) => ({ shell, pid: shell + 1 })),
    kill: (shell: number) => { killed.push(shell); if (!up.get(shell)?.unkillable) up.delete(shell); },
    alive: (pid: number) => {
      const d = up.get(pid) ?? up.get(pid - 1);
      if (!d) return false;
      if (d.draining && d.left-- <= 0) { up.delete(d.shell); return false; }
      if (d.hears !== false && existsSync(flag)) { asked.push(readFileSync(flag, "utf8")); d.draining ||= takeStop(flag); }
      return true;
    },
  };
}

test("Windows stop: says stopped only after the daemon finished its tasks and is gone", async () => {
  const f = fleet({ shell: 20, busy: 30 });
  expect(await stopWinDaemons(f)).toBe(true);
  expect([f.up.size, f.killed, existsSync(flag)]).toEqual([0, [], false]);
  expect(f.asked[0]).toMatch(/^\d{4}-\d\d-\d\dT\S+Z force stop$/); // "force": a daemon from before this change restarts on it, and its task is off
  expect(said).toEqual(["stopping zeno: running tasks finish first, this can take a while…", "✓ zeno stopped. Start it again with: zeno start"]);
});

test("Windows stop: no daemon is fine, and takes a leftover request away", async () => {
  writeFileSync(flag, "2027-01-01T00:00:00.000Z force");
  expect(await stopWinDaemons(fleet())).toBe(true);
  expect([said, existsSync(flag)]).toEqual([["✓ zeno is not running"], false]);
});

test("Windows stop: a hung daemon is ended, and its unread request does not wait for the next one", async () => {
  const f = fleet({ shell: 20, hears: false });
  expect(await stopWinDaemons({ ...f, answerMs: 5 })).toBe(true);
  expect([f.killed, existsSync(flag)]).toEqual([[20], false]);
  expect(said).toContain("zeno does not answer: ending it now");
});

test("Windows stop: a daemon that heard gets the long wait, not the short one", async () => {
  const slow = fleet({ shell: 20, busy: 40 });
  expect(await stopWinDaemons({ ...slow, answerMs: 5 })).toBe(true);
  expect(slow.killed).toEqual([]);
  const endless = fleet({ shell: 20, busy: Infinity });
  expect(await stopWinDaemons({ ...endless, answerMs: 5, drainMs: 20 })).toBe(true);
  expect(endless.killed).toEqual([20]);
});

test("Windows stop: two daemons, one left behind by an older version, are both stopped", async () => {
  const f = fleet({ shell: 20, busy: 3 }, { shell: 40, busy: 3 });
  expect(await stopWinDaemons(f)).toBe(true);
  expect([f.up.size, f.killed]).toEqual([0, []]);
});

test("Windows stop: never claims success for a process that is still there or cannot be looked up", async () => {
  expect(await stopWinDaemons({ ...fleet({ shell: 20, hears: false, unkillable: true }), answerMs: 5 })).toBe(false);
  expect(said.at(-1)).toBe("✗ could not stop zeno: it is still running (pid 21)");
  said = [];
  expect(await stopWinDaemons({ ...fleet(), find: async () => undefined })).toBe(false);
  expect(said.join("\n")).not.toContain("✓");
});

test("start waits for a service that comes up a moment later, and gives up on one that does not", async () => {
  const state = (running: boolean): ServiceState => ({ manager: "launchd", installed: true, running, pid: running ? 7 : undefined });
  let looks = 0;
  expect(await whenUp(async () => state(++looks >= 4), 60_000, 1)).toEqual(state(true));
  expect(looks).toBe(4);
  expect(await whenUp(async () => state(false), 20, 1)).toEqual(state(false));
});
