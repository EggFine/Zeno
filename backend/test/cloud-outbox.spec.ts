// The team's messages on their way to the owner's app: one event at a time, its files first.
import { expect, onTestFinished, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startCloudBridge } from "../src/cloud";
import { MEDIA, appendEvent } from "../src/server";

const until = async (ok: () => boolean, ms = 40_000) => { for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await Bun.sleep(20); };

/** The Worker as the bridge sees it. `media` answers an upload, by file name. */
function hub(media: (name: string) => Response | void = () => {}) {
  const events: any[] = [], uploads: string[] = [];
  const server = Bun.serve({
    port: 0, maxRequestBodySize: 100_000_000,
    async fetch(req) {
      const p = new URL(req.url).pathname;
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
  return { events, uploads, cfg };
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
