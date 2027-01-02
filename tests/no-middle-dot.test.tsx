/** The owner's rule for the app's words: no "·" anywhere on screen. Fields are parted by commas. */
import { expect, test } from "nsh/test";
import { open } from "./open";

for (const [lang, demo] of [["zh", "试用演示"], ["en", "Try the demo"]] as const) for (const [layout, size] of [["wide", { width: 1200, height: 900, platform: "macos" }], ["phone", { width: 390, height: 844, platform: "ios" }]] as const) {
  test(`${lang}, ${layout}: no "·" on the pages`, async () => {
    const app = await open("../App.tsx", { storage: { "hub.lang": lang, "hub.notifyAsked": "1" }, ...size });
    const seen: string[] = [];
    let pages = 0;
    const look = () => { pages++; seen.push(...app.texts().filter((t) => t.includes("·"))); };
    await app.press(`text:${demo}`);
    await app.waitFor("id:today"); look();
    if (app.count("id:page-chat-open")) { await app.press("id:page-chat-open"); await app.waitFor("id:timeline"); look(); }
    await app.scroll("id:timeline", -20000); await app.wait(100); look();
    await app.press("id:new-task-T-0114"); await app.waitFor("id:task-controls"); look();
    if (layout === "wide") {
      await app.press("id:user-menu"); look();
      await app.press("id:settings");
      for (const tab of ["members", "routines", "parallel", "commands", "mcp", "accounts", "slack", "discord", "github"]) {
        if (!app.count(`id:settings-tab-${tab}`)) continue;
        await app.press(`id:settings-tab-${tab}`); await app.wait(50); look();
      }
      expect(pages).toBeGreaterThan(9); // the tabs were there to look at
    }
    expect(seen).toEqual([]);
    app.dispose();
  });
}
