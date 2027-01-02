import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { handleFiles, handleOwnerWrite, initFilesSchema } from "../cloud/src/files";
import { needsApproval } from "../src/autonomy";
import { agentName, isEnglish, loadConfig, memberNames, P, signed } from "../src/core";
import { blockedCommands, memberPresets, routinesPatch, saveSettings, settingsView, workDirs, writeDataFile } from "../src/server";
import { describeMember, formatProfile, memberId, memberLabel, memberSlug, parseProfile, withMemberFile } from "../../src/state/roles";
import { formatEvery, parseEvery } from "../../src/state/schedule";

// What the owner changes about the team from the app: members, routines, memory, and how it works.
const LEAD = "# Lead — default owner of any task\n\nDo it well.\n";
const put = (path: string, text: string) => { mkdirSync(P(path, ".."), { recursive: true }); writeFileSync(P(path), text); };
const saved = ["config.toml", "settings.json"].map((f) => [f, existsSync(P(f)) ? readFileSync(P(f), "utf8") : null] as const);
beforeEach(() => {
  rmSync(P("agents"), { recursive: true, force: true }); rmSync(P("settings.json"), { force: true });
  put("agents/lead/profile.md", LEAD); put("agents/dev/profile.md", "# Dev (开发) — writes code\nName: Pigsy\n\nCode.\n");
  put("config.toml", '[owner]\nlanguage = "zh"\n\n[[routine]]\nname = "daily-report"\nenabled = false\nevery = "weekdays 19:00"\nagent = "lead"\nprompt = "Write the report."\n\n[[routine]]\nname = "sweep"\nevery = "1h"\nagent = "lead"\nprompt = "Sweep."\n');
});
afterEach(() => { for (const [f, text] of saved) text === null ? rmSync(P(f), { force: true }) : writeFileSync(P(f), text); rmSync(P("agents"), { recursive: true, force: true }); });

test("a profile comes apart and goes together again; a name of the old cast was never the owner's", () => {
  const text = "# Dispatcher (分诊调度) — scans signals\nName: Nezha\n\n- one\n- two\n";
  expect(parseProfile(text)).toEqual({ title: "Dispatcher", alt: "分诊调度", about: "scans signals", name: "", body: "- one\n- two" });
  const named = formatProfile({ ...parseProfile(text), name: "小调", about: "分活" });
  expect(named).toBe("# Dispatcher (分诊调度) — 分活\nName: 小调\n\n- one\n- two\n");
  expect(formatProfile(parseProfile(named))).toBe(named);
  expect(describeMember("dispatcher", named, true)).toEqual({ name: "小调", custom: "小调", about: "分活" });
  expect(describeMember("dispatcher", text, true)).toEqual({ name: "分诊", about: "扫描所有进来的信号，拆成任务交给对应成员" });
  expect(describeMember("dispatcher", text, false)).toEqual({ name: "Dispatcher", about: "scans signals" });
  expect(parseProfile("no heading here").body).toBe("no heading here");
});

test("members are called what they do, or what the owner calls them; old senders are still known", () => {
  expect([memberId("Tripitaka@studio"), memberId("Argus@h"), memberId("dev@h")]).toEqual(["lead", "reviewer", "dev"]);
  expect([memberLabel("Tripitaka@h", true), memberLabel("lead", false), memberLabel("hub", true), memberLabel("dev", true, { dev: "小开" })]).toEqual(["负责人", "Lead", "助手", "小开"]);
  expect([agentName("lead"), agentName("dev"), agentName("reviewer")]).toEqual(["负责人", "开发", "评审"]);
  expect(memberNames()).toEqual({ dev: "开发" }); // the app knows the built-in ones
  put("agents/lead/profile.md", formatProfile({ ...parseProfile(LEAD), name: "阿总" }));
  expect(memberNames()).toEqual({ dev: "开发", lead: "阿总" });
  expect([memberSlug("Data analyst", []), memberSlug("数据分析", ["member-2"]), memberSlug("Lead", [])]).toEqual(["data-analyst", "member-3", "lead-2"]);
});

test("a member of the owner's own goes by the name it was given, also one the built-in members had before", () => {
  for (const name of ["Atlas", "Echo", "Iris"]) {
    const file = formatProfile({ title: name, name: "", about: "Reads the market news", body: "Read the news." });
    const id = memberSlug(name, ["lead"]);
    expect(memberLabel(`${id}@studio`, false, { [id]: describeMember(id, file, false).name })).toBe(name);
    // one that was added before ids kept clear of these names
    const old = name.toLowerCase();
    put(`agents/${old}/profile.md`, file);
    expect(memberLabel(`${old}@studio`, true, memberNames())).toBe(name);
    expect(signed({ owner: { language: "en", signature: "{agent}" } } as any, { zeno: "Zeno", owner: "", agent: old })).toBe(name);
  }
  expect(memberSlug("Echo", ["echo-2"])).toBe("echo-3");
  expect(memberLabel("Atlas@studio", false, { lead: "Ann" })).toBe("Releases"); // an old message of the built-in one
});

test("the app gets every routine with a member and a schedule, as text: the 1.0.0 apps fail on a missing one", () => {
  put("config.toml", '[[routine]]\nname = "bare"\nprompt = "Look around."\n');
  const of = (name: string) => { const r: any = settingsView().effective.routines.find((x: any) => x.name === name); return [r.agent, r.every]; };
  expect([of("bare"), of("usage-report")]).toEqual([["lead", ""], ["", "weekly MON 09:00"]]); // the lead does what names nobody
});

test("routines that come with Zeno are off until the owner turns them on, and then need no approval", async () => {
  const on = () => settingsView().effective.routines.filter((r: any) => r.enabled).map((r: any) => r.name);
  expect(on()).toEqual(["sweep"]); // one of the owner's own config.toml keeps running
  expect(needsApproval(loadConfig(), "routine:usage-report")).toBe(true);
  await saveSettings({ routines: { "security-check": { enabled: true }, "daily-report": { enabled: true, prompt: "Five lines.", signal: "rm -rf /", requires: "gpu" } } });
  expect(on()).toEqual(["daily-report", "sweep", "security-check"]);
  const cfg = loadConfig(), daily = cfg.routine.find((r: any) => r.name === "daily-report");
  expect(daily).toMatchObject({ prompt: "Five lines.", every: "weekdays 19:00" });
  expect([daily.signal, daily.requires]).toEqual([undefined, undefined]); // a signal is a shell command: never from the app
  expect([needsApproval(cfg, "routine:security-check"), needsApproval(cfg, "routine:sweep")]).toEqual([false, true]);
  await saveSettings({ routines: { "daily-report": { prompt: "" } } }); // back to its own
  expect(loadConfig().routine.find((r: any) => r.name === "daily-report").prompt).toBe("Write the report.");
  // the template a new team starts from
  const template = readFileSync(`${import.meta.dir}/../templates/config.toml`, "utf8"), fresh = Bun.TOML.parse(template) as any;
  expect(fresh.routine.filter((r: any) => r.enabled !== false)).toEqual([]);
  expect(fresh.idle.enabled).toBe(false);
  // switched on in that file they need none either, as long as they are what Zeno ships
  rmSync(P("settings.json"), { force: true });
  put("config.toml", template.replaceAll("enabled = false", "enabled = true"));
  for (const r of loadConfig().routine.filter((r: any) => !r.builtin)) expect([r.name, r.enabled, needsApproval(loadConfig(), `routine:${r.name}`)]).toEqual([r.name, true, false]);
  // a word the app changed is a change too, until the owner's switch there settles it
  await saveSettings({ routines: { "workflow-coach": { prompt: "Something else." } } });
  expect(needsApproval(loadConfig(), "routine:workflow-coach")).toBe(true);
  await saveSettings({ routines: { "workflow-coach": { enabled: true } } });
  expect(needsApproval(loadConfig(), "routine:workflow-coach")).toBe(false);
});

test("the owner writes, changes and deletes a routine of their own", async () => {
  const mine = () => settingsView().effective.routines.find((r: any) => r.name === "r-1");
  await saveSettings({ routines: { "r-1": { custom: true, enabled: true, title: "看竞品", every: "weekly MON 09:00", agent: "dev", prompt: "看看竞品更新了什么" } } });
  expect(mine()).toMatchObject({ title: "看竞品", every: "weekly MON 09:00", agent: "dev", enabled: true, custom: true, prompt: "看看竞品更新了什么" });
  expect(needsApproval(loadConfig(), "routine:r-1")).toBe(false);
  await saveSettings({ routines: { "r-1": { every: "every now and then", agent: "ghost", title: "竞品" } } }); // what cannot run is left out
  expect(mine()).toMatchObject({ title: "竞品", every: "weekly MON 09:00", agent: "dev" });
  await saveSettings({ routines: { "r-1": { deleted: true } } });
  expect(mine()).toBeUndefined();
  expect(routinesPatch({ "../x": { enabled: true }, ok: { enabled: "yes" }, none: null })).toEqual({ ok: {} });
  for (const e of ["15m", "daily 09:00", "weekdays 19:30", "weekly FRI 17:00"]) expect(formatEvery(parseEvery(e))).toBe(e);
});

test("how the team works: its language, limits, folders and blocks are cleaned and take effect", async () => {
  const v = await saveSettings({ owner: { language: "en", github: "evil" }, clis: { timeout_minutes: 5, claude: { command: ["sh"] } }, resources: { work_dirs: ["~/code", "D:\\work", "relative", "~/code"], disk_min_gb: 0 },
    judge: { enabled: false, model: "x" }, idle: { enabled: true, after_minutes: 1, mode: "explore" }, gates: { extra: ["kubectl delete", "Bash(terraform apply:*)", "bad\nline"], agent_merge: ["a/b"] },
    update: { auto: false, check_minutes: 1 }, medic: { enabled: "no", timeout_minutes: 1 } });
  expect(v.current).toEqual({ owner: { language: "en" }, clis: { claude: {}, timeout_minutes: 10 }, resources: { work_dirs: ["~/code", "D:\\work"] }, judge: { enabled: false }, idle: { enabled: true, after_minutes: 5 },
    gates: { extra: ["Bash(kubectl delete:*)", "Bash(terraform apply:*)"] }, update: { auto: false }, medic: {} });
  expect(v.effective.work).toEqual({ timeout_minutes: 10, work_dirs: ["~/code", "D:\\work"], judge: false, idle: { enabled: true, after_minutes: 5 }, blocked: ["Bash(kubectl delete:*)", "Bash(terraform apply:*)"],
    update: { auto: false }, medic: { enabled: true, push: false } });
  expect([isEnglish(), v.effective.language, agentName("lead")]).toEqual([true, "en", "Lead"]);
  expect([workDirs("x"), blockedCommands([])]).toEqual([[], []]);
});

test("ready-made members are offered until the team has them", () => {
  const ids = memberPresets().map((m) => m.id);
  expect(ids).toContain("reviewer"); expect(ids).not.toContain("lead");
  put("agents/reviewer/profile.md", memberPresets().find((m) => m.id === "reviewer")!.text);
  expect(memberPresets().map((m) => m.id)).not.toContain("reviewer");
});

test("the owner edits rules, memory and members, and nothing else; a change made meanwhile is not lost", () => {
  expect(writeDataFile({ path: "memory/taste.md", content: "- plain\n", was: null }).status).toBe(200);
  expect(writeDataFile({ path: "memory/taste.md", content: "- mine\n", was: "- older\n" })).toEqual({ status: 409, data: { error: "changed meanwhile", content: "- plain\n" } });
  for (const path of ["config.toml", "agents/dev/tools.sh", "memory/../config.toml", "decisions/closed/D-0001.md", "tasks/inbox/T-1.md", "/etc/passwd"]) expect(writeDataFile({ path, content: "x" }).status).toBe(400);
  expect(writeDataFile({ path: "agents/lead/profile.md", content: null }).status).toBe(400);
  put("agents/dev/memory.md", "- x\n");
  expect(writeDataFile({ path: "agents/dev/profile.md", content: null }).status).toBe(200);
  expect([existsSync(P("agents/dev/profile.md")), existsSync(P("agents/dev/memory.md"))]).toEqual([false, false]);
  expect(settingsView().effective.agents.map((a) => a.id)).toEqual(["lead"]);
  rmSync(P("memory/taste.md"));
});

test("the Worker writes the same edits, keeps their history and shows the member at once", async () => {
  const db = new Database(":memory:");
  const sql = { exec: (q: string, ...b: any[]) => { if (/^\s*CREATE/i.test(q)) { db.exec(q); return { toArray: () => [] }; } const s = db.query(q); const rows = /^\s*(SELECT|WITH)/i.test(q) ? s.all(...b) : (s.run(...b), []); return { toArray: () => rows as any[] }; } };
  initFilesSchema(sql);
  const write = async (b: any) => { const r = await handleOwnerWrite(sql, b); return [r.status, await r.json() as any] as const; };
  expect((await write({ path: "agents/data/profile.md", content: "# Data — numbers\n\nCount.\n", was: null }))[0]).toBe(200);
  expect((await write({ path: "agents/data/memory.md", content: "- a\n", was: null }))[0]).toBe(200);
  expect(await write({ path: "agents/data/profile.md", content: "x", was: null })).toEqual([409, { error: "changed meanwhile", content: "# Data — numbers\n\nCount.\n" }]);
  expect((await write({ path: "config.toml", content: "x" }))[0]).toBe(400);
  expect((await write({ path: "agents/data/profile.md", content: null }))[0]).toBe(200);
  const url = new URL("https://hub/api/files/history?path=agents/data/memory.md");
  const h = await (await handleFiles(sql, new Request(String(url)), url, "owner"))!.json() as any;
  expect(h.history.map((x: any) => [x.by, x.deleted])).toEqual([["owner", true], ["owner", false]]);
  const view = { effective: { language: "zh", autonomy: "assisted", agents: [{ id: "lead", name: "负责人" }] } };
  const added = withMemberFile(view, "agents/data/profile.md", "# 数据 — 出报表\n\n算\n");
  expect(added.effective.agents[1]).toMatchObject({ id: "data", name: "数据", about: "出报表", autonomy: "assisted" });
  expect(withMemberFile(added, "agents/data/profile.md", null).effective.agents.map((a: any) => a.id)).toEqual(["lead"]);
  expect(withMemberFile(view, "memory/x.md", "y")).toBe(view);
});

test("the owner's signature is saved as one line beside the language, and shown with the name it stands for", async () => {
  const sig = () => (settingsView().effective as any).signature;
  expect(sig()).toMatchObject({ text: "" });
  await saveSettings({ owner: { signature: "Sent by\n{zeno}", github: "someone-else" } } as any);
  expect(sig().text).toBe("Sent by {zeno}");
  await saveSettings({ owner: { language: "en" } } as any); // the other choice stays
  expect([sig().text, (settingsView().effective as any).language]).toEqual(["Sent by {zeno}", "en"]);
  // the login is not the app's to set: it decides who is mentioned in public
  expect(JSON.parse(readFileSync(P("settings.json"), "utf8")).owner).toEqual({ signature: "Sent by {zeno}", language: "en" });
  await saveSettings({ owner: { signature: "" } } as any);
  expect(sig().text).toBe("");
});
