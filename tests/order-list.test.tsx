/** The list a member's AIs are put in order on: dragging, and the same without dragging. */
import { expect, test } from "nsh/test";
import { open } from "./open";
import { type SettingsView } from "../src/state/hub";
import { dropped, rowsOf } from "../src/ui/order-list";

const URL = "http://hub.test:8787";
const KNOWN = ["claude", "codex", "agy"];
const EFFORTS = { claude: ["low", "high"], codex: ["low", "high"], agy: ["low", "high"] };
const view = (clis: string[]): SettingsView => ({
  current: {},
  effective: { agents: [{ id: "lead", about: "Plans the work", clis, autonomy: "assisted", use: { claude: {}, codex: {}, agy: {} } }], clis: ["claude", "codex"], use: { claude: {}, codex: {}, agy: {} },
    assistant: { clis: ["claude"], use: { claude: {}, codex: {}, agy: {} } }, autonomy: "assisted", routines: [], max_parallel: 2 },
  options: { clis: [["claude"], ["codex"]], autonomy: ["onboarding", "assisted", "autonomous"], models: { claude: ["opus", "sonnet"], efforts: EFFORTS, default: "Opus 5.6", assistant: "Sonnet 5.6" } },
});
/** `late`: how long a save takes. */
function server(puts: any[], v: SettingsView, late = 0) {
  const deep = (a: any, b: any): any => { const o = { ...a }; for (const [k, x] of Object.entries(b)) o[k] = x && typeof x === "object" && !Array.isArray(x) ? deep(o[k] ?? {}, x) : x; return o; };
  let current = {};
  return {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
    [`GET ${URL}/api/settings`]: () => ({ body: { ...v, current } }),
    [`PUT ${URL}/api/settings`]: (r: { body?: string | null }) => { const p = JSON.parse(r.body!); puts.push(p); current = deep(current, p); return { body: { ...v, current }, delay: late }; },
  };
}
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };
type Platform = "macos" | "ios" | "android";
async function member(platform: Platform, puts: any[], clis: string[], late = 0) {
  const wide = platform === "macos";
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts, view(clis), late), width: wide ? 1200 : 390, height: wide ? 900 : 844, platform });
  if (wide) { await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members"); }
  else { await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.press("id:settings-section-members"); }
  await app.waitFor("id:member-lead"); await app.press("id:member-lead");
  await app.waitFor("id:ai-lead-grip-claude");
  return app;
}
const order = (app: Awaited<ReturnType<typeof open>>) =>
  KNOWN.filter((c) => app.count(`id:ai-lead-place-${c}`)).sort((a, b) => Number(app.texts(`id:ai-lead-place-${a}`)[0]) - Number(app.texts(`id:ai-lead-place-${b}`)[0]));
const saved = (clis: string[]) => ({ clis: { agents: { lead: clis } } });

test("where a row lands: past the middle of another, over the line and back, and one always stays", () => {
  const h = (id: string) => (id === "·line" ? 30 : 50), drop = (used: string[], id: string, dy: number, least = 1) => dropped(rowsOf(KNOWN, used), h, id, dy, least);
  expect(drop(KNOWN, "claude", 24)).toEqual(["claude", "codex", "agy"]);
  expect(drop(KNOWN, "claude", 26)).toEqual(["codex", "claude", "agy"]);
  expect(drop(KNOWN, "claude", 76)).toEqual(["codex", "agy", "claude"]);
  expect(drop(KNOWN, "claude", 900)).toEqual(["codex", "agy"]);
  expect(drop(KNOWN, "agy", -76)).toEqual(["agy", "claude", "codex"]);
  expect(drop(["claude"], "agy", -66)).toEqual(["claude", "agy"]); // past codex and the line
  expect(drop(["claude"], "agy", -900)).toEqual(["agy", "claude"]);
  expect(drop(["claude"], "agy", 40)).toEqual(["claude"]);
  expect(drop(["claude"], "claude", 900)).toEqual(["claude"]);
  expect(drop(["claude"], "claude", 900, 0)).toEqual([]);
  expect(drop([], "codex", -900, 0)).toEqual(["codex"]);
});

for (const platform of ["macos", "ios", "android"] as const) test(`${platform}: dragged by its grip, an AI goes up, off the list and on it again`, async () => {
  const puts: any[] = [];
  const app = await member(platform, puts, ["claude", "codex"]);
  expect(order(app)).toEqual(["claude", "codex"]);
  await app.drag("id:ai-lead-grip-codex", { y: -50 });
  await app.waitUntil(() => puts.length === 1);
  expect(puts[0]).toEqual(saved(["codex", "claude"]));
  expect(order(app)).toEqual(["codex", "claude"]);
  await app.wait(300);
  await app.drag("id:ai-lead-grip-agy", { y: -190 });
  await app.waitUntil(() => puts.length === 2);
  expect(puts[1]).toEqual(saved(["agy", "codex", "claude"]));
  await app.wait(300);
  await app.drag("id:ai-lead-grip-codex", { y: 150 });
  await app.waitUntil(() => puts.length === 3);
  expect(puts[2]).toEqual(saved(["agy", "claude"]));
  expect(order(app)).toEqual(["agy", "claude"]);
  app.dispose();
});

test("a drag that ends where it began saves nothing, and the last one left cannot be dragged off", async () => {
  const puts: any[] = [];
  const app = await member("macos", puts, ["claude"]);
  await app.drag("id:ai-lead-grip-claude", { y: 200 });
  await app.wait(300);
  await app.drag("id:ai-lead-grip-codex", { y: 10 });
  await app.wait(300);
  expect(puts).toEqual([]);
  expect(order(app)).toEqual(["claude"]);
  expect(app.count("id:ai-lead-remove-claude")).toBe(0);
  app.dispose();
});

test("without dragging: a press puts one on, the cross takes it off, the arrow keys and a screen reader move it", async () => {
  const puts: any[] = [];
  const app = await member("macos", puts, ["claude"]);
  await app.press("id:ai-lead-row-agy");
  await app.waitUntil(() => puts.length === 1);
  await app.press("id:ai-lead-add-codex");
  await app.waitUntil(() => puts.length === 2);
  // Tab gets to the first grip, and a row keeps the focus as it moves
  for (let i = 0; i < 80 && puts.length === 2; i++) { await app.keyboard.press("Tab"); await app.keyboard.press("ArrowDown"); }
  await app.waitUntil(() => puts.length === 3);
  await app.keyboard.press("ArrowDown");
  await app.waitUntil(() => puts.length === 4);
  await app.press("id:ai-lead-remove-claude");
  await app.waitUntil(() => puts.length === 5);
  expect(puts).toEqual([["claude", "agy"], ["claude", "agy", "codex"], ["agy", "claude", "codex"], ["agy", "codex", "claude"], ["agy", "codex"]].map(saved));
  app.dispose();
});

test("two changes in a row, each before the last is saved, both hold", async () => {
  const puts: any[] = [];
  const app = await member("macos", puts, ["claude"], 400);
  await app.press("id:ai-lead-add-codex");
  await app.press("id:ai-lead-add-agy");
  expect(order(app)).toEqual(["claude", "codex", "agy"]);
  await app.waitUntil(() => puts.length === 2);
  await app.wait(1200);
  expect(puts[1]).toEqual(saved(["claude", "codex", "agy"]));
  expect(order(app)).toEqual(["claude", "codex", "agy"]);
  app.dispose();
});

test("a press of a row opens its settings, and a drag of it closes them", async () => {
  const puts: any[] = [];
  const app = await member("macos", puts, ["claude", "codex"]);
  await app.press("id:ai-lead-row-claude");
  await app.waitFor("id:model-claude-lead");
  await app.press("id:ai-lead-row-codex");
  await app.waitFor("id:model-codex-lead");
  expect(app.count("id:model-claude-lead")).toBe(0); // one open at a time
  await app.drag("id:ai-lead-row-codex", { y: -50 }); // a pointer takes the row anywhere
  await app.waitUntil(() => puts.length === 1);
  expect(puts[0]).toEqual(saved(["codex", "claude"]));
  expect(app.count("id:model-codex-lead")).toBe(0);
  app.dispose();
});

test("while a row is held the numbers say the order it would make, and letting it go back changes nothing", async () => {
  const puts: any[] = [];
  const app = await member("macos", puts, ["claude", "codex"]);
  await app.dragAndHold("id:ai-lead-grip-codex", { y: -50 });
  await app.waitUntil(() => order(app).join() === "codex,claude");
  expect(puts).toEqual([]);
  await app.drop();
  await app.waitUntil(() => puts.length === 1);
  expect([puts[0], order(app)]).toEqual([saved(["codex", "claude"]), ["codex", "claude"]]);
  await app.wait(300);
  await app.dragAndHold("id:ai-lead-grip-claude", { y: 120 });
  await app.waitUntil(() => !app.texts("id:ai-lead-place-claude")[0]); // on its way off the list
  expect(app.texts("id:ai-lead-place-codex")).toEqual(["1"]);
  await app.drop();
  await app.waitUntil(() => puts.length === 2);
  expect(puts[1]).toEqual(saved(["codex"]));
  await app.wait(300);
  await app.dragAndHold("id:ai-lead-grip-agy", { y: -300 });
  await app.waitUntil(() => order(app).join() === "agy,codex"); // one on its way onto the list has its number too
  await app.drop();
  await app.waitUntil(() => puts.length === 3);
  expect(puts[2]).toEqual(saved(["agy", "codex"]));
  app.dispose();
});
