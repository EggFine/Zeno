/** After the owner writes on a task: that it is being handled, for how long, and that nothing came of it, with one press to send it again when it could not be handled. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787", ASK = "第二步为什么要放在最后";
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const WIDE = { width: 1280, height: 860, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;
type App = Awaited<ReturnType<typeof open>>;
const shot = async (app: App, name: string) => { if (process.env.ZENO_SHOT) { await app.wait(400); await app.screenshot(`${process.env.ZENO_SHOT}/${name}.png`); } };
type Said = { text?: string; reply_to?: string; thread?: boolean; act?: boolean };
/** T-0005 waits on a card, and the owner asked about it `age` seconds ago. */
async function page(age: number, o: { size?: typeof WIDE | typeof PHONE; more?: object[]; ask?: object; posted?: Said[]; feed?: object[]; hub?: object; refuse?: boolean } = {}) {
  const task = { id: "T-0005", title: "整理示例文档", agent: "lead", state: "blocked", created: ago(7200), updated: ago(1500), decision: "D-0001" };
  const size = o.size ?? WIDE;
  const app = await open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": "zh" }, colorScheme: "light", ...size,
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: o.feed ?? [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: o.feed ?? [] } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [task], hosts: [], hub: o.hub } },
      [`GET ${URL}/api/settings`]: { status: 500 }, [`GET ${URL}/api/prs`]: { body: { items: [], repos: [], updatedAt: ago(60), ops: [] } },
      [`GET ${URL}/api/tasks?*`]: { body: { tasks: [task], total: 1 } },
      [`POST ${URL}/api/messages`]: ({ body }: { body: string }) => { const said = JSON.parse(body) as Said; o.posted?.push(said); if (o.refuse) return { status: 500, body: {} }; return { body: { id: `sent-${o.posted?.length}`, ts: new Date().toISOString(), from: "owner", kind: "owner", text: said.text, ref: said.reply_to, thread: true } }; },
      [`GET ${URL}/api/tasks/get?*`]: { body: { ...task, request: "把示例文档重新整理一遍", runs: [], decisions: [], events: [
        { id: "r", ts: ago(age + 1200), from: "lead@studio", kind: "notice", ref: "T-0005", thread: true, text: "整理方案写好了，分三步。" },
        { id: "q", ts: ago(age), from: "owner", kind: "owner", ref: "T-0005", thread: true, text: ASK, ...o.ask }, ...(o.more ?? [])] } },
    },
  } as never);
  for (const x of ["id:page-tasks-open", size === WIDE ? "text:整理示例文档" : "id:tab-page-2 >> text:整理示例文档"]) { await app.waitFor(x); await app.press(x); }
  await app.waitFor("text:整理方案写好了，分三步。");
  return app;
}
const failure = { id: "f", ts: ago(600), from: "hub", kind: "notice", assistant: true, failed: true, re: "q", ref: "T-0005", thread: true, text: "处理这条消息时出了错，可能没有生效。需要的话请再发一次。" };

for (const [name, size] of [["wide", WIDE], ["phone", PHONE]] as const) {
  test(`${name}: an answer that takes longer says for how long, a quick one only shows that it is coming`, async () => {
    const quick = await page(1, { size });
    await quick.waitFor("id:thinking-dots");
    expect(quick.count("id:waited")).toBe(0);
    const slow = await page(42, { size });
    await slow.waitFor("id:thinking-dots");
    expect(slow.texts("id:waited").join("")).toMatch(/^还在处理，已等 4\d 秒$/);
    await shot(slow, `${name}-1-waiting`);
  });

  test(`${name}: with no answer after five minutes it says that, and that it may still come`, async () => {
    const app = await page(720, { size });
    await app.waitFor("text:过了 5 分钟还没有回复，可能还在排队。");
    expect([app.count("id:thinking-dots"), app.count("id:send-again")]).toEqual([0, 0]); // it may still be handled: no second copy
    await shot(app, `${name}-2-no-answer`);
  });

  test(`${name}: a message the hub could not handle says so at once, and one press sends it again`, async () => {
    const posted: Said[] = [], app = await page(720, { size, posted, more: [failure] });
    await app.waitFor("id:send-again");
    await app.waitFor(`text:${failure.text}`);
    expect(app.count("id:unanswered")).toBe(0); // said once
    await shot(app, `${name}-3-failed`);
    await app.type("id:task-composer", "另外");
    await app.press("id:send-again");
    await app.waitFor("id:thinking-dots");
    expect(app.count("id:send-again")).toBe(0);
    await app.waitUntil(() => posted.length === 1);
    expect(posted[0]).toMatchObject({ text: ASK, reply_to: "T-0005", thread: true });
    expect(app.value("id:task-composer")).toBe("另外"); // what was being written stays
  });
}

test("sending it again can fail too: the box keeps what is in it, and the button stays", async () => {
  const posted: Said[] = [], app = await page(720, { posted, refuse: true, more: [failure] });
  await app.waitFor("id:send-again");
  await app.type("id:task-composer", "另外");
  await app.press("id:send-again");
  await app.waitFor("text:/发送失败/");
  await app.waitFor("id:send-again");
  expect(app.value("id:task-composer")).toBe("另外");
});

test("while every machine is offline it says that instead of counting", async () => {
  const text = "收到。团队的电脑暂时都不在线，上线后会马上处理。";
  const feed = [{ id: "h", ts: ago(59), from: "hub", kind: "system", ref: "q", text }];
  // the last state the app was told can still say "online": a machine that goes to sleep is given up later, without a word to the app
  const app = await page(60, { feed, hub: { online: true, seen: Date.now() - 600_000 } });
  await app.waitFor(`id:unanswered`);
  expect(app.texts("id:unanswered").join("")).toBe(text);
  expect(app.count("id:thinking-dots")).toBe(0);
  const back = await page(60, { feed, hub: { online: true, seen: Date.now() } });
  await back.waitFor("id:thinking-dots");
  expect(back.count("id:unanswered")).toBe(0);
});

test("files and an agreed step have no button: only the owner attaches files again, and the step may have got through", async () => {
  for (const ask of [{ attachments: ["/media/1731000000000-plan.pdf"] }, { act: true }]) {
    const app = await page(720, { ask, more: [failure] });
    await app.waitFor(`text:${failure.text}`);
    expect(app.count("id:send-again")).toBe(0);
  }
  const answered = await page(720, { more: [{ ...failure, failed: undefined, text: "因为它要用到前两步的结果。" }] });
  await answered.waitFor("text:因为它要用到前两步的结果。");
  expect(answered.count("id:unanswered")).toBe(0);
});
