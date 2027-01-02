import { describe, expect, test } from "nsh/test";
import { open } from "./open";

/** The app in the in-app demo, where Zeno answers after about 2.6 s. */
async function demo(o: { width?: number; height?: number; platform?: "macos" | "ios"; colorScheme?: "light" | "dark" } = {}) {
  const app = await open("../App.tsx", { network: {}, storage: { "hub.lang": "zh" }, width: 1200, height: 820, platform: "macos", ...o });
  await app.waitFor("id:try-demo");
  await app.press("id:try-demo");
  if (o.platform === "ios") await app.press("text:会话"); // a phone opens on Today
  await app.waitFor("id:composer");
  return app;
}
type App = Awaited<ReturnType<typeof demo>>;
const shot = async (app: App, name: string) => { if (process.env.ZENO_SHOT) { await app.wait(300); await app.screenshot(`${process.env.ZENO_SHOT}/discuss-${name}.png`); } };

describe("discussion", () => {
  for (const [name, o] of [["desktop-dark", { colorScheme: "dark" }], ["desktop-light", { colorScheme: "light" }], ["phone", { width: 390, height: 844, platform: "ios", colorScheme: "light" }]] as const)
    test(`a question in the main chat gets one answer there and goes on in its task (${name})`, async () => {
      const app = await demo(o);
      await app.type("id:composer", "缓存值得做吗？");
      await app.press("id:send");
      await app.waitFor("id:thinking-dots");
      await shot(app, `${name}-1-thinking`);
      await app.waitFor("text:/可以继续，风险不大/", { timeout: 10_000 });
      expect(app.shows("id:thinking-dots")).toBe(false);
      await shot(app, `${name}-2-answer`);

      await app.press("text:就这么做");
      await app.waitFor("id:act-hint");
      expect(app.value("id:task-composer")).toContain("缓存过期");
      await app.waitFor("text:缓存值得做吗？"); // what was asked in the main chat is in the task too
      await shot(app, `${name}-3-act`);
      await app.press("id:act-cancel");
      expect(app.value("id:task-composer")).toBe("");
      expect(app.shows("id:act-hint")).toBe(false);

      // in the task: dots, then the conclusion in the same place
      await app.type("id:task-composer", "那测试够吗？");
      await app.press("id:task-send");
      await app.waitFor("id:thinking-dots");
      await shot(app, `${name}-4-task-thinking`);
      await app.waitUntil(() => !app.shows("id:thinking-dots"), { timeout: 10_000 });
      await shot(app, `${name}-5-task-answer`);
    });

  for (const [name, o] of [["wide", {}], ["phone", { width: 390, height: 844, platform: "ios" }]] as const)
    test(`a question about a running task is answered while it goes on, an order is taken into the run (${name})`, async () => {
      const app = await demo({ colorScheme: "light", ...o });
      await app.press(name === "wide" ? "id:page-tasks-open" : "text:任务");
      await app.press(name === "wide" ? "text:每周依赖检查" : "id:tab-page-2 >> text:每周依赖检查"); // a phone keeps Today mounted beside it, which names it too
      await app.type("id:task-composer", "现在查到哪了，有风险吗？");
      await shot(app, `running-${name}-0-typed`);
      await app.press("id:task-send");
      await app.waitFor("id:thinking-dots");
      await shot(app, `running-${name}-1-thinking`);
      await app.waitFor("text:就这么做", { timeout: 10_000 });
      expect(app.texts()).toContain("进行中"); // it did not stop for that
      await shot(app, `running-${name}-2-answer`);
      await app.press("text:就这么做");
      await app.waitFor("id:act-hint");
      await shot(app, `running-${name}-3-act`);
      await app.press("id:act-cancel");
      await app.type("id:task-composer", "先不要动锁文件");
      await app.press("id:task-send");
      await app.waitFor("text:/这个任务里我会照这个来/", { timeout: 10_000 });
      expect(app.shows("text:就这么做")).toBe(false); // the owner said something else since
    });

  test("a PR's conversation answers in place, and an agreed step is sent as an order", async () => {
    const app = await demo();
    await app.press("id:page-prs-open");
    await app.waitFor("id:pr-composer-input");
    await app.type("id:pr-composer-input", "现在合并安全吗？");
    await app.press("id:pr-composer-send");
    await app.waitFor("id:pr-thinking");
    await shot(app, "pr-1-thinking");
    await app.waitFor("id:pr-act", { timeout: 10_000 });
    expect(app.shows("id:pr-thinking")).toBe(false);
    await shot(app, "pr-2-answer");
    // the composer floats over the page: the button must not end up under it
    await app.waitUntil(() => app.layout("id:pr-act")!.y + app.layout("id:pr-act")!.height <= app.layout("id:pr-composer")!.y);
    await app.press("id:pr-act");
    await app.waitFor("id:pr-act-hint");
    await shot(app, "pr-3-act");
    await app.press("id:pr-composer-send");
    await app.waitFor("text:/已开始处理/", { timeout: 10_000 });
    expect(app.shows("id:pr-act")).toBe(false);
  });
});
