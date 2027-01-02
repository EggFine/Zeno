/** The main chat shows that an answer is coming from the moment a message is sent until it is there, and only where one is to come. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787", ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const WIDE = { width: 1200, height: 820, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;
type App = Awaited<ReturnType<typeof open>>;
const shot = async (app: App, name: string) => { if (process.env.ZENO_SHOT) { await app.wait(400); await app.screenshot(`${process.env.ZENO_SHOT}/chat-${name}.png`); } };
const report = { id: "r", ts: ago(900), from: "dev@studio", kind: "notice", ref: "T-0005", text: "链接检查做完了，坏链接都已修好。" };
async function chat(size: typeof WIDE | typeof PHONE, feed: object[] = [], o: { refuse?: boolean; posted?: string[] } = {}) {
  const events = [report, ...feed];
  const app = await open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": "zh" }, colorScheme: "light", ...size,
    network: {
      [`GET ${URL}/api/feed`]: { body: { events } }, [`GET ${URL}/api/feed?*`]: { body: { events } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
      [`GET ${URL}/api/settings`]: { status: 500 }, [`GET ${URL}/api/prs`]: { body: { items: [], repos: [], updatedAt: ago(60), ops: [] } },
      [`POST ${URL}/api/messages`]: ({ body }: { body: string }) => { const m = JSON.parse(body) as { text: string; client_id: string }; o.posted?.push(m.text); return o.refuse ? { status: 500, body: {} } : { body: { id: "sent", ts: new Date().toISOString(), from: "owner", kind: "owner", text: m.text, client_id: m.client_id } }; },
    },
  } as never);
  if (size === PHONE) { await app.waitFor("text:会话"); await app.press("text:会话"); } // a phone opens on Today
  await app.waitFor(`text:${report.text}`);
  return app;
}
const say = async (app: App, text: string, shown = text) => { await app.type("id:composer", text); await app.press("id:send"); await app.waitFor(`id:timeline >> text:${shown}`); };
const dots = (app: App) => app.count("id:timeline >> id:thinking-dots");

for (const [name, size] of [["wide", WIDE], ["phone", PHONE]] as const) {
  test(`${name}: the dots stand below the message at once and stay once the hub has it; taken back, they go with it`, async () => {
    const posted: string[] = [], app = await chat(size, [], { posted });
    await shot(app, `${name}-0-before`);
    await say(app, "发版说明写到哪一步了？");
    expect([dots(app), posted.length]).toEqual([1, 0]); // the hub does not have it yet
    const message = app.layout("text:发版说明写到哪一步了？")!, row = app.layout("id:thinking-dots")!, end = app.layout("id:composer")!;
    expect(row.y).toBeGreaterThan(message.y + message.height);
    expect(row.y + row.height).toBeLessThanOrEqual(end.y);
    await shot(app, `${name}-1-thinking`);
    await app.press("id:recall-send");
    expect(dots(app)).toBe(0);
    await app.press("id:send"); // its words are back in the box
    expect(dots(app)).toBe(1);
    await app.waitUntil(() => posted.length === 1, { timeout: 10_000 });
    await app.wait(300);
    expect(dots(app)).toBe(1);
  });

  test(`${name}: not for a message that could not be sent, a card's answer or a bare ok`, async () => {
    const app = await chat(size, [], { refuse: true });
    await say(app, "好的");
    expect(dots(app)).toBe(0);
    await say(app, "D-0001 A", "选 A");
    expect(dots(app)).toBe(0);
    await say(app, "这句发不出去");
    expect(dots(app)).toBe(1);
    await app.waitUntil(() => dots(app) === 0, { timeout: 10_000 });
    await app.waitFor("label:重试发送");
  });

  test(`${name}: opened while an answer is being worked on, it says so, and for how long`, async () => {
    const q = { id: "q", ts: ago(30), from: "owner", kind: "owner", text: "这个方案要多久？" };
    const waiting = await chat(size, [q, { ...report, id: "r2", ts: ago(5), text: "另一件事也做完了。" }]);
    await waiting.waitFor("id:thinking-dots");
    expect(waiting.texts("id:waited").join("")).toMatch(/^还在处理，已等 3\d 秒$/);
    expect(waiting.layout("id:thinking-dots")!.y).toBeGreaterThan(waiting.layout("text:另一件事也做完了。")!.y); // at the end, whatever else came
    await shot(waiting, `${name}-2-waiting`);
    const answered = await chat(size, [q, { id: "a", ts: ago(20), from: "hub", kind: "system", assistant: true, answers: "q", text: "大约一天。" }]);
    await answered.waitFor("text:大约一天。");
    expect(dots(answered)).toBe(0);
    expect(dots(await chat(size, [{ ...q, ts: ago(400) }]))).toBe(0); // not for ever
  });
}

test("in the demo the dots give way to the answer, for a word and for work", async () => {
  const app = await open("../App.tsx", { network: {}, storage: { "hub.lang": "zh" }, ...PHONE } as never);
  await app.waitFor("id:try-demo");
  await app.press("id:try-demo");
  await app.waitFor("text:会话");
  await app.press("text:会话");
  await app.waitFor("id:composer");
  for (const [text, answer] of [["你好", "text:/这是 Zeno 演示/"], ["检查一下网站有没有死链", "id:timeline >> text:/检查一下网站有没有死链/"]] as const) {
    await say(app, text);
    expect(dots(app)).toBe(1);
    await app.waitUntil(() => dots(app) === 0, { timeout: 15_000 });
    expect(app.shows(answer)).toBe(true);
  }
});
