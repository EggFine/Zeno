// An option of a card is "A: short name — what happens". The name is what a notification's button shows, whole or not at all;
// what the answer means is still read from the whole option.
import { expect, mock, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { chosenOptions, pickedLabels } from "../src/decisions";
import { fixedPrompt } from "../src/runner";
import { L, loadConfig, P } from "../src/core";
import { cardFor } from "../src/supervisor";
import { BUTTON, columns, nameOf, optionButtons, splitOption, tellsAll, unmarked } from "../../src/state/options";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

test("an option is its letter, its name and the rest", () => {
  expect(splitOption("A: 合并，不发版 — 合并 #12 到 main — 分支留着")).toEqual({ letter: "A", name: "合并，不发版", rest: "合并 #12 到 main — 分支留着" });
  expect(splitOption("B. Merge only - no release")).toEqual({ letter: "B", name: "Merge only", rest: "no release" });
  expect(splitOption("2：先等等——下周再看")).toEqual({ letter: "2", name: "先等等", rest: "下周再看" });
});

test("an option without a name keeps every word, as it was", () => {
  const long = "把网站搬到新的服务器，同时换掉旧的证书和域名解析 — 大约两天";
  for (const words of ["合并", "做第 1—5 项", "Merge the re-run fix", long, "— 全部", "合并 —"]) expect(nameOf(words)).toEqual({ name: "", rest: words });
  expect(splitOption("做第 1—5 项 — 各开一个 PR")).toEqual({ letter: "", name: "做第 1—5 项", rest: "各开一个 PR" });
  expect([unmarked("合并，不发版（推荐）"), unmarked("Merge (recommended)"), unmarked("（推荐）")]).toEqual(["合并，不发版", "Merge", "（推荐）"]);
});

test("a range, a shell's -- and a dash in a link are no separators", () => {
  for (const words of ["Wait 3 - 5 days", "3 – 5 days", "1 — 5", "Pay $5—$10 a month", "Cut 5%—10% of it", "预算 ¥50—¥100", "等 5 分钟—1 小时", "等 5 分钟 — 1 小时", "周一—周五", "等周一 — 周五", "三 — 五天",
    "合并 #12 — #15", "Plan A — C", "每月 ¥50 — ¥100 左右", "run git checkout -- file", "看 https://x.test/a——b", "先等等（周一 — 换人之后）", "Mon – Fri"]) expect(nameOf(words)).toEqual({ name: "", rest: words });
  expect(nameOf("Wait 3 - 5 days — then ask again")).toEqual({ name: "Wait 3 - 5 days", rest: "then ask again" });
  for (const [name, rest] of [["做前 3 项", "约 2 小时"], ["合并 #12", "两个修复一起进"], ["发布 1.2.0", "3 个修复"], ["Plan B", "a second reviewer reads it"], ["Keep iOS 18", "no 3D icons"]])
    expect(nameOf(`${name} — ${rest}`)).toEqual({ name: name!, rest: rest! }); // a figure at the end of a name is no range
  expect(nameOf("git checkout -- file — restores it")).toEqual({ name: "git checkout -- file", rest: "restores it" });
  expect(optionButtons(["A: Wait 3 - 5 days", "B: Now"])).toEqual([]); // no "A: Wait 3"
  for (const words of ["等 3 - 5 个工作日", "Wait 3 - 5 working days", "保留 7 — 14 天日志", "Keep 3 - 5 recent backups", "等 1.5 - 2 个工作日"]) expect(nameOf(words)).toEqual({ name: "", rest: words }); // whatever the unit
});

test("no button leaves out what cannot be taken back or costs money", () => {
  for (const [name, rest] of [["合并", "合并 #12，并发布 1.2.0"], ["合并", "不改代码就发版"], ["合并", "合并后删除分支"], ["先等等", "把 #12 关闭"], ["升级", "每月 20 美元"], ["同意", "合并 #12"], ["清一遍", "做完收不回来"],
    ["Yes", "merge, then publish"], ["Merge", "merge it and delete the branch"], ["Go on", "force-push the branch"], ["Upgrade", "$20 a month"], ["Later", "close #12"], ["Clean up", "it cannot be undone"]]) {
    expect([name, tellsAll(name!, rest!)]).toEqual([name, false]);
    expect(optionButtons([`A: ${name} — ${rest}`, "B: 不做"])).toEqual([]);
  }
  for (const rest of ["每月二十美元", "每年 2 万元", "20 dollars a month", "上架应用商店", "把仓库设为公开", "upload to the store", "make the repository public", "tag v1.2.0", "卸载旧版", "回退到上一版", "uninstall the old app", "destroy the old server", "rewrite history",
    "分别合并两个 PR，分别删除分支", "不能不删除旧分支", "特别删除缓存"]) for (const name of ["关闭", "先不动"]) expect([rest, tellsAll(name, rest)]).toEqual([rest, false]);
  for (const [name, rest] of [["合并，不发版", "合并 #12；不发布，也不删除分支"], ["合并并发版", "合并后发布 1.2.0，收不回来"], ["合并，删分支", "合并 #12 并删除分支"], ["先不合并", "PR 留着，下周再看"], ["合并", "合并 #12，随时可以撤回"],
    ["Merge only", "merge #12, no new release, without deleting the branch"], ["Merge, publish", "merge #12 and release 1.2.0; it cannot be taken back"]]) expect([name, tellsAll(name!, rest!)]).toEqual([name, true]);
});

test("a name says an act or a clear no; a bare yes never gets a button", () => {
  for (const name of ["同意", "照做", "两个都做", "别的方案", "Go on", "Upgrade", "Yes"]) expect([name, optionButtons([`A: ${name}`, "B: 先不合并"])]).toEqual([name, []]);
  for (const name of ["合并", "分别合并", "关闭 #12", "先不合并", "都先不合并", "暂不", "以后再说", "保留", "Not yet", "Later", "Keep it", "No release", "Skip it"]) expect([name, optionButtons([`A: ${name}`])]).toEqual([name, [`A: ${name}`]]);
});

test("a clear no hides nothing either, and where an act is only spoken of there is no button to be safe", () => {
  for (const [name, rest] of [["先不发版", "合并 #12 后再看"], ["先不合并", "关闭 PR 后再说"], ["先不合并", "删除旧分支后再看"], ["先等等", "等 CI 通过自动合并"], ["先等等", "等检查通过直接发布"], ["先不发版", "下次发布时删除旧接口"], ["先不合并", "回复作者后再看"],
    ["先不合并", "并关闭这个 PR"], ["先不合并", "等作者回复后再看"], ["Not yet", "and close the PR"], ["Later", "after the next release"], ["Keep it", "$5 a month"]]) expect([rest, tellsAll(name!, rest!)]).toEqual([rest!, false]);
  for (const [name, rest] of [["先不合并", "PR 留着，下周再看"], ["Not yet", "no release, nothing changes"], ["Later", "ask again on Monday"]]) expect([rest, tellsAll(name!, rest!)]).toEqual([rest!, true]);
  // a no which means yes
  for (const name of ["不反对", "不等了", "不用等", "别等了", "No objection", "No problem", "Don't wait"]) expect([name, optionButtons([`A: ${name}`, "B: 先不合并"])]).toEqual([name, []]);
});

test("a contrived option takes no time", () => {
  const at = performance.now();
  for (const o of ["—".repeat(32_000), " — ".repeat(20_000), " ".repeat(32_000) + "x", "A: " + "不".repeat(32_000), "A: 先不 — " + " 1 - 2".repeat(300)]) { nameOf(o); splitOption(o); optionButtons([o, "B: 等"]); }
  expect(performance.now() - at).toBeLessThan(300);
});

test("a message to somebody is never sent from a notification: its words are on the card only", () => {
  for (const o of ["由 Zeno 发送 — 好的，周五见", "同意 — 回复：好的，周五见", "Zeno sends it — Thanks, will do", "Agree — reply that it is fine"]) expect(optionButtons([`A: ${o}`, "C: 不回复"])).toEqual([]);
  expect(payloadOf({ read_first: true, options: ["A: 同意 — 好的，周五见", "C: 不回复"] }).options).toEqual([]);
  expect(payloadOf({ options: ["A: 合并 — 好的，周五见", "C: 不回复"] }).options).toEqual(["A: 合并", "C: 不回复"]);
});

test("a menu's numbers and its all and none are buttons as before, where the title fits whole", async () => {
  const options = ["1 写测试", "2 修文档", "all", "none"], p = payloadOf({ kind: "menu", options });
  expect(p.options).toEqual(["1: 写测试", "2: 修文档", "all"]);
  expect(await shown(p)).toEqual({ buttons: ["1: 写测试", "2: 修文档", "打开"], sent: [{ ref: "D-0001", answer: "1" }] });
  expect(optionButtons(["3 天后再说", "B: 现在"])).toEqual([]); // not a menu: no letter to answer with
});

test("a button is a whole name; if one does not fit or two read the same there are none", () => {
  expect(optionButtons(["A: 合并", "A: 等"])).toEqual([]); // one letter, two answers
  expect(optionButtons(["A: 合并，不发版（推荐） — 合并 #12，分支留着", "B: 先不合并 — 等下周", "C: 关闭"])).toEqual(["A: 合并，不发版", "B: 先不合并", "C: 关闭"]);
  expect(optionButtons(["A: 合并 https://github.com/acme/app/pull/12 — 进入发布", "B: 等"])).toEqual([]);
  expect(optionButtons(["A: 合并 — 不发版", "B: 合并 — 并且发版"])).toEqual([]);
  expect(optionButtons(["A: 合并", "B: 先把依赖升级到最新再合并进来"])).toEqual([]);
  expect(optionButtons(["合并 — 进入发布", "等 — 下周"])).toEqual([]); // no letter to answer with
  expect(optionButtons(["1. [lead] 整理网站死链 — 一小时", "2. [lead] 写周报 — 半小时"])).toEqual([]);
});

/** What the Worker puts on the notification of this card. */
const payloadOf = (ev: object) => Hub.prototype.notification.call({ get: () => undefined }, { from: "lead@box", kind: "decision", ref: "D-0001", text: "要合并吗？", ...ev })!.payload;
/** The buttons the service worker shows for a push, and what a press on the first one sends. */
async function shown(payload: object) {
  const on: Record<string, (e: any) => void> = {}, sent: any[] = [];
  let note: any;
  const self = { addEventListener: (k: string, f: any) => { on[k] = f; }, navigator: { language: "zh-CN" }, skipWaiting() {}, clients: {},
    registration: { scope: "https://zeno.test/", showNotification: async (title: string, o: any) => { note ??= { title, ...o }; }, getNotifications: async () => [] } };
  const indexedDB = { open() { const r: any = { result: { transaction: () => ({ objectStore: () => ({ get() { const g: any = { result: null }; queueMicrotask(() => g.onsuccess()); return g; } }) }) } }; queueMicrotask(() => r.onsuccess()); return r; } };
  new Function("self", "indexedDB", "fetch", "setTimeout", await Bun.file(new URL("../../src/web/sw.js", import.meta.url)).text())(self, indexedDB, async (_: string, r: any) => { sent.push(JSON.parse(r.body)); return { ok: true }; }, () => {});
  let done: Promise<unknown> = Promise.resolve();
  on.push!({ data: { json: () => payload }, waitUntil: (p: Promise<unknown>) => { done = p; } });
  await done;
  const first = note.actions[0];
  if (first.action !== "open") {
    on.notificationclick!({ action: first.action, notification: { data: note.data, close() {} }, waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
  }
  return { buttons: note.actions.map((a: any) => a.title), sent };
}

test("a notification offers whole names, and a press answers with the letter", async () => {
  const p = payloadOf({ options: ["A: 合并，不发版 — 合并 https://github.com/acme/app/pull/12，分支留着", "B: 先不合并 — 等下周再看", "C: 关闭 — 不做了"] });
  expect(p.options).toEqual(["A: 合并，不发版", "B: 先不合并", "C: 关闭"]);
  expect(await shown(p)).toEqual({ buttons: ["A: 合并，不发版", "B: 先不合并", "打开"], sent: [{ ref: "D-0001", answer: "A" }] });
});

test("a card whose options have no short names is opened, not answered from a cut text", async () => {
  const options = ["A: 合并 https://github.com/acme/app/pull/12，并删除它的分支", "B: 继续修改，等审查意见都处理完再看"];
  const p = payloadOf({ options });
  expect(p.options).toEqual([]);
  expect((await shown(p)).buttons).toEqual(["打开"]);
  const before = { ...p, options: options.map((o) => o.slice(0, 20)) }; // from a Worker before this one
  expect((await shown(before)).buttons).toEqual(["打开"]);
  expect((await shown({ ...p, options: ["A: 合并", "B: 等"] })).buttons).toEqual(["A: 合并", "B: 等", "打开"]);
});

test("the answer still stands for the whole option", () => {
  const options = "A: 合并并发版 — 合并 https://github.com/acme/app/pull/12，发布 1.2.0 | B: 先不合并 — 等下周";
  expect(pickedLabels(options, "A")).toEqual(["A"]);
  expect(chosenOptions(options, "A")).toContain("> A: 合并并发版 — 合并 https://github.com/acme/app/pull/12，发布 1.2.0");
});

test("agents are asked for names that fit, and the hub's own cards have them", () => {
  mkdirSync(P("agents"), { recursive: true });
  const prompt = fixedPrompt(loadConfig());
  expect(prompt).toContain(`at most ${BUTTON / 2} Chinese characters or ${BUTTON} letters`);
  expect(columns(L("Merge, publish", "合并并发版"))).toBeLessThanOrEqual(BUTTON);
  for (const cause of ["platform:os:macos", "slow:box"]) for (const o of cardFor(cause, [{ id: "T-1", title: "x", reasons: ["r"] }]).options) { const { name } = splitOption(o); expect(name && columns(name)).toBeLessThanOrEqual(BUTTON); expect(name).not.toBe(""); }
});
