/** Settings → Members: which AI a member runs on, its model and how hard it thinks, for a member, for all and for the assistant. */
import { expect, open, test } from "nsh/test";
import { claudeModelOf, EVERYONE, modelName, runSummary, settingsShown, type SettingsView } from "../src/state/hub";

const URL = "http://hub.test:8787";
const MODELS = { claude: ["fable", "opus", "sonnet", "haiku"], efforts: { claude: ["low", "medium", "high", "xhigh", "max"], codex: ["low", "high"] }, default: "Opus 5.6", assistant: "Sonnet 5.6" };
const view = (over: Partial<SettingsView["effective"]> = {}, models: typeof MODELS | null = MODELS): SettingsView => ({
  current: {},
  effective: { agents: [{ id: "lead", about: "Plans the work", clis: ["claude", "codex"], autonomy: "assisted", use: { claude: {}, codex: {} } }], use: { claude: {}, codex: {} }, assistant: {}, autonomy: "assisted", routines: [], max_parallel: 2, ...over },
  options: { clis: [["claude"], ["codex", "claude"], ["claude", "codex"], ["codex"]], autonomy: ["onboarding", "assisted", "autonomous"], ...(models ? { models } : {}) },
});
/** Saves as the cloud does: `current` changes, `effective` stays as the primary last reported it. */
function server(puts: any[], v = view()) {
  const deep = (a: any, b: any): any => { const o = { ...a }; for (const [k, x] of Object.entries(b)) o[k] = x && typeof x === "object" && !Array.isArray(x) ? deep(o[k] ?? {}, x) : x; return o; };
  let current = {};
  return {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
    [`GET ${URL}/api/settings`]: () => ({ body: { ...v, current } }),
    [`PUT ${URL}/api/settings`]: (r: { body?: string | null }) => { const p = JSON.parse(r.body!); puts.push(p); current = deep(current, p); return { body: { ...v, current } }; },
  };
}
const STORAGE = { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" };

test("wide: a member opens in place; its model and thinking level are saved and shown in its line", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts), width: 1200, height: 900, platform: "macos" });
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.waitFor("id:member-lead");
  expect(app.texts("id:member-summary-lead").join(" ")).toBe("Claude → Codex · Opus 5.6 · Assisted");
  expect(app.count("id:member-choices-lead")).toBe(0);
  await app.press("id:member-lead");
  await app.press("id:model-claude-lead"); await app.press("id:model-claude-lead-sonnet");
  await app.waitUntil(() => puts.length === 1);
  await app.press("id:effort-claude-lead"); await app.press("id:effort-claude-lead-high");
  await app.waitUntil(() => puts.length === 2);
  expect(puts).toEqual([{ clis: { members: { lead: { claude: { model: "sonnet" } } } } }, { clis: { members: { lead: { claude: { effort: "high" } } } } }]);
  await app.waitUntil(() => app.texts("id:member-summary-lead").join(" ") === "Claude → Codex · Sonnet · High thinking · Assisted");
  await app.press("id:model-claude-lead"); await app.press("id:model-claude-lead-default");
  await app.waitUntil(() => puts.length === 3);
  expect(puts[2]).toEqual({ clis: { members: { lead: { claude: { model: "" } } } } });
  app.dispose();
});

test("wide: the chat assistant and the default for members have choices of their own", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts), width: 1200, height: 900, platform: "macos" });
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.press("id:member-@assistant");
  expect(app.count("id:autonomy-@assistant")).toBe(0);
  await app.press("id:model-claude-@assistant"); await app.press("id:model-claude-@assistant-opus");
  await app.waitUntil(() => puts.length === 1);
  await app.press("id:member-*");
  expect(app.count("id:member-choices-@assistant")).toBe(0); // one open at a time
  await app.press("id:effort-claude-*"); await app.press("id:effort-claude-*-max");
  await app.waitUntil(() => puts.length === 2);
  expect(puts).toEqual([{ assistant: { model: "opus" } }, { clis: { claude: { effort: "max" } } }]);
  expect(app.texts("id:member-summary-lead").join(" ")).toContain("Maximum thinking"); // the member follows it
  app.dispose();
});

test("phone: the same choices, as rows on the member's page", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts), width: 390, height: 844, platform: "ios" });
  await app.press("id:settings-top"); await app.press("id:settings-section-members"); await app.press("id:member-lead");
  await app.waitFor("id:phone-member");
  expect(app.shows("text:Fable is the strongest. Some plans bill it to usage credits, without asking first.")).toBe(true);
  await app.press("id:model-claude-lead-fable");
  await app.waitUntil(() => puts.length === 1);
  expect(app.shows("id:choice-check-model-claude-lead-fable")).toBe(true);
  app.dispose();
});

test("a primary from before the choice existed offers only what it knows", async () => {
  const app = await open("../App.tsx", { storage: STORAGE, network: server([], { ...view({ use: undefined, assistant: undefined }), options: view({}, null).options }), width: 1200, height: 900, platform: "macos" });
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.press("id:member-lead");
  await app.waitFor("id:cli-lead");
  expect(app.count("id:member-@assistant")).toBe(0);
  expect(app.count("id:model-claude-lead")).toBe(0);
  app.dispose();
});

test("a choice falls back from the member to everyone to the default", () => {
  const v = settingsShown({ ...view(), current: { clis: { claude: { model: "haiku", effort: "low" } } } });
  expect(runSummary(v, "lead")).toBe("Haiku · Low thinking");
  expect(claudeModelOf(settingsShown({ ...view(), current: { clis: { claude: { model: "haiku" }, members: { lead: { claude: { model: "claude-opus-5-6" } } } } } }), "lead")).toBe("Opus 5.6");
  expect(claudeModelOf(view(), EVERYONE)).toBe("Opus 5.6");
  expect([modelName("opus"), modelName("gpt-6-luna")]).toEqual(["Opus", "gpt-6-luna"]);
});
