/** The line under what Zeno posts for its owner: it reads in the team's language, and can be changed after a word about it. */
import { expect, test } from "nsh/test";
import { open } from "./open";
import { cleanSignature, signatureLine, signatureTemplate } from "../src/state/signature";

const URL = "http://hub.test:8787";
const EN = "Done by Zeno, @octocat's AI team (Opus 5.6)", ZH = "由 @octocat 的 AI 团队 Zeno 完成（Opus 5.6）";
const WIDE = { width: 1200, height: 900, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;

async function start(o: { lang?: "en" | "zh"; text?: string; old?: boolean; size?: typeof WIDE | typeof PHONE; slack?: string } = {}) {
  const puts: any[] = [], said: any[] = [];
  let answer = "";
  const owner = { language: o.lang ?? "en", signature: o.text ?? "" };
  // saves as the cloud does: `current` changes, `effective` stays as the primary last reported it
  const current: any = {};
  const slack = { state: "connected", received: 0, replied: 0, waiting: 0, user: "you", names: {}, manifest: {}, rules: { enabled: true, channels: [], daily_limit: 10, signature: o.slack ?? "" } };
  const view = () => ({ current, options: { clis: [], autonomy: [] }, effective: {
    agents: [], autonomy: "onboarding", routines: [], max_parallel: 2, language: owner.language, ...(o.old ? {} : { signature: { text: owner.signature, owner: "@octocat" } }),
    work: { timeout_minutes: 90, work_dirs: ["~/work"], judge: true, idle: { enabled: false, after_minutes: 20 }, blocked: [] }, ...(o.slack === undefined ? {} : { slack }),
  } });
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": o.lang ?? "en" }, ...(o.size ?? WIDE), network: {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
    [`GET ${URL}/api/settings`]: () => ({ body: view() }),
    [`PUT ${URL}/api/settings`]: (r: any) => { const p = JSON.parse(r.body); puts.push(p); for (const k in p) current[k] = { ...current[k], ...p[k] }; return { body: view() }; },
  } } as any);
  app.onDialog((d: any) => { said.push(d); return answer; });
  await app.waitFor("id:page-team-open");
  if (o.size === PHONE) { await app.press("id:page-team-open"); await app.press("id:settings-section-parallel"); }
  else { await app.press("id:page-team-open"); await app.press("id:settings-tab-parallel"); }
  await app.waitFor("id:work-judge");
  return { app, puts, said, press: (label: string) => { answer = label; } };
}

for (const [lang, line, keep, change, title] of [["en", EN, "Cancel", "Continue", "Change the default line?"], ["zh", ZH, "取消", "继续修改", "要换掉默认标注吗？"]] as const) {
  test(`${lang}: Zeno's line shows as it goes out; a change is asked about once, and starts from that line`, async () => {
    const { app, puts, said, press } = await start({ lang });
    expect([app.texts("id:signature-line")[0], app.count("id:signature-mark")]).toEqual([line, 1]);
    press(keep);
    await app.press("id:signature-edit");
    await app.waitUntil(() => said.length === 1);
    expect(said[0].title).toBe(title);
    expect(said[0].message).toMatch(/AI/);
    await app.wait(50);
    expect([app.count("id:signature"), puts.length]).toEqual([0, 0]);
    press(change);
    await app.press("id:signature-edit");
    await app.waitFor("id:signature");
    expect(app.value("id:signature")).toBe(signatureTemplate(lang === "zh"));
    // saved as it is, it stays Zeno's own and goes on following the language
    await app.press("id:signature-save");
    await app.waitUntil(() => puts.length === 1);
    expect(puts[0]).toEqual({ owner: { signature: "" } });
    await app.waitUntil(() => app.count("id:signature") === 0);
    app.dispose();
  });
}

test("one's own line fills in its blanks as it is typed; it is changed again without a question, and put back", async () => {
  const { app, puts, said, press } = await start();
  press("Continue");
  await app.press("id:signature-edit"); await app.waitFor("id:signature");
  await app.clear("id:signature");
  await app.type("id:signature", "— {zeno} for {owner}, {model}");
  // it goes out as it is written, without Zeno's icon
  expect([app.texts("id:signature-line")[0], app.count("id:signature-mark")]).toEqual(["— Zeno for @octocat, Opus 5.6", 0]);
  await app.press("id:signature-save");
  await app.waitUntil(() => puts.length === 1);
  expect(puts[0]).toEqual({ owner: { signature: "— {zeno} for {owner}, {model}" } });
  await app.waitFor("id:signature-reset");
  await app.press("id:signature-edit"); await app.waitFor("id:signature");
  expect([said.length, app.value("id:signature")]).toEqual([1, "— {zeno} for {owner}, {model}"]);
  await app.press("id:signature-discard");
  await app.press("id:signature-reset");
  await app.waitUntil(() => puts.length === 2);
  expect(puts[1]).toEqual({ owner: { signature: "" } });
  await app.waitUntil(() => app.texts("id:signature-line")[0] === EN);
});

for (const size of [WIDE, PHONE]) test(`${size.platform}: the way back to the default is always in sight, and works on a line that is being written`, async () => {
  const { app, puts, press } = await start({ lang: "zh", size });
  // dimmed while the default is in use: there is nothing to put back
  await app.waitFor("id:signature-reset");
  await app.press("id:signature-reset").catch(() => {}); await app.wait(50);
  expect(puts.length).toBe(0);
  press("继续修改");
  await app.press("id:signature-edit"); await app.waitFor("id:signature");
  await app.clear("id:signature"); await app.type("id:signature", "由我的团队发出");
  expect(app.texts("id:signature-line")[0]).toBe("由我的团队发出");
  await app.press("id:signature-reset");
  await app.waitUntil(() => app.texts("id:signature-line")[0] === ZH);
  // nothing is saved before Save, and then as the default, not as a copy of it
  expect([app.value("id:signature"), app.count("id:signature-mark"), puts.length]).toEqual([signatureTemplate(true), 1, 0]);
  await app.press("id:signature-save");
  await app.waitUntil(() => puts.length === 1);
  expect(puts[0]).toEqual({ owner: { signature: "" } });
  app.dispose();
});

test("Slack goes back to the line for everywhere, and follows it again", async () => {
  const { app, puts } = await start({ text: "Sent by {owner}'s team", slack: "Mine" });
  await app.press("id:settings-tab-slack"); await app.waitFor("id:slack-signature-edit");
  const line = () => app.texts("id:slack-signature-line")[0];
  expect(line()).toBe("Mine");
  await app.press("id:slack-signature-edit"); await app.waitFor("id:slack-signature");
  // emptied, the preview is what goes out then
  await app.clear("id:slack-signature");
  await app.waitUntil(() => line() === "Sent by @you's team");
  await app.press("id:slack-signature-reset");
  await app.waitUntil(() => app.value("id:slack-signature") === "Sent by {owner}'s team");
  await app.press("id:slack-save");
  await app.waitUntil(() => puts.length === 1);
  expect(puts[0]).toEqual({ slack: { signature: "" } });
  await app.waitUntil(() => app.count("id:slack-signature") === 0);
  expect(line()).toBe("Sent by @you's team");
  app.dispose();
});

test("switching the language switches Zeno's line; a line of one's own stays", async () => {
  const { app } = await start();
  await app.press("id:team-lang-zh");
  await app.waitUntil(() => app.texts("id:signature-line")[0] === ZH);
  app.dispose();
  const own = await start({ text: "Sent by my team" });
  await own.app.press("id:team-lang-zh"); await own.app.wait(100);
  expect(own.app.texts("id:signature-line")[0]).toBe("Sent by my team");
});

test("phone: the same, and an older server that has no such setting shows none", async () => {
  const phone = await start({ size: PHONE, lang: "zh" });
  await phone.app.waitFor("id:signature-edit");
  expect(phone.app.texts("id:signature-line")[0]).toBe(ZH);
  phone.app.dispose();
  const old = await start({ old: true });
  expect(old.app.count("id:signature-edit")).toBe(0);
});

test("the line says that an AI wrote it whatever is known, and never holds a middle dot", () => {
  for (const zh of [true, false]) for (const by of [{ zeno: "Zeno", owner: "" }, { zeno: "Zeno", owner: "@octocat", agent: "Lead", model: "Opus 5.6" }, { zeno: "Zeno", owner: zh ? "维护者" : "the maintainers", model: "Opus 5.6" }]) {
    const line = signatureLine("", by, zh);
    expect([/AI/.test(line), line.includes("·"), /[{}]|\(\)|（）|undefined/.test(line)]).toEqual([true, false, false]);
  }
  expect(signatureLine("{zeno} {owner} {agent} {model} {other}", { zeno: "Zeno", owner: "" }, false)).toBe("Zeno its owner Zeno AI {other}");
  const by = { zeno: "Zeno", mark: "*Zeno", owner: "@octocat" };
  expect([signatureLine("", by, false), signatureLine("", by, true), signatureLine("By {zeno}", by, false)]).toEqual(["Done by *Zeno, @octocat's AI team", "由 @octocat 的 AI 团队 *Zeno 完成", "By Zeno"]);
  expect(cleanSignature(undefined)).toBe("");
});
