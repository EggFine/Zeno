// An option of a card is "A: short name — what happens". The name is what a notification's button shows, whole or not at all;
// what the answer means is still read from the whole option.
import { expect, mock, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { chosenOptions, pickedLabels } from "../src/decisions";
import { fixedPrompt } from "../src/runner";
import { L, loadConfig, P } from "../src/core";
import { cardFor } from "../src/supervisor";
import { BUTTON, columns, nameOf, optionButtons, splitOption, unmarked } from "../../src/state/options";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

test("an option is its letter, its name and the rest", () => {
  expect(splitOption("A: 合并，不发版 — 合并 #12 到 main — 分支留着")).toEqual({ letter: "A", name: "合并，不发版", rest: "合并 #12 到 main — 分支留着" });
  expect(splitOption("B. Merge only — no release")).toEqual({ letter: "B", name: "Merge only", rest: "no release" });
  expect(splitOption("2：先等等——下周再看")).toEqual({ letter: "2", name: "先等等", rest: "下周再看" });
  expect(splitOption("A: 发布 1.2.0 — 3 个修复")).toMatchObject({ name: "发布 1.2.0", rest: "3 个修复" });
});

test("an option without a name keeps every word, as it was", () => {
  const long = "把网站搬到新的服务器，同时换掉旧的证书和域名解析 — 大约两天";
  for (const words of ["合并", "做第 1—5 项", "Merge the re-run fix", long, "— 全部", "合并 —"]) expect(nameOf(words)).toEqual({ name: "", rest: words });
  expect(splitOption("做第 1—5 项 — 各开一个 PR")).toEqual({ letter: "", name: "做第 1—5 项", rest: "各开一个 PR" });
  expect([unmarked("合并，不发版（推荐）"), unmarked("Merge (recommended)"), unmarked("（推荐）")]).toEqual(["合并，不发版", "Merge", "（推荐）"]);
});

test("a button is a whole name; if one does not fit or two read the same there are none", () => {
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
  expect((await shown({ ...p, options })).buttons).toEqual(["打开"]); // whatever a Worker sends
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
  for (const cause of ["platform:os:macos", "slow:box"]) expect(optionButtons(cardFor(cause, [{ id: "T-1", title: "x", reasons: ["r"] }]).options).length).toBe(3);
});
