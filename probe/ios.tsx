import { open, test } from "nsh/test";
test("ios", async () => {
  const app = await open("../App.tsx", { network: {}, storage: { "hub.lang": "zh", "hub.url": "http://demo", "hub.token": "demo" } } as any);
  await app.waitFor("id:tabs"); await app.wait(4000);
  const shot = async (n: string) => { try { await app.screenshot(`../shots/${n}.png`); } catch (e) { console.log("no shot", n, String(e)); } };
  const step = async (n: string, f: () => Promise<unknown>) => { try { await f(); console.log("ok  ", n); } catch (e) { console.log("FAIL", n, String(e).slice(0, 300)); } };
  await shot("01-today");
  await step("a task and back", async () => { await app.press("id:machine-studio"); await app.wait(1500); await shot("foot-machine"); await app.back(); await app.wait(1500); await shot("02-back"); });
  await step("settings and back", async () => { await app.press("id:page-team-open"); await app.wait(1200); await app.press("id:settings-section-claude"); await app.wait(1500); await shot("foot-settings"); await app.back(); await app.wait(1500); });
  await step("a task", async () => { await app.press("id:page-tasks-open"); await app.wait(1500); await app.press("text:修复不稳定的登录测试 >> nth=0"); await app.wait(1500); await shot("foot-task"); await app.back(); await app.wait(1200); });
  await step("keyboard", async () => { await app.press("id:page-chat-open"); await app.wait(1200); await app.press("id:composer"); await app.wait(1500); await shot("04-keyboard"); });
});
