/** Settings → Members: which AI a member runs on, its model and how hard it thinks, for a member, for all and for the assistant. */
import { expect, test } from "nsh/test";
import { open } from "./open";
import { ASSISTANT, claudeModelOf, cliLabel, cliName, EVERYONE, knownClis, modelName, orderOf, runSummary, runWithOf, settingsShown, type SettingsView } from "../src/state/hub";

const URL = "http://hub.test:8787";
const MODELS = { claude: ["fable", "opus", "sonnet", "haiku"], efforts: { claude: ["low", "medium", "high", "xhigh", "max"], codex: ["low", "high"] }, default: "Opus 5.6", assistant: "Sonnet 5.6" };
const view = (over: Partial<SettingsView["effective"]> = {}, models: typeof MODELS | null = MODELS): SettingsView => ({
  current: {},
  effective: { agents: [{ id: "lead", about: "Plans the work", clis: ["claude", "codex"], autonomy: "assisted", use: { claude: {}, codex: {} } }], use: { claude: {}, codex: {} }, assistant: {}, autonomy: "assisted", routines: [], max_parallel: 2, ...over },
  options: { clis: [["claude"], ["codex", "claude"], ["claude", "codex"], ["codex"]], autonomy: ["onboarding", "assisted", "autonomous"], ...(models ? { models } : {}) },
});
/** A primary that knows Antigravity, and the order of the AIs for everyone and for the chat assistant. */
const NEW = { ...MODELS, efforts: { ...MODELS.efforts, agy: ["low", "medium", "high", "xhigh", "max"] } };
const NONE = { claude: {}, codex: {}, agy: {} };
const newer = (over: Partial<SettingsView["effective"]> = {}): SettingsView =>
  view({ agents: [{ id: "lead", about: "Plans the work", clis: ["agy", "claude"], autonomy: "assisted", use: NONE }], clis: ["claude", "codex"], clis_auto: true, use: NONE, assistant: { clis: ["claude", "codex"], use: NONE }, ...over }, NEW);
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
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.waitFor("id:member-lead");
  expect(app.texts("id:member-summary-lead").join(" ")).toBe("Claude → Codex, Opus 5.6, Assisted");
  expect(app.count("id:member-choices-lead")).toBe(0);
  await app.press("id:member-lead");
  expect(app.count("id:model-claude-lead")).toBe(0); // inside Claude's row
  await app.press("id:ai-lead-row-claude");
  await app.press("id:model-claude-lead"); await app.press("id:model-claude-lead-sonnet");
  await app.waitUntil(() => puts.length === 1);
  await app.press("id:effort-claude-lead"); await app.press("id:effort-claude-lead-high");
  await app.waitUntil(() => puts.length === 2);
  expect(puts).toEqual([{ clis: { members: { lead: { claude: { model: "sonnet" } } } } }, { clis: { members: { lead: { claude: { effort: "high" } } } } }]);
  await app.waitUntil(() => app.texts("id:member-summary-lead").join(" ") === "Claude → Codex, Sonnet, High thinking, Assisted");
  await app.press("id:model-claude-lead"); await app.press("id:model-claude-lead-default");
  await app.waitUntil(() => puts.length === 3);
  expect(puts[2]).toEqual({ clis: { members: { lead: { claude: { model: "" } } } } });
  app.dispose();
});

test("wide: the chat assistant and the default for members have choices of their own", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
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

test("phone: the same choices, inside the AI's row on the member's page", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts), width: 390, height: 844, platform: "ios" });
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.press("id:settings-section-members"); await app.press("id:member-lead");
  await app.waitFor("id:phone-member");
  await app.press("id:ai-lead-row-claude");
  await app.waitFor("id:model-claude-lead");
  expect(app.shows("text:Fable is the strongest. Some plans bill it to usage credits, without asking first.")).toBe(true);
  await app.press("id:model-claude-lead"); await app.press("id:model-claude-lead-fable");
  await app.waitUntil(() => puts.length === 1);
  expect(app.texts("id:ai-lead-detail-claude")).toEqual(["Fable"]);
  app.dispose();
});

test("a primary from before the choice existed offers only what it knows", async () => {
  const app = await open("../App.tsx", { storage: STORAGE, network: server([], { ...view({ use: undefined, assistant: undefined }), options: view({}, null).options }), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.press("id:member-lead");
  await app.waitFor("id:ai-lead");
  expect(app.count("id:member-@assistant")).toBe(0);
  expect(app.count("id:ai-lead-grip-agy")).toBe(0);
  expect(app.count("id:model-claude-lead")).toBe(0);
  app.dispose();
});

test("a choice falls back from the member to everyone to the default", () => {
  const v = settingsShown({ ...view(), current: { clis: { claude: { model: "haiku", effort: "low" } } } });
  expect(runSummary(v, "lead")).toBe("Haiku, Low thinking");
  expect(claudeModelOf(settingsShown({ ...view(), current: { clis: { claude: { model: "haiku" }, members: { lead: { claude: { model: "claude-opus-5-6" } } } } } }), "lead")).toBe("Opus 5.6");
  expect(claudeModelOf(view(), EVERYONE)).toBe("Opus 5.6");
  expect([modelName("opus"), modelName("gpt-6-luna")]).toEqual(["Opus", "gpt-6-luna"]);
});

test("wide: a member on Antigravity has its model and thinking level, as on Codex", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts, newer()), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.waitFor("id:member-lead");
  expect(app.texts("id:member-summary-lead").join(" ")).toBe("Antigravity → Claude, Assisted");
  await app.press("id:member-lead");
  await app.press("id:ai-lead-row-agy");
  await app.waitFor("id:model-agy-lead");
  expect(app.shows("text:A model id, as agy models lists it")).toBe(true);
  await app.type("id:model-agy-lead", "gemini-4-neon");
  await app.press("id:model-agy-lead-save");
  await app.waitUntil(() => puts.length === 1);
  await app.press("id:effort-agy-lead"); await app.press("id:effort-agy-lead-high");
  await app.waitUntil(() => puts.length === 2);
  await app.waitUntil(() => app.texts("id:ai-lead-detail-agy").join("") === "gemini-4-neon, High thinking");
  expect(app.texts("id:member-summary-lead").join(" ")).toBe("Antigravity → Claude, gemini-4-neon, High thinking, Assisted"); // the first one's
  await app.press("id:ai-lead-add-codex");
  await app.waitUntil(() => puts.length === 3);
  expect(puts).toEqual([{ clis: { members: { lead: { agy: { model: "gemini-4-neon" } } } } }, { clis: { members: { lead: { agy: { effort: "high" } } } } }, { clis: { agents: { lead: ["agy", "claude", "codex"] } } }]);
  expect(app.value("id:model-agy-lead")).toBe("gemini-4-neon"); // it stays open, and holds what was saved though the primary has not reported it
  app.dispose();
});

test("wide: members follow the order for everyone until they have one of their own, and can go back to it", async () => {
  const puts: any[] = [];
  const v = newer();
  v.effective.agents = [{ ...v.effective.agents[0]!, clis: ["claude", "codex"], follows: true }];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts, v), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.press("id:member-*");
  expect(app.texts("id:ai-follows-*").join("")).toContain("the team picks by the task"); // nobody set an order yet
  await app.press("id:ai-*-remove-claude");
  await app.waitUntil(() => puts.length === 1);
  expect(app.count("id:ai-follows-*")).toBe(0);
  expect(app.texts("id:member-summary-lead").join(" ")).toBe("Codex only, Assisted"); // it follows
  await app.press("id:ai-*-row-codex");
  await app.press("id:effort-codex-*"); await app.press("id:effort-codex-*-high");
  await app.waitUntil(() => puts.length === 2);
  await app.press("id:member-lead");
  await app.waitFor("id:ai-follows-lead");
  expect(app.texts("id:ai-lead-detail-codex")).toEqual(["Its default model, High thinking"]);
  await app.press("id:ai-lead-add-agy");
  await app.waitUntil(() => puts.length === 3);
  expect(app.count("id:ai-follows-lead")).toBe(0);
  await app.press("id:ai-reset-lead");
  await app.waitUntil(() => puts.length === 4);
  await app.waitFor("id:ai-follows-lead");
  expect(app.texts("id:member-summary-lead").join(" ")).toBe("Codex only, High thinking, Assisted");
  await app.press("id:member-*"); await app.press("id:ai-reset-*");
  await app.waitUntil(() => puts.length === 5);
  expect(puts).toEqual([{ clis: { preference: ["codex"] } }, { clis: { codex: { effort: "high" } } }, { clis: { agents: { lead: ["codex", "agy"] } } }, { clis: { agents: { lead: [] } } }, { clis: { preference: [] } }]);
  app.dispose();
});

test("wide: the chat assistant has the same list, and each AI on it keeps its own model", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts, newer({ assistant: { model: "opus", effort: "high", clis: ["claude"], use: { ...NONE, claude: { model: "opus", effort: "high" } } } })), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.waitFor("id:member-@assistant");
  expect(app.texts("id:member-summary-@assistant").join(" ")).toBe("Claude only, Opus, High thinking");
  await app.press("id:member-@assistant");
  await app.press("id:ai-@assistant-add-codex");
  await app.waitUntil(() => puts.length === 1);
  await app.press("id:ai-@assistant-row-codex");
  await app.waitFor("id:model-codex-@assistant");
  await app.type("id:model-codex-@assistant", "gpt-5.5-codex");
  await app.press("id:model-codex-@assistant-save");
  await app.waitUntil(() => puts.length === 2);
  await app.press("id:effort-codex-@assistant"); await app.press("id:effort-codex-@assistant-high");
  await app.waitUntil(() => puts.length === 3);
  await app.press("id:ai-@assistant-remove-claude");
  await app.waitUntil(() => puts.length === 4);
  await app.waitUntil(() => app.texts("id:member-summary-@assistant").join(" ") === "Codex only, gpt-5.5-codex, High thinking");
  await app.press("id:ai-@assistant-add-claude");
  await app.waitUntil(() => puts.length === 5);
  expect(app.texts("id:ai-@assistant-detail-claude")).toEqual(["Opus, High thinking"]); // as it was before it was taken off
  expect(puts).toEqual([{ assistant: { clis: ["claude", "codex"] } }, { assistant: { codex: { model: "gpt-5.5-codex" } } }, { assistant: { codex: { effort: "high" } } }, { assistant: { clis: ["codex"] } }, { assistant: { clis: ["codex", "claude"] } }]);
  app.dispose();
});

test("phone: the chat assistant's page has the same list", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts, newer()), width: 390, height: 844, platform: "ios" });
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.press("id:settings-section-members"); await app.press("id:member-@assistant");
  await app.press("id:ai-@assistant-row-agy");
  await app.waitUntil(() => puts.length === 1);
  expect(puts).toEqual([{ assistant: { clis: ["claude", "codex", "agy"] } }]);
  await app.press("id:ai-@assistant-row-agy");
  await app.waitFor("id:model-agy-@assistant");
  expect(app.shows("text:It cannot look at pictures here; a message with one goes to the next on the list.")).toBe(true);
  app.dispose();
});

test("a primary that knows neither Antigravity nor another CLI for the assistant shows what it always did", async () => {
  const app = await open("../App.tsx", { storage: STORAGE, network: server([]), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.press("id:member-@assistant");
  await app.waitFor("id:model-claude-@assistant");
  expect(app.count("id:effort-claude-@assistant")).toBe(1);
  expect([app.count("id:ai-@assistant"), app.count("id:model-codex-@assistant")]).toEqual([0, 0]);
  await app.press("id:member-*");
  await app.waitFor("id:model-codex-*");
  expect([app.count("id:model-agy-*"), app.count("id:effort-agy-*")]).toEqual([0, 0]);
  app.dispose();
});

test("the CLIs by name, in the order they are used", () => {
  expect([["claude"], ["agy"], ["agy", "claude"], ["codex", "agy"], ["other"], []].map(cliLabel)).toEqual(["Claude only", "Antigravity only", "Antigravity → Claude", "Codex → Antigravity", "other only", ""]);
  expect(["claude", "codex", "agy", "other"].map(cliName)).toEqual(["Claude", "Codex", "Antigravity", "other"]);
});

test("saved choices lie over what the primary reported, whichever CLIs it knows", () => {
  // an older primary: no Antigravity, no order for everyone or the assistant
  const old = settingsShown({ ...view(), current: { assistant: { effort: "low" }, clis: { codex: { effort: "high" } } } });
  expect([knownClis(old), orderOf(old, ASSISTANT), orderOf(old, EVERYONE), orderOf(old, "lead")]).toEqual([["claude", "codex"], undefined, undefined, ["claude", "codex"]]);
  expect(runSummary(old, ASSISTANT)).toBe("Sonnet 5.6, Low thinking");
  expect([runWithOf(old, EVERYONE, "codex"), runWithOf(old, EVERYONE, "agy"), runWithOf(old, "lead", "agy")]).toEqual([{ effort: "high" }, {}, {}]);
  const v = settingsShown({ ...newer({ assistant: { clis: ["claude"], use: { ...NONE, claude: { model: "opus", effort: "high" } } } }), current: { assistant: { clis: ["agy", "claude"] }, clis: { preference: ["codex"], agy: { model: "gemini-4-neon" }, agents: { lead: [] }, members: { lead: { agy: { effort: "max" } } } } } });
  expect([orderOf(v, ASSISTANT), orderOf(v, EVERYONE), orderOf(v, "lead"), v.effective.agents[0]!.follows, v.effective.clis_auto]).toEqual([["agy", "claude"], ["codex"], ["codex"], true, false]);
  expect([runWithOf(v, EVERYONE, "agy"), runWithOf(v, "lead", "agy")]).toEqual([{ model: "gemini-4-neon" }, { effort: "max" }]);
  expect([runWithOf(v, ASSISTANT, "agy"), runWithOf(v, ASSISTANT, "claude")]).toEqual([{}, { model: "opus", effort: "high" }]);
  expect([runSummary(v, ASSISTANT), runSummary(v, "lead", "agy")]).toEqual(["", "gemini-4-neon, Maximum thinking"]);
  // the order for everyone taken back: shown before the primary has reported again
  const back = settingsShown({ ...newer({ clis: ["codex"], clis_auto: undefined, clis_usual: ["claude", "codex"], agents: [{ id: "lead", clis: ["codex"], follows: true, autonomy: "assisted", use: NONE }] }), current: { clis: { preference: [] } } });
  expect([orderOf(back, EVERYONE), orderOf(back, "lead"), back.effective.clis_auto]).toEqual([["claude", "codex"], ["claude", "codex"], true]);
});
