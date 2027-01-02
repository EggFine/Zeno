/** What goes with a message: files of any kind, who does it and how; and what the owner can do about a task. */
import { expect, test } from "nsh/test";
import { open } from "./open";
import { openChat } from "./open-chat";
import { attachmentName, isImage, shortName } from "../src/state/files";
import { requestAttachments } from "../src/state/hub";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };
const SETTINGS = {
  current: {},
  effective: { agents: [{ id: "lead", about: "Plans the work", clis: ["claude"], autonomy: "assisted" }, { id: "dev", about: "Code", clis: ["codex", "claude"], autonomy: "assisted" }], autonomy: "assisted", routines: [], max_parallel: 2, github: { repos: ["acme/mobile"], default_merge_method: "squash" } },
  options: { clis: [["claude"]], autonomy: ["assisted"], models: { claude: ["fable", "opus"], efforts: { claude: ["low", "high"], codex: ["low"] }, default: "Opus 5.6", assistant: "Sonnet 5.6" } },
};
const host = (name: string, primary = false) => ({ host: name, seen: at(0), busy: 0, primary, online: true });
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2, 3]);

function server(log: { posts: any[]; acts: any[]; uploads: string[] }, task?: Record<string, unknown>, act: { status: number; body: unknown } = { status: 200, body: { ok: true } }) {
  const t = task && { id: "T-0900", title: "Extend the components", agent: "lead", host: "studio", started: at(3), created: at(4), ...task };
  const status = { tasks: {}, decisions: [], hosts: [host("studio", true), host("linux-box")], active: t?.state === "active" ? [t] : [], recent: t && t.state !== "active" ? [t] : [] };
  const EVENTS = [{ id: "e1", ts: at(9), from: "owner", kind: "owner", text: "hello" }, ...(t ? [{ id: "e2", ts: at(2), from: "lead@studio", kind: "notice", ref: "T-0900", text: "Looking at it" }] : [])];
  return {
    [`GET ${URL}/api/feed`]: { body: { events: EVENTS } }, [`GET ${URL}/api/feed?*`]: { body: { events: EVENTS } },
    [`GET ${URL}/api/status`]: { body: status },
    [`GET ${URL}/api/settings`]: { body: SETTINGS },
    [`GET ${URL}/api/tasks/get?*`]: { body: { ...t, decisions: [], runs: [], events: [] } },
    [`POST ${URL}/api/uploads`]: () => { log.uploads.push("up"); return { body: { url: `/media/1798602886821-942c11a8-报价单.pdf` } }; },
    [`POST ${URL}/api/messages`]: (r: { body?: string | null }) => { const b = JSON.parse(r.body!); log.posts.push(b); return { body: { id: `m${log.posts.length}`, ts: at(0), from: "owner", kind: "owner", text: b.text, client_id: b.client_id, attachments: b.attachments, ...(b.reply_to ? { ref: b.reply_to, thread: b.thread } : {}) } }; },
    [`POST ${URL}/api/tasks/act`]: (r: { body?: string | null }) => { log.acts.push(JSON.parse(r.body!)); return act; },
  };
}
const WIDE = { width: 1200, height: 900, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;
const newLog = () => ({ posts: [] as any[], acts: [] as any[], uploads: [] as string[] });

test("any kind of file goes with a message, shown by its name; one that is too large is named", async () => {
  const log = newLog();
  const app = await open("../App.tsx", { storage: STORAGE, network: server(log), ...WIDE });
  await app.waitFor("id:composer");
  app.onPick(() => [{ name: "报价单.pdf", type: "application/pdf", data: PDF }]);
  await app.press("id:attach");
  await app.waitFor("id:attachment");
  expect(app.picks()[0]!.kind).toBe("files");
  expect(app.texts("id:pasted-doc").join(" ")).toContain("报价单.pdf");
  app.onPick(() => [{ name: "movie.mov", type: "video/quicktime", data: new Uint8Array(25 * 1024 * 1024 + 1) }]);
  await app.press("id:attach");
  await app.waitFor("id:attach-note");
  expect(app.texts("id:attach-note").join("")).toContain("movie.mov is over 25 MB");
  expect(app.count("id:attachment")).toBe(1);
  await app.type("id:composer", "Compare these");
  await app.press("id:send");
  await app.waitFor("text:报价单.pdf"); // the message on its way names it, never an image that fails to load
  await app.waitUntil(() => log.posts.length === 1, { timeout: 8000 });
  expect(log.posts[0].attachments).toEqual(["/media/1798602886821-942c11a8-报价单.pdf"]);
  await app.waitFor("id:file-attachment");
  app.dispose();
});

test("a phone asks whether it is a photo or a file", async () => {
  const app = await openChat("../App.tsx", { storage: STORAGE, network: server(newLog()), ...PHONE });
  await app.waitFor("id:composer");
  app.onPick(() => null);
  await app.press("id:attach"); await app.press("id:attach-files");
  await app.waitUntil(() => app.picks().length === 1);
  await app.press("id:attach"); await app.press("id:attach-photos");
  await app.waitUntil(() => app.picks().length === 2);
  expect(app.picks().map((p) => p.kind)).toEqual(["files", "images"]);
  app.dispose();
});

for (const [layout, size] of [["wide", WIDE], ["phone", PHONE]] as const) test(`${layout}: who does it, the model, the repository and the machine go with one message only`, async () => {
  const log = newLog();
  const app = await openChat("../App.tsx", { storage: STORAGE, network: server(log), ...size });
  await app.waitFor("id:composer");
  await app.press("id:send-options");
  await app.waitFor("id:ask-agent");
  for (const [key, id] of [["agent", "dev"], ["model", "opus"], ["effort", "high"], ["repo", "acme/mobile"], ["host", "linux-box"]]) { await app.press(`id:ask-${key}`); await app.press(`id:ask-${key}-${id}`); }
  await app.press("id:ask-done");
  await app.waitUntil(() => !app.shows("id:send-choices"));
  expect(app.texts("id:send-options-summary").join("")).toBe("dev, Opus, high thinking, mobile, linux-box");
  await app.type("id:composer", "Fix the login test");
  await app.press("id:send");
  await app.waitUntil(() => log.posts.length === 1, { timeout: 8000 });
  expect(log.posts[0].ask).toEqual({ agent: "dev", model: "opus", effort: "high", repo: "acme/mobile", host: "linux-box" });
  expect(app.count("id:send-options-summary")).toBe(0);
  await app.type("id:composer", "And another");
  await app.press("id:send");
  await app.waitUntil(() => log.posts.length === 2, { timeout: 8000 });
  expect(log.posts[1].ask).toBeUndefined();
  app.dispose();
});

test("a running task hears the owner at once, or when it is done", async () => {
  const log = newLog();
  const app = await open("../App.tsx", { storage: STORAGE, network: server(log, { state: "active" }), ...WIDE });
  await app.press("id:task-ref-T-0900");
  await app.waitFor("id:task-composer");
  expect(app.count("id:hear")).toBe(0); // nothing to say yet
  await app.type("id:task-composer", "Use the blue one");
  await app.waitFor("id:hear");
  await app.press("id:task-send");
  await app.waitUntil(() => log.posts.length === 1);
  expect(log.posts[0]).toMatchObject({ text: "Use the blue one", reply_to: "T-0900", thread: true, now: true });
  await app.type("id:task-composer", "And write the docs");
  await app.press("id:hear"); await app.press("id:hear-later");
  await app.press("id:task-send");
  await app.waitUntil(() => log.posts.length === 2);
  expect(log.posts[1].now).toBeUndefined();
  app.dispose();
});

test("a running task can be paused, or given to another member and model", async () => {
  const log = newLog();
  const app = await openChat("../App.tsx", { storage: STORAGE, network: server(log, { state: "active" }), ...WIDE });
  await app.press("id:task-ref-T-0900");
  await app.waitFor("id:task-pause");
  expect(app.count("id:task-retry")).toBe(0);
  await app.press("id:task-change");
  await app.press("id:change-agent"); await app.press("id:change-agent-dev");
  await app.press("id:change-model"); await app.press("id:change-model-opus");
  expect(app.count("id:change-priority")).toBe(0); // it runs already
  await app.press("id:change-apply");
  await app.waitUntil(() => log.acts.length === 1);
  expect(log.acts[0]).toEqual({ tool: "reassign_task", agent: "dev", model: "opus", id: "T-0900" });
  app.dispose();
  const phone = await openChat("../App.tsx", { storage: STORAGE, network: server(log, { state: "active" }), ...PHONE });
  await phone.press("id:task-ref-T-0900");
  await phone.press("id:task-pause");
  await phone.waitUntil(() => log.acts.length === 2);
  expect(log.acts[1]).toEqual({ tool: "control_task", action: "pause", id: "T-0900" });
  phone.dispose();
});

for (const [state, button, action] of [["paused", "task-resume", "resume"], ["failed", "task-retry", "retry"], ["cancelled", "task-retry", "retry"]] as const) test(`a ${state} task: ${action}`, async () => {
  const log = newLog();
  const app = await open("../App.tsx", { storage: STORAGE, network: server(log, { state }), ...WIDE });
  await app.press("id:task-ref-T-0900");
  await app.waitFor(`id:${button}`);
  expect(app.count("id:task-pause")).toBe(0);
  await app.press(`id:${button}`);
  await app.waitUntil(() => log.acts.length === 1);
  expect(log.acts[0]).toEqual({ tool: "control_task", action, id: "T-0900" });
  app.dispose();
});

test("a refused act says why and gives the button back", async () => {
  const app = await open("../App.tsx", { storage: STORAGE, network: server(newLog(), { state: "active" }, { status: 400, body: { error: "T-0900 is not running" } }), ...WIDE });
  await app.press("id:task-ref-T-0900");
  await app.press("id:task-pause");
  await app.waitFor("text:That did not work: T-0900 is not running");
  expect(app.enabled("id:task-pause")).toBe(true);
  app.dispose();
});

test("names and pictures of files", () => {
  expect(attachmentName("/media/1798602886821-942c11a8-报价单.pdf")).toBe("报价单.pdf");
  expect(attachmentName("/media/1731-1732-report.md")).toBe("1731-1732-report.md");
  expect(attachmentName("blob:x#" + encodeURIComponent("报价单.pdf"))).toBe("报价单.pdf");
  expect([isImage("blob:x"), isImage("blob:x#a.pdf"), isImage("/media/1-a.png"), isImage("/media/1-a.zip")]).toEqual([true, false, true, false]);
  expect(shortName("a.pdf")).toBe("a.pdf");
  expect(shortName("Quarterly-revenue-final-v2.xlsx")).toMatch(/^Quarterly.*….*\.xlsx$/);
});

test("a request's files from a primary on Windows, without the quoted first lines", () => {
  const r = "Draw a chart\n\nAttached files from the owner (absolute paths; open them to see what is in them; a .md or .txt is a long text, already included above):\n- C:\\Users\\Li Lei\\.zeno\\attachments\\k\\1798602886821-942c11a8-销量.csv\n\n--- start of 1798602886821-942c11a8-销量.csv ---\nmonth,total\n1,300\n--- the rest is in the file ---";
  expect(requestAttachments(r)).toEqual({ text: "Draw a chart", attachments: ["/media/1798602886821-942c11a8-销量.csv"] });
});
