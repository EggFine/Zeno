/** The owner edits the team in the app: members, routines, rules and memory, how it works; and signs devices in with a link. */
import { expect, open as openApp, test } from "nsh/test";
import { pairOf } from "../src/state/pair";

/** The app once it has drawn: it reads its storage first. */
const open = async (...args: Parameters<typeof openApp>) => { const app = await openApp(...args); await app.waitUntil(() => app.texts().length > 0); return app; };
const URL = "http://hub.test:8787";
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };
const PROFILE = "# Lead — default owner of any task\n\nDo it well.\n";
const PRESET = { id: "reviewer", name: "Reviewer", about: "Reviews pull requests", text: "# PR Reviewer — Reviews pull requests\n\n- Read the diff.\n" };
type Log = { writes: any[]; puts: any[]; pairs: any[]; hold?: Promise<void> };
const newLog = (): Log => ({ writes: [], puts: [], pairs: [] });

function server(log: Log, o: { conflict?: string; older?: boolean; events?: unknown[] } = {}) {
  const files: Record<string, string> = { "agents/lead/profile.md": PROFILE, "agents/data/profile.md": "# Data — numbers\n\nCount.\n", "memory/principles.md": "# Principles\n\n- Be plain.\n" };
  const agent = (id: string, name: string, about: string) => ({ id, name, title: name, about, clis: ["claude"], autonomy: "assisted", use: { claude: {}, codex: {} } });
  let current: any = {}, agents = [agent("lead", "Lead", "Owner of any task"), agent("data", "Data", "numbers")], conflict = o.conflict;
  const deep = (a: any, b: any): any => { const x = { ...a }; for (const [k, v] of Object.entries(b)) x[k] = v && typeof v === "object" && !Array.isArray(v) ? deep(x[k] ?? {}, v) : v; return x; };
  const view = () => ({ current, effective: { agents, autonomy: "assisted", max_parallel: 2,
    routines: [{ name: "daily-report", title: "Daily report", desc: "The day in five lines", every: "weekdays 19:00", agent: "lead", enabled: false, prompt: "Write the report." }, { name: "learn-ceo", title: "Learn how I work", desc: "Reads your messages", every: "daily 04:00", agent: "lead", enabled: false, kind: "learn" }],
    ...(o.older ? {} : { language: "en", work: { timeout_minutes: 90, work_dirs: ["~/work"], judge: true, idle: { enabled: false, after_minutes: 20 }, blocked: ["Bash(kubectl delete:*)"] } }) },
    options: { clis: [["claude"], ["codex"]], autonomy: ["assisted"], members: [PRESET] } });
  const body = (r: { body?: string | null }) => JSON.parse(r.body!);
  return {
    [`GET ${URL}/api/feed`]: { body: { events: o.events ?? [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: o.events ?? [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
    [`GET ${URL}/api/settings`]: () => ({ body: view() }),
    [`PUT ${URL}/api/settings`]: async (r: any) => { const p = body(r); log.puts.push(p); await log.hold; current = deep(current, p); return { body: view() }; },
    [`GET ${URL}/api/files/read?*`]: (r: any) => { const p = decodeURIComponent(r.url.split("path=")[1]); return files[p] === undefined ? { status: 404, body: { error: "not found" } } : { body: { path: p, content: files[p] } }; },
    [`GET ${URL}/api/files/list?*`]: (r: any) => { const pre = decodeURIComponent(r.url.split("prefix=")[1]); return { body: { files: Object.keys(files).filter((f) => f.startsWith(pre)).map((path) => ({ path, updated: "2026-12-01T00:00:00Z" })) } }; },
    [`POST ${URL}/api/files/write`]: async (r: any) => {
      const w = body(r); log.writes.push(w); await log.hold;
      if (conflict !== undefined) { files[w.path] = conflict; conflict = undefined; return { status: 409, body: { error: "changed meanwhile", content: files[w.path] } }; }
      const id = w.path.match(/^agents\/([\w-]+)\/profile/)?.[1];
      if (w.content === null) { delete files[w.path]; agents = agents.filter((a) => a.id !== id); return { body: { ok: true } }; }
      files[w.path] = w.content;
      const name = w.content.match(/^Name: (.+)$/m)?.[1];
      if (id && !agents.some((a) => a.id === id)) agents = [...agents, agent(id, w.content.match(/^# (.+?)(?: —|$)/m)[1], "")];
      if (id && name) agents = agents.map((a) => (a.id === id ? { ...a, name, custom: name } as any : a));
      return { body: { ok: true } };
    },
    [`POST ${URL}/api/host/pair`]: { body: { url: "https://zeno.me.workers.dev/#pair=AB12CD34", code: "AB12CD34", expires: 0 } },
    [`POST ${URL}/api/auth/pair`]: (r: any) => { const b = body(r); log.pairs.push(b); return b.code === "AB12CD34" ? { body: { session: "sess" } } : { status: 401, body: { error: "The pairing code is wrong" } }; },
  };
}
const WIDE = { width: 1200, height: 900, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;
const settings = async (log: Log, tab: string, o = {}) => {
  const app = await open("../App.tsx", { storage: STORAGE, network: server(log, o), ...WIDE });
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press(`id:settings-tab-${tab}`);
  return app;
};

test("a member gets a name and other instructions; the rest of its file stays", async () => {
  const log = newLog(), app = await settings(log, "members");
  await app.press("id:member-lead"); await app.press("id:member-edit-lead");
  await app.waitUntil(() => app.value("id:member-body") === "Do it well.");
  expect(app.count("id:member-remove-lead")).toBe(0); // tasks without a member go to it
  await app.type("id:member-name", "Max");
  await app.clear("id:member-body"); await app.type("id:member-body", "Do it fast.");
  await app.press("id:member-save");
  await app.waitUntil(() => log.writes.length === 1);
  expect(log.writes[0]).toEqual({ path: "agents/lead/profile.md", content: "# Lead — default owner of any task\nName: Max\n\nDo it fast.\n", was: PROFILE });
  await app.waitUntil(() => !app.shows("id:member-editor") && app.texts("id:member-lead").join("").includes("Max"));
  app.dispose();
});

test("a new member, from scratch or ready-made; one can be removed after asking", async () => {
  const log = newLog(), app = await settings(log, "members");
  await app.press("id:member-add");
  expect(app.enabled("id:member-save")).toBe(false);
  await app.type("id:member-name", "Data analyst"); await app.type("id:member-about-field", "Charts"); await app.type("id:member-body", "Draw charts.");
  await app.press("id:member-save");
  await app.waitFor("id:member-data-analyst");
  expect(log.writes[0]).toEqual({ path: "agents/data-analyst/profile.md", content: "# Data analyst — Charts\n\nDraw charts.\n", was: null });
  await app.press("id:member-add"); await app.press("id:member-from"); await app.press("id:member-from-reviewer");
  expect(app.value("id:member-body")).toBe("- Read the diff.");
  await app.press("id:member-save");
  await app.waitFor("id:member-reviewer");
  expect(log.writes[1]).toEqual({ path: "agents/reviewer/profile.md", content: PRESET.text, was: null });
  await app.press("id:member-data");
  app.onDialog((d) => (d.title === "Remove Data?" ? "Remove" : null));
  await app.press("id:member-remove-data");
  await app.waitUntil(() => !app.count("id:member-data"));
  expect(log.writes[2]).toMatchObject({ path: "agents/data/profile.md", content: null });
  app.dispose();
});

test("a routine of the owner's own: what, when and who; then changed and deleted", async () => {
  const log = newLog(), app = await settings(log, "routines");
  await app.press("id:routine-add");
  await app.type("id:routine-title", "Watch rivals"); await app.type("id:routine-prompt", "Read their changelogs.");
  await app.press("id:routine-when"); await app.press("id:routine-when-weekly");
  await app.press("id:routine-day"); await app.press("id:routine-day-FRI");
  await app.clear("id:routine-at"); await app.type("id:routine-at", "25:00");
  expect(app.enabled("id:routine-save")).toBe(false);
  await app.clear("id:routine-at"); await app.type("id:routine-at", "17:30");
  await app.press("id:routine-agent"); await app.press("id:routine-agent-data");
  await app.press("id:routine-save");
  await app.waitUntil(() => log.puts.length === 1 && !app.shows("id:routine-editor"));
  const [name, saved] = Object.entries(log.puts[0].routines)[0]!;
  expect(saved).toEqual({ custom: true, enabled: true, title: "Watch rivals", prompt: "Read their changelogs.", every: "weekly FRI 17:30", agent: "data" });
  await app.waitFor("text:Watch rivals"); // before the primary reports back
  await app.press(`id:routine-edit-${name}`);
  app.onDialog(() => "Delete");
  await app.press("id:routine-delete");
  await app.waitUntil(() => !app.shows("text:Watch rivals"));
  expect(log.puts[1]).toEqual({ routines: { [name]: { deleted: true } } });
  app.dispose();
});

test("one that came with Zeno can be changed and put back", async () => {
  const log = newLog(), app = await settings(log, "routines");
  await app.press("id:routine-edit-daily-report");
  await app.clear("id:routine-prompt"); await app.type("id:routine-prompt", "Three lines.");
  await app.press("id:routine-save");
  await app.waitUntil(() => log.puts.length === 1 && !app.shows("id:routine-editor"));
  expect(log.puts[0]).toEqual({ routines: { "daily-report": { every: "weekdays 19:00", title: "Daily report", prompt: "Three lines.", agent: "lead" } } });
  await app.press("id:routine-edit-daily-report"); await app.press("id:routine-restore");
  await app.waitUntil(() => log.puts.length === 2);
  expect(log.puts[1].routines["daily-report"].prompt).toBe("");
  app.dispose();
});

test("learning from the owner's history says what it reads before it is on", async () => {
  const log = newLog(), app = await settings(log, "routines");
  const asked: string[] = []; let answer = "Not now";
  app.onDialog((d) => { asked.push(`${d.title} ${d.message}`); return answer; });
  await app.press("id:routine-learn-ceo");
  await app.waitUntil(() => asked.length === 1);
  expect(asked[0]).toContain("~/.claude/projects"); expect(asked[0]).toContain("~/.codex/sessions"); expect(asked[0]).toContain("Cloudflare");
  expect(log.puts).toEqual([]);
  answer = "Turn on";
  await app.press("id:routine-learn-ceo");
  await app.waitUntil(() => log.puts.length === 1);
  expect(log.puts[0]).toEqual({ routines: { "learn-ceo": { enabled: true } } });
  await app.press("id:routine-daily-report"); // any other needs no such question
  await app.waitUntil(() => log.puts.length === 2);
  expect(asked).toHaveLength(2);
  app.dispose();
});

test("how the team works: language, small decisions, idle suggestions, limits, folders and forbidden commands", async () => {
  const log = newLog(), app = await settings(log, "parallel");
  expect(app.value("id:work-blocked")).toBe("kubectl delete");
  await app.press("id:team-lang-zh"); await app.press("id:work-judge"); await app.press("id:work-idle");
  await app.press("id:work-idle-after"); await app.press("id:work-idle-after-60");
  await app.press("id:work-timeout"); await app.press("id:work-timeout-180");
  await app.type("id:work-dirs", "\n~/code"); await app.press("id:work-dirs-save");
  await app.type("id:work-blocked", "\nterraform apply"); await app.press("id:work-blocked-save");
  await app.waitUntil(() => log.puts.length === 7);
  expect(log.puts).toEqual([{ owner: { language: "zh" } }, { judge: { enabled: false } }, { idle: { enabled: true } }, { idle: { after_minutes: 60 } }, { clis: { timeout_minutes: 180 } },
    { resources: { work_dirs: ["~/work", "~/code"] } }, { gates: { extra: ["kubectl delete", "terraform apply"] } }]);
  app.dispose();
});

test("what is typed in the folders while they are being saved is kept", async () => {
  const log = newLog(), app = await settings(log, "parallel");
  let release!: () => void;
  log.hold = new Promise((done) => (release = done));
  await app.type("id:work-dirs", "\n~/code"); await app.press("id:work-dirs-save");
  await app.waitUntil(() => log.puts.length === 1);
  await app.type("id:work-dirs", "\n~/more");
  release();
  await app.waitFor("id:settings-toast-ok");
  expect(app.value("id:work-dirs")).toBe("~/work\n~/code\n~/more");
  app.dispose();
});

test("switching the app's language takes the team along", async () => {
  const log = newLog(), app = await settings(log, "account");
  await app.press("id:lang-zh");
  await app.waitUntil(() => log.puts.length === 1);
  expect(log.puts[0]).toEqual({ owner: { language: "zh" } });
  app.dispose();
});

test("a primary from before this offers no edits it would drop", async () => {
  const app = await settings(newLog(), "members", { older: true });
  await app.waitFor("id:member-lead");
  expect([app.count("id:member-add"), app.count("id:team-lang-zh")]).toEqual([0, 0]);
  await app.press("id:settings-tab-routines");
  await app.waitFor("id:routine-daily-report");
  expect(app.count("id:routine-add")).toBe(0);
  app.dispose();
});

/** Opens a memory file for editing, and presses Save on `text` without an answer until `release`. */
async function savingRule(text: string) {
  const log = newLog(), app = await settings(log, "rules");
  await app.press("id:settings-rules"); await app.press("id:rule-memory/principles.md"); await app.press("id:rule-edit");
  let release!: () => void;
  log.hold = new Promise((done) => (release = done));
  await app.clear("id:rule-text"); await app.type("id:rule-text", text);
  await app.press("id:rule-save");
  await app.waitUntil(() => log.writes.length === 1);
  return { log, app, release };
}

test("what is typed in a memory file while it is being saved is kept, and saved next", async () => {
  const { log, app, release } = await savingRule("- Mine.");
  await app.type("id:rule-text", "\n- More.");
  release();
  await app.waitUntil(() => app.enabled("id:rule-save"));
  expect(app.value("id:rule-text")).toBe("- Mine.\n- More.");
  await app.press("id:rule-save");
  await app.waitUntil(() => !app.shows("id:rule-text"));
  expect(log.writes.map((w) => [w.content, w.was])).toEqual([["- Mine.", "# Principles\n\n- Be plain.\n"], ["- Mine.\n- More.", "- Mine."]]);
  await app.waitFor("text:More.");
  app.dispose();
});

test("Cancel while a memory file is being saved leaves the page on what was saved", async () => {
  const { app, release } = await savingRule("- Mine.");
  await app.press("id:rule-cancel");
  expect(app.enabled("id:rule-edit")).toBe(false); // what it would start from is about to change
  release();
  await app.waitFor("text:Mine.");
  expect(app.shows("id:rule-text")).toBe(false);
  await app.press("id:rule-edit");
  expect(app.value("id:rule-text")).toBe("- Mine.");
  app.dispose();
});

for (const [layout, size] of [["wide", WIDE], ["phone", PHONE]] as const) test(`${layout}: memory is edited in place; a change the team made meanwhile is shown, not lost`, async () => {
  const log = newLog(), app = await open("../App.tsx", { storage: STORAGE, network: server(log, { conflict: "# Principles\n\n- The team wrote this.\n" }), ...size });
  if (layout === "wide") { await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-rules"); await app.press("id:settings-rules"); }
  else { await app.press("id:page-team-open"); await app.press("text:Rules & memory"); }
  await app.press("id:rule-memory/principles.md");
  await app.press("id:rule-edit");
  await app.clear("id:rule-text"); await app.type("id:rule-text", "- Mine.");
  await app.press("id:rule-save");
  await app.waitFor("id:rule-note");
  expect(app.value("id:rule-text")).toBe("- Mine.");
  await app.waitFor("text:The team wrote this.");
  await app.press("id:rule-save");
  await app.waitUntil(() => log.writes.length === 2 && !app.shows("id:rule-text"));
  expect(log.writes[1]).toEqual({ path: "memory/principles.md", content: "- Mine.", was: "# Principles\n\n- The team wrote this.\n" });
  app.dispose();
});

test("something to keep in mind becomes a line of the principles", async () => {
  const log = newLog(), app = await settings(log, "rules");
  await app.press("id:settings-rules"); await app.press("id:rule-add");
  await app.type("id:rule-add-text", "Ask before touching payments."); await app.press("id:rule-add-save");
  await app.waitUntil(() => log.writes.length === 1);
  expect(log.writes[0].content).toMatch(/^# Principles\n\n- Be plain\.\n- Ask before touching payments\. \(\d{4}-\d\d-\d\d\)\n$/);
  app.dispose();
});

test("a pairing link signs in: pasted, typed as a code, or by opening the page with it", async () => {
  const log = newLog();
  const pasted = await open("../App.tsx", { storage: {}, network: server(log), ...PHONE });
  await pasted.paste("id:pair-link", { text: `${URL}/#pair=AB12-CD34` });
  await pasted.waitFor("id:today");
  expect([pasted.storage()["hub.token"], pasted.storage()["hub.url"]]).toEqual(["sess", URL]);
  pasted.dispose();
  const typed = await open("../App.tsx", { storage: {}, network: server(log), ...PHONE });
  await typed.type("id:pair-link", "hub.test:8787"); await typed.type("id:pair-code", "zzzz-zzzz"); await typed.press("id:pair");
  await typed.waitFor("The pairing code is wrong");
  await typed.clear("id:pair-code"); await typed.type("id:pair-code", "ab12 cd34"); await typed.press("id:pair");
  await typed.waitFor("id:today");
  typed.dispose();
  const opened = await open("../App.tsx", { storage: {}, host: { handlers: { page: { origin: URL, pair: "AB12CD34" } } }, network: server(log), ...PHONE });
  await opened.waitFor("id:today");
  opened.dispose();
  expect(log.pairs.map((p) => p.code)).toEqual(["AB12CD34", "ZZZZZZZZ", "AB12CD34", "AB12CD34"]);
  expect([pairOf("https://z.dev/#pair=ab12cd34"), pairOf("https://z.dev"), pairOf("AB12CD34")]).toEqual([{ url: "https://z.dev", code: "AB12CD34" }, null, null]);
});

test("a device that is signed in makes a link for another", async () => {
  const app = await settings(newLog(), "account");
  await app.press("id:pair-make");
  await app.waitFor("id:pair-url");
  expect(app.texts("id:pair-url")).toEqual(["https://zeno.me.workers.dev/#pair=AB12CD34"]);
  expect(app.shows("text:/AB12-CD34/")).toBe(true);
  app.dispose();
});

test("the code of an AI account's sign-in goes into its card, with no number to type", async () => {
  const posts: any[] = [], text = "🔑 *L-0007*: the claude account \"work\" on studio needs to log in again\n1. Open: https://claude.ai/x\n2. After logging in, put the code the page gives you in the box below. In Slack or Discord, reply `L-0007 <code>`";
  const app = await open("../App.tsx", { storage: STORAGE, ...WIDE, network: { ...server(newLog(), { events: [{ id: "l1", ts: new Date().toISOString(), from: "hub", kind: "login", ref: "L-0007", text }] }),
    [`POST ${URL}/api/messages`]: (r: any) => { posts.push(JSON.parse(r.body)); return { body: { id: "m1", ts: new Date().toISOString(), from: "owner", kind: "owner", text: "x" } }; } } });
  await app.type("id:login-code-L-0007", "abc#def");
  await app.press("id:login-send-L-0007");
  await app.waitUntil(() => posts.length === 1, { timeout: 8000 });
  expect(posts[0].text).toBe("L-0007 abc#def");
  app.dispose();
});

/** Learning and the usage report have no member to pick: `agent` is "", and missing from servers up to 1.0.0. */
for (const [layout, size] of [["wide", WIDE], ["phone", PHONE], ["android", { ...PHONE, platform: "android" }]] as const) for (const agent of [undefined, ""]) test(`${layout}: a routine with ${agent === "" ? "an empty" : "no"} agent is listed and opened without an error`, async () => {
  const net = server(newLog()), get = net[`GET ${URL}/api/settings`] as () => any;
  const network = { ...net, [`GET ${URL}/api/settings`]: () => { const r = get(), all = r.body.effective.routines; all[1].agent = agent; all.push({ ...all[0], name: "bare", title: "Bare", agent }); return JSON.parse(JSON.stringify(r)); } };
  const app = await open("../App.tsx", { storage: STORAGE, network, ...size });
  if (layout === "wide") {
    await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-routines");
    await app.waitFor("id:routine-add");
    expect([app.shows("id:routine-daily-report"), app.shows("id:routine-learn-ceo"), app.count("id:settings-note")]).toEqual([true, true, 0]);
    await app.press("id:routine-edit-bare"); await app.waitFor("id:routine-editor");
    expect(app.texts("id:routine-agent").join("")).toContain("Lead"); // who does it when nobody is named
  } else {
    await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.press("id:settings-section-routines");
    await app.waitFor("id:routine-add");
    expect([app.texts("id:routine-row-daily-report").join(""), app.texts("id:routine-row-learn-ceo").join("")]).toEqual(["Daily reportLeadOff", "Learn how I workOff"]);
    expect(app.count("id:settings-note")).toBe(0);
    await app.press("id:routine-row-learn-ceo"); await app.waitFor("id:phone-routine");
    expect(app.texts("id:phone-routine").join(" ")).not.toContain("Done by");
  }
  expect(app.count("id:settings-note")).toBe(0);
  app.dispose();
});
