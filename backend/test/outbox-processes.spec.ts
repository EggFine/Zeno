// What a computer that is not the primary says, and what a `zeno` command says on any: kept on disk while the hub is away, and sent
// by one process at a time (backend/src/outbox.ts sharedOutbox, cloud.ts).
import { expect, onTestFinished, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startOutbox } from "../src/cloud";
import { HOME_DIR } from "../src/core";
import { notify } from "../src/notify";
import { type Answer, KEEP, OUTBOX_DIR, sharedOutbox } from "../src/outbox";
import { type Event, setMirror } from "../src/server";

const until = async (ok: () => boolean) => { for (const end = Date.now() + 30_000; !ok(); await Bun.sleep(20)) if (Date.now() > end) throw new Error("timed out"); };
const quiet = () => { const log = spyOn(console, "error").mockImplementation(() => {}); onTestFinished(() => log.mockRestore()); };

/** The owner's hub, as the computers reach it. It knows a message by its id, as the Worker does. */
function hub() {
  const got: Event[] = [], files: string[] = [], state = { up: true, slow: 0, asked: 0 };
  const server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(req) {
      const path = new URL(req.url).pathname;
      state.asked++;
      if (!state.up) return new Response("", { status: 503 });
      if (state.slow) await Bun.sleep(state.slow);
      if (path === "/api/media") { files.push(((await req.formData()).get("file") as File).name); return Response.json({ url: `/media/up-${files.length}` }); }
      if (path !== "/api/events") return Response.json({});
      const e = await req.json() as Event;
      if (got.some((x) => x.id === e.id)) return Response.json({ duplicate: true });
      got.push(e);
      return Response.json(e);
    },
  });
  onTestFinished(() => void server.stop(true));
  return { got, files, state, url: `http://127.0.0.1:${server.port}`, texts: () => got.map((e) => e.text) };
}

/** A computer with its own folder; `zeno` runs a command there. */
function computer(url: string, name: string, primary = "studio") {
  const home = mkdtempSync(join(tmpdir(), "zeno-computer-")), data = join(home, "data");
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(data, "journal"), { recursive: true });
  writeFileSync(join(home, "zeno.toml"), `[cloud]\nurl = "${url}"\n[server]\ntoken = "t"\n`);
  writeFileSync(join(data, "config.toml"), `[fleet]\nprimary = "${primary}"\n`);
  writeFileSync(join(data, "config.local.toml"), `[host]\nname = "${name}"\n`);
  return { home, async zeno(...args: string[]) {
    const p = Bun.spawn([process.execPath, join(import.meta.dir, "../src/cli.ts"), ...args], { stdout: "ignore", stderr: "ignore", env: { ...process.env, ZENO_HOME: home, HUB_DATA: data, HUB_SYNC: "local", HUB_NO_MEDIC: "1", ZENO_AGENT: "", HUB_HOST: "" } });
    return p.exited;
  } };
}

for (const primary of ["studio", "laptop"]) test(`a command's message waits on disk while the hub is away, and goes up before the next one (${primary === "laptop" ? "on the primary" : "on another computer"})`, async () => {
  const h = hub(), c = computer(h.url, "laptop", primary);
  h.state.up = false;
  expect([await c.zeno("notify", "one"), await c.zeno("notify", "two")]).toEqual([0, 0]);
  expect(h.got).toEqual([]);
  h.state.up = true;
  await c.zeno("notify", "three");
  expect(h.texts()).toEqual(["one", "two", "three"]);
  expect(new Set(h.got.map((e) => e.from))).toEqual(new Set(["hub@laptop"]));
  expect([existsSync(join(c.home, "cloud-outbox.json")), readdirSync(join(c.home, "outbox"))]).toEqual([false, []]);
  // 1.0.1 reads every name in the feed's folder as a day; one it cannot read, and its daemon answers nothing the owner writes
  expect(readdirSync(join(c.home, "feed")).filter((f) => !/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))).toEqual([]);
  h.state.asked = 0;
  await c.zeno("help");
  expect(h.state.asked).toBe(0); // nothing waits, nothing is asked
});

test("commands that end at the same time send every message once", async () => {
  const h = hub(), c = computer(h.url, "laptop");
  h.state.up = false;
  await c.zeno("notify", "left over");
  h.state.up = true; h.state.slow = 30;
  await Promise.all(["a", "b", "c", "d", "e"].map((t) => c.zeno("notify", t)));
  await c.zeno("notify", "last"); // whatever one of them had to leave
  expect(h.texts()[0]).toBe("left over");
  expect(h.texts().at(-1)).toBe("last");
  expect([...h.texts()].sort()).toEqual(["a", "b", "c", "d", "e", "last", "left over"]);
});

const DAEMON = "the daemon of another computer keeps its messages with their pictures, and sends what a command left";
test(DAEMON, async () => {
  // In a process of its own: it is about this home's lock, which the bridge of an earlier file may still have open. Windows does
  // not remove such a file, so the preload's empty home had it still (2027-01-02, every run there).
  if (!process.env.ZENO_TEST_ALONE) {
    const p = Bun.spawn([process.execPath, "test", "./backend/test/outbox-processes.spec.ts", "-t", DAEMON], { cwd: join(import.meta.dir, "../.."), env: { ...process.env, ZENO_TEST_ALONE: "1" }, stdout: "ignore", stderr: "pipe" });
    const [said, code] = await Promise.all([new Response(p.stderr).text(), p.exited]);
    return expect(code, said).toBe(0);
  }
  quiet();
  const h = hub(), shot = join(mkdtempSync(join(tmpdir(), "zeno-shot-")), "before.png");
  const cfg = { fleet: { primary: "studio" }, host: { name: "laptop" }, server: { url: h.url, token: "t" } } as any;
  const timer = spyOn(globalThis, "setInterval").mockImplementation(((f: () => void) => { look = f; return 0; }) as any);
  let look = () => {};
  onTestFinished(() => { timer.mockRestore(); setMirror(() => {}); });
  writeFileSync(shot, "12345");
  h.state.up = false;
  startOutbox(cfg);
  expect(await notify("which one?", cfg, { kind: "decision", ref: "D-0001", options: ["A: left", "B: right"], attachments: [shot] })).toContain("hub");
  rmSync(shot); // a run's folder goes with the run
  await until(() => h.state.asked > 0);
  mkdirSync(OUTBOX_DIR, { recursive: true });
  writeFileSync(join(OUTBOX_DIR, `${Date.now() + 1}-000000-1.json`), JSON.stringify({ hub: [h.url], event: { id: "left", ts: new Date().toISOString(), from: "hub@laptop", kind: "notice", text: "from a command" } }));
  h.state.up = true;
  const wait = spyOn(performance, "now").mockImplementation(() => 1e12); // the pause after the failure is over
  onTestFinished(() => wait.mockRestore());
  look();
  await until(() => h.got.length === 2);
  expect(h.got).toMatchObject([{ kind: "decision", ref: "D-0001", options: ["A: left", "B: right"], attachments: ["/media/up-1"] }, { id: "left", text: "from a command" }]);
  expect(h.files).toHaveLength(1);
  expect(existsSync(join(HOME_DIR, "cloud-outbox.json"))).toBe(false);
  const moved = hub(); // the hub has a new address: what is said from now on goes there
  startOutbox({ ...cfg, server: { ...cfg.server, url: moved.url } });
  await notify("after the move", cfg);
  await until(() => moved.got.length === 1);
  expect([moved.texts(), h.got.length]).toEqual([["after the move"], 2]);
});

/** Two processes of one computer, without the processes. */
function pair(post: (e: Event) => Answer | Promise<Answer>) {
  const home = mkdtempSync(join(tmpdir(), "zeno-pair-")), made: ReturnType<typeof sharedOutbox>[] = [];
  onTestFinished(() => { for (const b of made) b.close(); rmSync(home, { recursive: true, force: true }); });
  let n = 0;
  return {
    home, left: () => { try { return readdirSync(join(home, "drop")).length; } catch { return 0; } },
    open: (stays: boolean, hub = ["https://zeno.example"]) => { const b = sharedOutbox({ file: join(home, "box.json"), lock: join(home, "box.lock"), drop: join(home, "drop"), stays, hub, host: "laptop", media: home, feed: home, now: () => 0, post: async (e) => post(e), upload: async () => ({ ok: false, status: 0 }) }); made.push(b); return b; },
    event: (text: string): Event => ({ id: `e${++n}`, ts: new Date().toISOString(), from: "hub", kind: "notice", text }),
  };
}

test("while the daemon sends, a command only leaves its message; the daemon takes it, in order", async () => {
  const got: string[] = [];
  const p = pair((e) => { got.push(e.text); return { ok: true, status: 200, data: {} }; });
  const daemon = p.open(true), command = p.open(false);
  daemon.push(p.event("one")); await daemon.flush();
  command.push(p.event("two"));
  expect(await command.finish()).toBe(true);
  expect([got, p.left()]).toEqual([["one"], 1]);
  daemon.push(p.event("three")); await daemon.flush();
  expect([got, p.left()]).toEqual([["one", "two", "three"], 0]);
  daemon.close(); // stopped: now the command does it itself
  command.push(p.event("four"));
  await command.finish();
  expect(got).toEqual(["one", "two", "three", "four"]);
});

test("one that was replaced does not take the sending back when its loop goes on", async () => {
  const got: string[] = [];
  const p = pair((e) => { got.push(e.text); return { ok: true, status: 200, data: {} }; });
  const old = p.open(true); await old.flush();
  old.close();
  await old.flush();
  const now = p.open(true); now.push(p.event("one")); await now.flush();
  expect([got, p.left()]).toEqual([["one"], 0]);
  old.push(p.event("two")); // said to the old one all the same: it waits for the new one
  expect([got, p.left()]).toEqual([["one"], 1]);
  await now.flush();
  expect([got, p.left()]).toEqual([["one", "two"], 0]);
});

test("a command that may not write where messages wait, as in a sandbox set up by 1.0.1, sends its own at once", async () => {
  quiet();
  const got: string[] = [];
  const p = pair((e) => { got.push(e.text); return { ok: true, status: 200, data: {} }; });
  const daemon = p.open(true); daemon.push(p.event("one")); await daemon.flush(); // it is the one that sends
  rmSync(join(p.home, "drop"), { recursive: true, force: true }); writeFileSync(join(p.home, "drop"), ""); // no folder can be made there
  const command = p.open(false);
  command.push(p.event("two"));
  expect([await command.finish(), got]).toEqual([true, ["one", "two"]]);
});

test("a command that can write nothing down but is the one that sends ends after its message, not before", async () => {
  quiet();
  const got: string[] = [];
  const p = pair(async (e) => { await Bun.sleep(30); got.push(e.text); return { ok: true, status: 200, data: {} }; });
  writeFileSync(join(p.home, "drop"), ""); mkdirSync(join(p.home, "box.json.tmp"));
  const command = p.open(false);
  command.push(p.event("one"));
  expect([await command.finish(), got]).toEqual([true, ["one"]]);
});

test("a message goes up when the feed cannot be written, as in a sandbox from before its folder was", async () => {
  const h = hub(), c = computer(h.url, "laptop");
  writeFileSync(join(c.home, "feed"), ""); // no folder can be made there
  expect([await c.zeno("notify", "one"), h.texts()]).toEqual([0, ["one"]]);
});

test("a command does not wait for ever, and what it could not send is there for the next one", async () => {
  quiet();
  let answer!: (a: Answer) => void, got: string[] = [], hangs = true;
  const p = pair((e) => hangs ? new Promise<Answer>((r) => { answer = r; }) : (got.push(e.text), { ok: true, status: 200, data: {} }));
  const first = p.open(false);
  first.push(p.event("one")); first.push(p.event("two"));
  expect(await first.finish(50)).toBe(false);
  hangs = false; answer({ ok: false, status: 0 });
  await Bun.sleep(5);
  await p.open(false).finish();
  expect([got, p.left(), existsSync(join(p.home, "box.json"))]).toEqual([["one", "two"], 0, false]);
});

test("a message that the one that sends cannot write down stays where it is until it can", async () => {
  quiet();
  let up = false; const got: string[] = [];
  const p = pair((e) => { if (up) got.push(e.text); return { ok: up, status: up ? 200 : 0, data: {} }; });
  mkdirSync(join(p.home, "drop")); mkdirSync(join(p.home, "box.json.tmp")); // as on a full disk
  writeFileSync(join(p.home, "drop", `${Date.now()}-000000-1.json`), JSON.stringify({ hub: ["https://zeno.example"], event: p.event("one") }));
  const first = p.open(true); void first.flush(); await Bun.sleep(5); first.close(); // it ends before the hub is back
  expect([got, p.left()]).toEqual([[], 1]);
  rmSync(join(p.home, "box.json.tmp"), { recursive: true }); up = true;
  await p.open(true).flush();
  expect([got, p.left()]).toEqual([["one"], 0]);
});

test("a command that said nothing does not wait for what others left", async () => {
  let asked = 0;
  const p = pair(() => { asked++; return new Promise(() => {}); });
  mkdirSync(join(p.home, "drop"), { recursive: true });
  writeFileSync(join(p.home, "drop", `${Date.now()}-000000-1.json`), JSON.stringify({ hub: ["https://zeno.example"], event: p.event("left") }));
  const command = p.open(false), at = performance.now();
  expect(await command.finish()).toBe(true);
  expect([performance.now() - at < 1_000, asked, p.left()]).toEqual([true, 0, 1]);
});

test("what waits is bounded, stays with its hub, and a file nobody can read is put aside", async () => {
  quiet();
  const got: string[] = [];
  let up = false;
  const p = pair((e) => up ? (got.push(e.text), { ok: true, status: 200, data: {} }) : { ok: false, status: 0 });
  writeFileSync(join(p.home, "box.json"), JSON.stringify({ hub: ["https://zeno.example"], items: Array.from({ length: KEEP + 2 }, (_, i) => ({ event: p.event(`m${i}`) })) }));
  mkdirSync(join(p.home, "drop"));
  writeFileSync(join(p.home, "drop", "1700000000000-000000-1.json"), "\0\0\0");
  writeFileSync(join(p.home, "drop", "1700000000000-000001-1.json"), JSON.stringify({ hub: ["https://other.example"], event: p.event("for another hub") }));
  up = true;
  await p.open(false).flush();
  expect([got.length, got[0], got.at(-1)]).toEqual([KEEP, "m2", `m${KEEP + 1}`]);
  expect(readdirSync(join(p.home, "drop"))).toEqual(["1700000000000-000000-1.json.bad"]);
});
