/** The settings on a phone: one look for the rows that add, one hairline, forms whose fields line up, and 44 points to press. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const start = (size: object = {}, lang = "en") => open("../App.tsx", {
  network: {}, storage: { "hub.url": "http://demo", "hub.token": "demo", "hub.notifyAsked": "1", "hub.lang": lang }, width: 390, height: 844, platform: "android", ...size,
} as any);
type App = Awaited<ReturnType<typeof start>>;
const go = async (app: App, section: string) => { await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.waitFor(`id:${section}`); await app.press(`id:${section}`); await app.wait(500); };
const box = (app: App, on: string) => app.layout(on)!;

const ADDS = { "settings-section-members": ["member-add"], "settings-section-routines": ["routine-add"], "settings-section-commands": ["command-new"], "settings-section-mcp": ["mcp-new", "secret-new"], "settings-section-claude": ["account-new"] };
for (const [section, rows] of Object.entries(ADDS)) test(`what adds to a list looks the same: ${section}`, async () => {
  const app = await start();
  await go(app, section);
  for (const id of rows) {
    await app.waitFor(`id:${id}`);
    const row = box(app, `id:${id}`), word = box(app, `id:${id} >> text:/./`);
    expect([id, Math.round(word.x - row.x)]).toEqual([id, 44]); // after a plus of 16 and its gap
  }
  app.dispose();
});

test("the account's card says how the server is connected and stays inside the card", async () => {
  const app = await start({ width: 320 });
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.waitFor("id:settings-conn");
  expect(app.texts("id:settings-conn")).toEqual(["Connected"]);
  const line = box(app, "id:settings-conn"), card = box(app, "id:settings-section-account");
  expect(line.x + line.width <= card.x + card.width).toBe(true);
  app.dispose();
});

test("the page is called what the row to it is called, and its groups say what is in them", async () => {
  const app = await start();
  await go(app, "settings-rules");
  await app.waitFor("id:rules-memory");
  expect(app.shows("id:page-title >> text:Rules & memory") || app.texts().includes("Rules & memory")).toBe(true);
  expect(app.shows("id:rules-memory >> text:My preferences")).toBe(false);
  app.dispose();
});

test("the settings count the repositories their page lists", async () => {
  const app = await start();
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.waitFor("id:settings-section-github");
  const label = app.accessibility("id:settings-section-github")!.label!, n = Number(/\d+/.exec(label)![0]);
  await app.press("id:settings-section-github"); await app.waitFor("id:github-repo-input"); await app.wait(300);
  expect(app.texts().filter((t) => /^[\w-]+\/[\w-]+$/.test(t)).length).toBe(n);
  app.dispose();
});

test("a long license does not press its holders into a narrow column", async () => {
  const app = await start();
  await go(app, "settings-section-licenses");
  await app.waitFor("text:NSH Setup");
  const line = app.texts().find((t) => t.includes("Inno Setup License") && t.includes("©"))!;
  expect(line).toContain("\n"); // one under the other, as wide as the row
  app.dispose();
});

test("the fields of a form line up, and the first one has the focus", async () => {
  const app = await start();
  await go(app, "settings-section-routines");
  await app.press("id:routine-add"); await app.waitFor("id:routine-title");
  await app.keyboard.press("x"); // goes where the focus is
  expect(app.value("id:routine-title")).toBe("x");
  const title = box(app, "id:routine-title"), long = box(app, "id:routine-prompt"), when = box(app, "id:routine-when"), at = box(app, "id:routine-at"), who = box(app, "id:routine-agent");
  expect(Math.round(long.x - title.x)).toBe(13); // its frame's edge and inset, as the one-line field's own
  expect([when.x, who.x].map(Math.round)).toEqual([title.x, title.x].map(Math.round));
  expect([when.height, at.height, who.height].map(Math.round)).toEqual([44, 44, 44]);
  app.dispose();
});

test("a new member's form starts in its first field", async () => {
  const app = await start();
  await go(app, "settings-section-members");
  await app.press("id:member-add"); await app.waitFor("id:member-name");
  await app.keyboard.press("x");
  expect(app.value("id:member-name")).toBe("x");
  app.dispose();
});
