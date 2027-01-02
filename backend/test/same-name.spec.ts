// The team knows a machine by its name alone, and two computers of one name are ordinary: Windows and the WSL in it, servers made
// from one image. The second gets a name of its own; a computer that joins again keeps the one it had.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Cfg, hostCaps, type HostBeat, lanAddress, nameInTeam, P } from "../src/core";
import { machineId } from "../src/machine";

const W = mkdtempSync(join(tmpdir(), "zeno-same-name-")), SRC = resolve(import.meta.dir, "..");
afterAll(() => rmSync(W, { recursive: true, force: true }));
/** Runs on one of two computers of the same name; both sync with one real Worker file store (HUB_SYNC_FAKE). */
let hub = "hub.sqlite";
const envOf = (computer: string) => {
  const home = join(W, computer), { HUB_SYNC: _, NODE_ENV: __, HUB_HOST: ___, ...env } = process.env;
  mkdirSync(home, { recursive: true });
  return { ...env, HOME: home, ZENO_HOME: join(home, ".zeno"), HUB_DATA: join(home, ".zeno/data"), HUB_SYNC_FAKE: join(W, hub), ZENO_MACHINE_ID: computer };
};
function on(computer: string, ...cmd: string[]) {
  const r = Bun.spawnSync([process.execPath, ...cmd], { cwd: SRC, stdin: "ignore", env: envOf(computer) });
  const out = (r.stdout.toString() + r.stderr.toString()).trim();
  if (r.exitCode) throw new Error(out);
  return out;
}
const beat = `const core = await import("./src/core"), fs = await import("node:fs"); fs.mkdirSync(core.P("journal"), { recursive: true });
  const cfg = core.loadConfig(), host = core.hostName(cfg); await core.pull({ force: true }); core.heartbeat(cfg, 1); await core.commitPush("beat", { force: true });`;
const join_ = (computer: string) => on(computer, "./src/cli.ts", "init", "https://zeno.example", "--token", "t");
/** The same with somebody at the terminal, who answers so. */
const joinAt = (computer: string, answer: string, args: object = { worker: "https://zeno.example", token: "t" }) => on(computer, "-e", `Object.defineProperty(process.stdin, "isTTY", { value: true });
  globalThis.prompt = (q) => { console.log(q); return ${JSON.stringify(answer)}; };
  await (await import("./src/setup")).init(${JSON.stringify(args)});`);
/** Its name, whether it is the primary and whether it sees the team's work; it reports in, as its daemon does. */
const role = (computer: string) => JSON.parse(on(computer, "-e", `${beat} console.log(JSON.stringify({ host, primary: core.isPrimary(cfg, host), work: fs.existsSync(core.P("tasks/active/T-0001.md")) }));`).split("\n").at(-1)!);

test("a second computer with the primary's name gets its own, and neither loses its name by joining again", () => {
  // the primary, at work on a task
  const name = on("windows", "-e", `const { machineName } = await import("./src/machine"), { P, writeDoc } = await import("./src/core"), { mkdirSync, writeFileSync } = await import("node:fs");
    for (const d of ["fleet/hosts", "tasks/active", "tasks/inbox"]) mkdirSync(P(d), { recursive: true });
    writeFileSync(P("config.toml"), '[fleet]\\nprimary = "' + machineName() + '"\\n');
    writeDoc(P("tasks/active/T-0001.md"), { id: "T-0001", title: "work", agent: "lead", claimed_by: machineName(), started: new Date(Date.now() - 1_800_000).toISOString() }, "work");
    ${beat} console.log(host);`).split("\n").at(-1)!;
  expect(role("windows")).toEqual({ host: name, primary: true, work: true });

  const second = { host: `${name}-2`, primary: false, work: true };
  const said = join_("wsl");
  expect(said).toContain(`another computer named ${name}, so this one is now called ${name}-2`);
  expect(said).toContain(`joined https://zeno.example as ${name}-2`);
  expect(role("wsl")).toEqual(second);
  // what each tick does: the primary's running task is not taken for one of its own that died
  expect(on("wsl", "-e", `const { reapStale } = await import("./src/cli"), core = await import("./src/core"), { existsSync } = await import("node:fs");
    const cfg = core.loadConfig(); reapStale(cfg, core.hostName(cfg)); console.log(existsSync(core.P("tasks/inbox/T-0001.md")));`).split("\n").at(-1)).toBe("false");

  // again over what is there, after the data folder was deleted, and after all of Zeno was
  for (const gone of [undefined, ".zeno/data", ".zeno"]) for (const [computer, was] of [["wsl", second], ["windows", { host: name, primary: true, work: true }]] as const) {
    if (gone) rmSync(join(W, computer, gone), { recursive: true, force: true });
    if (gone || computer === "wsl") join_(computer); // (over what is there the primary goes on as one: no join)
    expect(role(computer)).toEqual(was);
  }
}, 60_000);

test("a computer that replaces the primary can take its name, and is told what to do when nobody can be asked", async () => {
  hub = "replaced.sqlite";
  const name = on("old", "-e", `const { machineName } = await import("./src/machine"), { P, writeDoc } = await import("./src/core"), { readFileSync, writeFileSync } = await import("node:fs");
    writeDoc(P("tasks/active/T-0001.md"), { id: "T-0001", title: "work", agent: "lead" }, "work");
    writeFileSync(P("config.toml"), '[fleet]\\nprimary = "' + machineName() + '"\\n');
    ${beat} const f = P("fleet/hosts", host + ".json"), day = new Date(Date.now() - 86_400_000).toISOString();
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), seen: day, lan: "10.9.9.9" })); await core.commitPush("a day ago", { force: true }); console.log(host);`).split("\n").at(-1)!;
  // started by a program that keeps the input open and never types: no question, or it would wait for ever
  const p = Bun.spawn([process.execPath, "./src/cli.ts", "init", "https://zeno.example", "--token", "t"], { cwd: SRC, env: envOf("new"), stdin: "pipe", stdout: "pipe", timeout: 20_000 });
  const unasked = await new Response(p.stdout).text();
  expect(unasked).toContain(`so this one is now called ${name}-2`);
  expect(unasked).toContain(`no primary runs until you set name = "${name}" under [host]`);
  expect(role("new")).toEqual({ host: `${name}-2`, primary: false, work: true });
  const asked = joinAt("newer", "y");
  expect(asked).toContain("Does this computer replace it?");
  expect(asked).toContain(`joined https://zeno.example as ${name}`);
  expect(role("newer")).toEqual({ host: name, primary: true, work: true });
  // at work again: whoever is asked is told so, and each that joins sees the one before, whose service never ran
  for (const n of [3, 4]) { const said = joinAt(`more${n}`, ""); expect(said).toContain("still looks online. Does this computer replace it?"); expect(said).toContain(`now called ${name}-${n}`); }
  // all of Zeno was copied to a new computer, and the one it came from was switched off only minutes ago
  for (const moved of ["moved", "moved too"]) cpSync(join(W, "newer", ".zeno"), join(W, moved, ".zeno"), { recursive: true });
  const hint = on("moved", "./src/cli.ts", "init");
  expect(hint).toContain(`now called ${name}-5`);
  expect(hint).toContain(`that one is the primary and still looks online. If this computer replaces it, stop Zeno there, then set name = "${name}" under [host]`);
  expect(joinAt("moved too", "y", {})).toContain(`joined https://zeno.example as ${name};`);
  expect(role("moved too")).toEqual({ host: name, primary: true, work: true });
}, 60_000);

test("a computer whose first join was cut off, or which was a second primary until now, gets its own name by joining again", () => {
  hub = "double.sqlite";
  const name = on("first", "-e", `const { machineName } = await import("./src/machine"), { P, writeDoc } = await import("./src/core"), { writeFileSync } = await import("node:fs");
    writeDoc(P("tasks/active/T-0001.md"), { id: "T-0001", title: "work", agent: "lead" }, "work");
    writeFileSync(P("config.toml"), '[fleet]\\nprimary = "' + machineName() + '"\\n'); writeFileSync(P("config.local.toml"), "[host]\\n");
    ${beat} console.log(host);`).split("\n").at(-1)!;
  // the data had come when it was cut off
  const arrived = `const s = await import("./src/sync"), { pull } = await import("./src/core"); s.writeHubToml({ cloud: { url: "https://zeno.example" }, server: { token: "t" } }); await pull();`;
  on("cut", "-e", arrived);
  expect(join_("cut")).toContain(`now called ${name}-2`);
  expect(role("cut")).toEqual({ host: `${name}-2`, primary: false, work: true });
  // joined under the same name before this was looked at
  on("double", "-e", `${arrived} const { P } = await import("./src/core"); (await import("node:fs")).writeFileSync(P("config.local.toml"), "[host]\\n");`);
  expect(role("double")).toEqual({ host: name, primary: true, work: true });
  role("first"); // the other one reports in
  expect(on("double", "./src/cli.ts", "init")).toContain(`now called ${name}-3`);
  expect(role("double")).toEqual({ host: `${name}-3`, primary: false, work: true });
  // the primary itself goes on as one, also when all of Zeno was moved to another computer
  role("first");
  expect(on("first", "./src/cli.ts", "init")).not.toContain("now called");
  expect(role("first")).toEqual({ host: name, primary: true, work: true });
}, 60_000);

const cfg = { fleet: { primary: "box" } } as Cfg, caps = [hostCaps(cfg).find((c) => c.startsWith("os:"))!], other = ["os:other"];
/** The names in use: what the machine called `box` last reported, and when (minutes ago). */
const team = (minutes: number, o: Partial<HostBeat>, name = "box") => {
  mkdirSync(P("fleet", "hosts"), { recursive: true });
  writeFileSync(P("fleet", "hosts", `${name}.json`), JSON.stringify({ host: name, caps, busy: 0, version: "1", seen: new Date(Date.now() - minutes * 60_000).toISOString(), ...o }));
};
beforeEach(() => rmSync(P("fleet", "hosts"), { recursive: true, force: true }));
const here = () => lanAddress() ?? "none";

test("a name is taken when another computer has it, at work or asleep", () => {
  expect(nameInTeam("box", {})).toBe("box");
  expect(nameInTeam("box", cfg)).toBe("box-2"); // the primary's, which has not reported yet
  for (const minutes of [1, 9999]) { team(minutes, { machine: "another", lan: "10.9.9.9" }); expect(nameInTeam("box", cfg)).toBe("box-2"); }
  team(9999, { machine: "another", lan: "10.9.9.9" });
  expect(nameInTeam("box", cfg, true)).toBe("box"); // silent, and its data is here: all of Zeno was moved to this computer
  team(1, { machine: "a third" }, "box-2");
  expect(nameInTeam("box", cfg)).toBe("box-3");
  if (!machineId()) return;
  team(1, { machine: machineId(), lan: lanAddress() }, "box-2"); // ours from before
  expect(nameInTeam("box", cfg)).toBe("box-2");
  team(1, { machine: machineId(), lan: "10.9.9.9" }, "box-2"); // at work elsewhere: both were made from one disk image
  expect(nameInTeam("box", cfg)).toBe("box-3");
});

test("where the other one runs a version that does not say which computer it is, its system, address and last sign of life tell", () => {
  team(1, { lan: "10.9.9.9" }); // at work, elsewhere
  expect(nameInTeam("box", cfg)).toBe("box-2");
  expect(nameInTeam("box", cfg, true)).toBe("box"); // this computer was in the team already
  team(9999, { lan: "10.9.9.9" }); // gone: this may well be it, installed again
  expect(nameInTeam("box", cfg)).toBe("box");
  for (const minutes of [1, 9999]) { team(minutes, { caps: other, lan: here() }); expect(nameInTeam("box", cfg)).toBe("box-2"); }
  if (!lanAddress()) return;
  team(1, { lan: here() });
  expect(nameInTeam("box", cfg)).toBe("box");
  // its system was installed again and has a new id: same address, and the old one is silent
  team(9999, { machine: "before", lan: here() });
  expect(nameInTeam("box", cfg)).toBe("box");
  team(1, { machine: "before", lan: here() });
  expect(nameInTeam("box", cfg)).toBe("box-2");
});
