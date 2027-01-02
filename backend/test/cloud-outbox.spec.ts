// The team's messages on their way to the owner's app: one event at a time, its files first.
import { expect, onTestFinished, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCloudBridge } from "../src/cloud";
import { MEDIA, appendEvent } from "../src/server";

const until = async (ok: () => boolean, ms = 40_000) => { for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await Bun.sleep(20); };

/** The Worker as the bridge sees it. `media` answers an upload, by file name. */
function hub(media: (name: string) => Response | void = () => {}) {
  const events: any[] = [], uploads: string[] = [], asked: string[] = [];
  const server = Bun.serve({
    port: 0, maxRequestBodySize: 100_000_000,
    async fetch(req) {
      const p = new URL(req.url).pathname;
      asked.push(p);
      if (p === "/api/media") {
        const name = ((await req.formData()).get("file") as File).name;
        uploads.push(name);
        return media(name) ?? Response.json({ url: `/media/up-${name}` });
      }
      if (p === "/api/events" && req.method === "POST") { events.push(await req.json()); return Response.json({ ok: true }); }
      if (p === "/api/host/inbox") return Response.json({ items: [] });
      return Response.json({ ok: true, watchers: 0 });
    },
  });
  onTestFinished(() => void server.stop(true));
  // a bridge runs until its process ends: in this one it polls no more than once, and a new event makes it try again
  const cfg = { cloud: { url: `http://127.0.0.1:${server.port}`, poll_seconds: 600 }, server: { token: "t" }, host: { name: "studio" } } as any;
  return { events, uploads, asked, cfg };
}
const file = (name: string, size = 10) => { mkdirSync(MEDIA, { recursive: true }); writeFileSync(join(MEDIA, name), new Uint8Array(size)); return `/media/${name}`; };

test("a file over the app's limit stays here, the message says so, and the next ones follow", async () => {
  const h = hub((name) => (name.startsWith("refused") ? Response.json({ error: "file too large" }, { status: 413 }) : undefined));
  startCloudBridge(h.cfg);
  appendEvent({ from: "dev@mac", kind: "notice", text: "T-0001 is done", ref: "T-0001", attachments: [file("1767300000000-recording.mp4", 30_000_001), file("before.png"), file("refused.zip")] });
  appendEvent({ from: "hub", kind: "decision", text: "D-0001 merge it?", ref: "D-0001", options: ["A: yes", "B: no"] });
  await until(() => h.events.length > 1);
  expect(h.events.map((e) => e.ref)).toEqual(["T-0001", "D-0001"]);
  expect(h.events[0].attachments).toEqual(["/media/up-before.png"]);
  const [said, recording, zip] = h.events[0].text.split("\n\n");
  expect(said).toBe("T-0001 is done");
  expect(recording).toContain("recording.mp4");
  expect(recording).toContain("31 MB");
  expect(recording).toContain(join(MEDIA, "1767300000000-recording.mp4"));
  expect(zip).toContain("refused.zip");
  expect(h.uploads.sort()).toEqual(["before.png", "refused.zip"]); // the recording is not even sent
});

test("a file that fails for now is tried again, and the files beside it are not uploaded again", async () => {
  let failures = 2;
  const h = hub((name) => (name === "slow.png" && failures-- > 0 ? new Response("bad gateway", { status: 502 }) : undefined));
  startCloudBridge(h.cfg);
  appendEvent({ from: "dev@mac", kind: "notice", text: "two pictures", attachments: [file("slow.png"), file("ready.png")] });
  for (let tries = 1; tries <= 2; tries++) {
    await until(() => h.uploads.filter((n) => n === "slow.png").length === tries);
    await Bun.sleep(50);
    appendEvent({ from: "hub", kind: "notice", text: `after try ${tries}` });
  }
  await until(() => h.events.length > 2);
  expect(h.events).toMatchObject([{ text: "two pictures", attachments: ["/media/up-slow.png", "/media/up-ready.png"] }, { text: "after try 1" }, { text: "after try 2" }]);
  expect(h.uploads.sort()).toEqual(["ready.png", "slow.png", "slow.png", "slow.png"]);
});

/** One life of the bridge, in a process that is killed as soon as `over`. */
const life = async (cfg: any, home: string, over: () => boolean, say?: object) => {
  cfg = { ...cfg, cloud: { ...cfg.cloud, poll_seconds: 0.2 } };
  const src = join(import.meta.dir, "..", "src");
  const p = Bun.spawn([process.execPath, "-e", `
    const { startCloudBridge } = await import(${JSON.stringify(join(src, "cloud"))});
    const { appendEvent } = await import(${JSON.stringify(join(src, "server"))});
    startCloudBridge(${JSON.stringify(cfg)});
    const e = ${JSON.stringify(say ?? null)};
    if (e) appendEvent(e);
  `], { env: { ...process.env, ZENO_HOME: home, HUB_DATA: join(home, "data") }, stdout: "ignore", stderr: "ignore" });
  await until(over);
  p.kill("SIGKILL");
  await p.exited;
};

test("what was not up when the daemon stopped goes up at its next start, and once", async () => {
  const home = mkdtempSync(join(tmpdir(), "zeno-outbox-")), outbox = join(home, "cloud-outbox.json");
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "media"), { recursive: true });
  writeFileSync(join(home, "media", "shot.png"), new Uint8Array(10));
  let down = true;
  const h = hub(() => (down ? new Response("bad gateway", { status: 502 }) : undefined)), other = hub();
  /** Running for a moment, with its first requests made. */
  const started = (x: typeof h) => { const before = x.asked.length; let at = 0; return () => x.asked.length > before && Date.now() - (at ||= Date.now()) > 500; };
  await life(h.cfg, home, () => h.uploads.length > 0, { from: "dev@mac", kind: "notice", text: "T-0001 is done", ref: "T-0001", attachments: ["/media/shot.png"] });
  expect(h.events).toEqual([]);
  await life(h.cfg, home, started(h)); // still down: kept for the one after
  down = false;
  await life(h.cfg, home, () => h.events.length > 0 && !existsSync(outbox));
  await life(h.cfg, home, started(h));
  expect(h.events).toMatchObject([{ text: "T-0001 is done", attachments: ["/media/up-shot.png"] }]);

  down = true;
  await life(h.cfg, home, () => existsSync(outbox), { from: "dev@mac", kind: "notice", text: "for the first hub", attachments: ["/media/shot.png"] });
  await life(other.cfg, home, started(other)); // this machine has joined another hub: that one gets none of it
  expect([other.events, other.uploads]).toEqual([[], []]);
});
