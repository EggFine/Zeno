/** After the owner writes on a task: that it is being handled, for how long, and that nothing came of it, with one press to send it again. */
import { expect, open, test } from "nsh/test";

const URL = "http://hub.test:8787", ASK = "不降低质量的情况下，时间还能缩短吗";
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const WIDE = { width: 1280, height: 860, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;
type App = Awaited<ReturnType<typeof open>>;
const shot = async (app: App, name: string) => { if (process.env.ZENO_SHOT) { await app.wait(400); await app.screenshot(`${process.env.ZENO_SHOT}/${name}.png`); } };
type Said = { text?: string; reply_to?: string; thread?: boolean; act?: boolean };
/** T-0005 waits on a card, and the owner asked about it `age` seconds ago. */
async function page(age: number, o: { size?: typeof WIDE | typeof PHONE; more?: object[]; ask?: object; posted?: Said[] } = {}) {
  const task = { id: "T-0005", title: "界面体检与动效计划书", agent: "lead", state: "blocked", created: ago(7200), updated: ago(1500), decision: "D-0062" };
  const size = o.size ?? WIDE;
  const app = await open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": "zh" }, colorScheme: "light", ...size,
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [task], hosts: [] } },
      [`GET ${URL}/api/settings`]: { status: 500 }, [`GET ${URL}/api/prs`]: { body: { items: [], repos: [], updatedAt: ago(60), ops: [] } },
      [`GET ${URL}/api/tasks?*`]: { body: { tasks: [task], total: 1 } },
      [`POST ${URL}/api/messages`]: ({ body }: { body: string }) => { const said = JSON.parse(body) as Said; o.posted?.push(said); return { body: { id: `sent-${o.posted?.length}`, ts: new Date().toISOString(), from: "owner", kind: "owner", text: said.text, ref: said.reply_to, thread: true } }; },
      [`GET ${URL}/api/tasks/get?*`]: { body: { ...task, request: "看看界面有没有不统一的地方，出一个计划书", runs: [], decisions: [], events: [
        { id: "r", ts: ago(age + 1200), from: "lead@studio", kind: "notice", ref: "T-0005", thread: true, text: "计划书写好了，共 42 条，分五批。" },
        { id: "q", ts: ago(age), from: "owner", kind: "owner", ref: "T-0005", thread: true, text: ASK, ...o.ask }, ...(o.more ?? [])] } },
    },
  } as never);
  for (const x of ["id:page-tasks-open", size === WIDE ? "text:界面体检与动效计划书" : "id:tab-page-2 >> text:界面体检与动效计划书"]) { await app.waitFor(x); await app.press(x); }
  await app.waitFor("text:计划书写好了，共 42 条，分五批。");
  return app;
}
const failure = { id: "f", ts: ago(600), from: "hub", kind: "notice", assistant: true, failed: true, re: "q", ref: "T-0005", thread: true, text: "处理这条消息时出了错，可能没有生效，请再发一次。" };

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

  test(`${name}: with no answer in time it says so, and one press asks again`, async () => {
    const posted: Said[] = [], app = await page(720, { size, posted });
    await app.waitFor("text:这条没有等到回复。");
    expect(app.count("id:thinking-dots")).toBe(0);
    await shot(app, `${name}-2-no-answer`);
    await app.press("id:unanswered-retry");
    await app.waitFor("id:thinking-dots");
    expect(app.count("id:unanswered")).toBe(0);
    await app.waitUntil(() => posted.length === 1);
    expect(posted[0]).toMatchObject({ text: ASK, reply_to: "T-0005", thread: true });
  });

  test(`${name}: a message the hub could not handle says so at once, with the same way out`, async () => {
    const app = await page(720, { size, more: [failure] });
    await app.waitFor("id:unanswered-retry");
    await app.waitFor(`text:${failure.text}`);
    expect(app.count("text:这条没有等到回复。")).toBe(0); // said once
    await shot(app, `${name}-3-failed`);
  });
}

test("what came with files is sent again by the owner, and an answer leaves nothing to send", async () => {
  const files = await page(720, { ask: { attachments: ["/media/1731000000000-plan.pdf"] } });
  await files.waitFor("text:这条没有等到回复，请再发一次。");
  expect(files.count("id:unanswered-retry")).toBe(0);
  const answered = await page(720, { more: [{ ...failure, failed: undefined, text: "能，大约 3 小时。" }] });
  await answered.waitFor("text:能，大约 3 小时。");
  expect(answered.count("id:unanswered")).toBe(0);
});
