import { describe, expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";

describe("the login's language", () => {
  test("switches at once, is kept, and is still there after signing in", async () => {
    const app = await open("../App.tsx", { network: {}, width: 1200, height: 800, platform: "macos" });
    await app.waitFor("Sign in to Zeno");
    await app.type("id:pair-link", "hub.test");
    await app.press("id:login-lang-zh");
    await app.waitFor("登录 Zeno");
    expect(app.shows("Sign in to Zeno")).toBe(false);
    expect(app.value("id:pair-link")).toBe("hub.test"); // what was typed stays
    expect(app.storage()["hub.lang"]).toBe("zh");
    await app.press("id:try-demo");
    await app.waitFor("id:today");
    await app.waitFor("会话");
  });

  test("a saved choice is the one the login opens in, and English is one press away", async () => {
    const app = await open("../App.tsx", { network: {}, storage: { "hub.lang": "zh" } });
    await app.waitFor("登录 Zeno");
    await app.press("id:login-lang-en");
    await app.waitFor("Sign in to Zeno");
    expect(app.storage()["hub.lang"]).toBe("en");
  });

  test("a message already on screen follows, with the address that was tried", async () => {
    const app = await open("../App.tsx", { network: {} });
    await app.waitFor("id:login-email");
    await app.press("id:login-email");
    await app.clear("id:url");
    await app.type("id:url", "nowhere.test:1");
    await app.type("id:email", "ceo@example.com");
    await app.press("id:send-code");
    await app.waitFor("text:/Can’t reach .*nowhere\\.test:1\\./");
    await app.type("id:url", "9");
    await app.press("id:login-lang-zh");
    await app.waitFor("text:/连不上服务器 .*nowhere\\.test:1，/");
  });

  test("so does the line that says the session expired", async () => {
    const app = await open("../App.tsx", {
      storage: { "hub.url": URL, "hub.token": "tok" },
      network: { [`GET ${URL}/api/feed`]: { status: 401 }, [`GET ${URL}/api/status`]: { status: 401 } },
    });
    await app.waitFor("id:login-error"); // the signed-in page says the same for a moment
    expect(app.texts("id:login-error")).toEqual(["Your session expired. Please sign in again."]);
    await app.press("id:login-lang-zh");
    await app.waitFor("登录已过期，请重新登录");
  });
});

describe("the login's bar", () => {
  // A headless run has no window buttons and does not tell what drags the window (`windowDrag`): this checks where the bar is.
  for (const platform of ["macos", "windows", "linux"] as const) {
    test(`on ${platform} it spans the top of the window, with the form under it`, async () => {
      const app = await open("../App.tsx", { network: {}, width: 1200, height: 800, platform });
      await app.waitFor("Sign in to Zeno");
      const bar = app.layout("id:login-bar")!;
      expect([bar.x, bar.y, bar.width, bar.height]).toEqual([0, 0, 1200, 60]);
      const picker = app.layout("id:login-lang-zh")!;
      expect(picker.y >= 0 && picker.y + picker.height <= 60).toBe(true);
      expect(picker.x + picker.width <= 1200).toBe(true);
      const title = app.layout("Sign in to Zeno")!;
      expect(title.y > 60).toBe(true);
      // in a low window the form scrolls under the bar, which stays
      await app.setViewport(480, 360);
      await app.scroll("id:pair-link", 200);
      expect(app.layout("id:login-bar")!.y).toBe(0);
      await app.press("id:login-lang-zh");
      await app.waitFor("text:/登录/");
    });
  }

  test("on a phone the languages are there too", async () => {
    const app = await open("../App.tsx", { network: {}, width: 360, height: 640, platform: "android" });
    await app.waitFor("Sign in to Zeno");
    await app.press("id:login-lang-zh");
    await app.waitFor("登录 Zeno");
    const zh = app.layout("id:login-lang-zh")!;
    expect(zh.x + zh.width <= 360).toBe(true);
  });
});
