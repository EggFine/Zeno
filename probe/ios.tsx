import { expect, open, test } from "nsh/test";
test("ios", async () => {
  const app = await open("../App.tsx", { network: {}, storage: { "hub.lang": "zh", "hub.url": "http://demo", "hub.token": "demo" } } as any);
  await app.waitFor("id:tabs"); await app.wait(4000);
  const shot = async (n: string) => { try { await app.screenshot(`../shots/${n}.png`); } catch (e) { console.log("no shot", n, String(e)); } };
  const on = () => ["today", "chat", "tasks", "team"].find((t) => app.accessibility(`id:page-${t}-open`)?.selected) ?? "none";
  const step = (n: string, want: string) => { console.log(on() === want ? "ok  " : "FAIL", n, on()); };
  await shot("01-today");
  for (const [i, t] of ["chat", "tasks", "team", "team"].entries()) { await app.drag("id:tab-pager", { x: -230, y: 0 }); await app.wait(1000); step(`left ${i + 1}`, t); await shot(`02-${i}-${t}`); }
  for (const [i, t] of ["tasks", "chat", "today", "today"].entries()) { await app.drag("id:tab-pager", { x: 230, y: 0 }); await app.wait(1000); step(`right ${i + 1}`, t); }
  await app.dragAndHold("id:tab-pager", { x: -170, y: 0 }); await shot("03-held"); await app.drop(); await app.wait(1000); console.log("dropped on", on());
  await app.press("id:page-team-open"); await app.wait(120); await shot("04-on-the-way"); await app.wait(900); step("picked", "team");
  await app.press("id:settings-section-members"); await app.waitFor("id:page-settings"); await app.wait(900); await shot("05-members");
  await app.back(); await app.wait(1200); step("back", "team"); await shot("06-back");
  await app.press("id:page-chat-open"); await app.wait(1000); await app.drag("id:timeline", { x: 10, y: 250 }); await app.wait(900); step("up and down", "chat"); await shot("07-chat");
  expect(on()).toBe("chat");
});
