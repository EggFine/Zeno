// What the owner replies while an AI account waits to be signed in: a question or a remark leaves the sign-in open.
import { expect, onTestFinished, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loginReply, maybeCode } from "../../src/state/answers";
import { type Account, pendingLoginIds, startLogin } from "../src/accounts";
import { handleReplies } from "../src/cli";
import { HOME_DIR, P } from "../src/core";
import * as notifications from "../src/notify";
import { ackInbound, appendEvent, handleOwnerMessage, pendingInbound, recentChat, setOwnerTask } from "../src/server";

const CODE = "4f8Kq-example_Code91#xYz-state-22";

test("a code, done and cancel are told from words", () => {
  for (const code of [CODE, "abc#def", "4/0Ab_example", `\`${CODE}\``]) expect([code, loginReply(code)]).toEqual([code, { code: code.replaceAll("`", "") }]);
  for (const t of [`here it is: ${CODE}`, `授权码：${CODE}`, `code: ${CODE}`, `code=${CODE}`, `**${CODE}**`, `码是${CODE}`, `${CODE} thanks`, `${CODE}&scope=email`]) expect([t, loginReply(t)]).toEqual([t, { code: CODE }]);
  const link = "https://login.example.com/callback?state=abc1&code=4%2F0Ab_example-Code91xYz22&scope=email";
  for (const t of [link, `this page: ${link}`]) expect([t, loginReply(t)]).toEqual([t, { code: "4/0Ab_example-Code91xYz22" }]);
  for (const t of ["done", "Done.", "登录好了", "已登录。", "登录成功", "done, thanks", "it's done"]) expect([t, loginReply(t)]).toEqual([t, "done"]);
  for (const t of ["cancel", "Skip it", "取消", "算了。", "取消登录", "cancel login", "cancel the sign-in"]) expect([t, loginReply(t)]).toEqual([t, "cancel"]);
  for (const name of ["some-model-4-5-20990101", "Example/some-project-v2-backend", "fix-messages-branch-number-6"]) expect([name, loginReply(`is it for ${name}?`), maybeCode(name)]).toEqual([name, undefined, true]);
  for (const t of ["why again?", "为什么又要登录？", "which account is this", "later", "", "done with what?", "cancel the other task", "T-0012", "https://example.com/page1", "is 2027 the right year?", "unfortunately", "code123?", "https://login.example.com/start?code=true&client_id=a1", "backend/src/accounts2.ts-and.ts", `${CODE.slice(0, 20)} ${CODE.slice(20)}`, `${CODE} or ${CODE}x`])
    expect([t, loginReply(t)]).toEqual([t, undefined]);
});

test("what may be a code is told from a question", () => {
  for (const t of [`${CODE} or ${CODE}x`, `${CODE.slice(0, 20)}\n${CODE.slice(20)}`, `${CODE.slice(0, 12)} ${CODE.slice(12, 24)} ${CODE.slice(24)}`]) expect([t, maybeCode(t)]).toEqual([t, true]);
  for (const t of ["why does it ask again?", "为什么又要登录？", "which account is this", "is 2027 the right year?", ""]) expect([t, maybeCode(t)]).toEqual([t, false]);
});

/** A sign-in that waits for its code, with what is typed into it. */
async function waiting(name: string, cli: "claude" | "codex" = "claude") {
  const home = join(HOME_DIR, "accounts"), state = join(home, "state.json");
  mkdirSync(home, { recursive: true }); mkdirSync(P("journal"), { recursive: true });
  const account: Account = { cli, name, dir: mkdtempSync(join(home, `${name}-`)), auth: "oauth" }, cfg = { accounts: [account] };
  const typed: string[] = [], said: string[] = [];
  let end = (_: number) => {}, killed = false;
  const spies = [
    spyOn(notifications, "notify").mockImplementation(async (text) => { said.push(text); return []; }),
    spyOn(Bun, "spawn").mockImplementation((() => {
      const exited = new Promise<number>((r) => { end = r; }), out = (text: string) => new ReadableStream({ start: (c) => { if (text) c.enqueue(new TextEncoder().encode(text)); } });
      return { stdout: out("Open https://login.example.com/start and enter the code ABCD-12345\n"), stderr: out(""), stdin: { write: (s: string) => void typed.push(s), flush() {} }, exited, kill: () => { killed = true; end(143); } };
    }) as any),
  ];
  writeFileSync(state, JSON.stringify({ seq: 0, accounts: { [`${cli}-${name}`]: { needs_login: true, cred: 1 } } }));
  await startLogin(account, cfg);
  const id = [...pendingLoginIds()].at(-1)!;
  onTestFinished(async () => { end(0); await Bun.sleep(5); for (const s of spies) s.mockRestore(); setOwnerTask(null as any); ackInbound(pendingInbound().length); rmSync(state, { force: true }); });
  await Bun.sleep(5);
  said.length = 0; // the link
  return { id, typed, said, account, open: () => pendingLoginIds().has(id), killed: () => killed, needsLogin: () => JSON.parse(readFileSync(state, "utf8")).accounts[`${cli}-${name}`].needs_login };
}

test("a question about a sign-in goes to the chat and leaves it open; the code then goes in", async () => {
  const w = await waiting("desk"), heard: string[] = [];
  setOwnerTask(async (text) => { heard.push(text); });
  await handleOwnerMessage(`${w.id} why does it ask again?`);
  await handleOwnerMessage("which account is this", w.id);
  await handleReplies({}, "pc");
  expect(heard).toEqual([`${w.id} why does it ask again?`, `${w.id} which account is this`]);
  expect([w.typed, w.open()]).toEqual([[], true]);
  await handleOwnerMessage(`${w.id} ${CODE}`);
  await handleReplies({}, "pc");
  expect(w.typed).toEqual([CODE]);
  expect(heard).toHaveLength(2);
});

test("a code in any form reaches neither the chat nor the journal; an unclear one is asked for again", async () => {
  const w = await waiting("shelf"), heard: string[] = [];
  setOwnerTask(async (text) => { heard.push(text); });
  await handleOwnerMessage(`${CODE.slice(0, 20)} ${CODE.slice(20)}`, w.id); await handleReplies({}, "pc");
  expect([w.typed, w.said.length, w.open()]).toEqual([[], 1, true]);
  await handleOwnerMessage(`授权码：${CODE}`, w.id); await handleReplies({}, "pc");
  await handleOwnerMessage(`https://login.example.com/callback?code=4f8Kq-example_Code91&state=xYz-22`, w.id); await handleReplies({}, "pc");
  expect(w.typed.filter((t) => t !== "\r")).toEqual([CODE, "4f8Kq-example_Code91#xYz-22"]);
  expect(heard).toEqual([]);
});

test("a picture with a question is no code, and its path is not typed in; with a code, the code is", async () => {
  const w = await waiting("frame"), heard: string[] = [], picture = { paths: ["/media/0123456789abcdef0123456789abcdef.png"], fetch: async () => new Uint8Array([1, 2, 3]) };
  setOwnerTask(async (text) => { heard.push(text); });
  await handleOwnerMessage("is this the page?", w.id, false, { ...picture, key: "m1" }); await handleReplies({}, "pc");
  await handleOwnerMessage("", w.id, false, { ...picture, key: "m2" }); await handleReplies({}, "pc");
  expect([w.typed, w.said, heard.length, w.open()]).toEqual([[], [], 2, true]);
  await handleOwnerMessage(CODE, w.id, false, { ...picture, key: "m3" }); await handleReplies({}, "pc");
  expect([w.typed, heard.length]).toEqual([[CODE], 2]);
});

test("a code from Slack is typed once, whatever is said after it", async () => {
  const w = await waiting("porch"), slack = spyOn(notifications, "pollReplies");
  onTestFinished(() => slack.mockRestore());
  slack.mockResolvedValue([{ id: w.id, answer: CODE, source: "slack" }]);
  await handleReplies({}, "pc"); await handleOwnerMessage(`${w.id} done`); await handleReplies({}, "pc"); await handleReplies({}, "pc");
  expect(w.typed.filter((t) => t === CODE)).toHaveLength(1);
});

test("words from Slack are not typed in either, and are answered once, however often they are handed over", async () => {
  const w = await waiting("lamp");
  const slack = spyOn(notifications, "pollReplies");
  onTestFinished(() => slack.mockRestore());
  slack.mockResolvedValue([{ id: w.id, answer: "hm, what is this?", source: "slack" }]);
  for (let i = 0; i < 3; i++) await handleReplies({}, "pc");
  expect([w.typed, w.open(), w.said.length]).toEqual([[], true, 1]);
  expect(w.said[0]).toContain(w.id);
  slack.mockResolvedValue([{ id: w.id, answer: CODE, source: "slack" }]);
  for (let i = 0; i < 3; i++) await handleReplies({}, "pc");
  expect(w.typed.filter((t) => t === CODE)).toHaveLength(1);
});

test("cancel ends the sign-in; done does when the account is signed in by now", async () => {
  const cancelled = await waiting("one");
  await handleOwnerMessage(`${cancelled.id} cancel`);
  await handleReplies({}, "pc"); await Bun.sleep(5);
  expect([cancelled.killed(), cancelled.open(), cancelled.typed, cancelled.needsLogin()]).toEqual([true, false, [], true]);
  expect(cancelled.said).toEqual([]); // not told that it failed
  const early = await waiting("two");
  await handleOwnerMessage(`${early.id} done`);
  await handleReplies({}, "pc");
  expect([early.open(), early.typed, early.said.length]).toEqual([true, [], 1]); // the page's code is still missing
  writeFileSync(join(early.account.dir, ".credentials.json"), "{}"); // signed in on the computer itself
  await handleOwnerMessage(`${early.id} done.`);
  await handleReplies({}, "pc"); await Bun.sleep(5);
  expect([early.killed(), early.open(), early.needsLogin(), early.said.length]).toEqual([true, false, false, 1]);
});

test("a sign-in by device code takes nothing from a reply", async () => {
  const w = await waiting("phone", "codex");
  await handleOwnerMessage(`${w.id} ABCD-12345`);
  await handleReplies({}, "pc");
  expect([w.typed, w.open(), w.said.length]).toEqual([[], true, 1]);
});

test("a code that was pasted before is not in what the chat reads of the conversation", () => {
  const say = (text: string, ref?: string) => appendEvent({ from: "owner", kind: "owner", text, channel: "sign-in", ...(ref ? { ref } : {}) });
  say(`L-0001 ${CODE}`); say(CODE, "L-0001"); say(`${CODE.slice(0, 20)} ${CODE.slice(20)}`, "L-0001"); say("L-0001 which account is this?"); say("how is the build?");
  expect(recentChat("how is the build?", { channel: "sign-in" }).map((l) => l.slice(8))).toEqual(["owner: L-0001 which account is this?"]);
});
