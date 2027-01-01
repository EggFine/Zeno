/** Settings → Members: which AI a member runs on, its model and how hard it thinks, for a member, for all and for the assistant. */
import { expect, open, test } from "nsh/test";
import { ASSISTANT, assistantCli, claudeModelOf, cliLabel, cliName, EVERYONE, modelName, runSummary, runWithOf, settingsShown, type SettingsView } from "../src/state/hub";

const URL = "http://hub.test:8787";
const MODELS = { claude: ["fable", "opus", "sonnet", "haiku"], efforts: { claude: ["low", "medium", "high", "xhigh", "max"], codex: ["low", "high"] }, default: "Opus 5.6", assistant: "Sonnet 5.6" };
const view = (over: Partial<SettingsView["effective"]> = {}, models: typeof MODELS | null = MODELS): SettingsView => ({
  current: {},
  effective: { agents: [{ id: "lead", about: "Plans the work", clis: ["claude", "codex"], autonomy: "assisted", use: { claude: {}, codex: {} } }], use: { claude: {}, codex: {} }, assistant: {}, autonomy: "assisted", routines: [], max_parallel: 2, ...over },
  options: { clis: [["claude"], ["codex", "claude"], ["claude", "codex"], ["codex"]], autonomy: ["onboarding", "assisted", "autonomous"], ...(models ? { models } : {}) },
});
/** A primary that knows Antigravity, and lets the chat assistant run on another CLI. */
const NEW = { ...MODELS, efforts: { ...MODELS.efforts, agy: ["low", "medium", "high", "xhigh", "max"] }, assistant_clis: ["claude", "codex", "agy"] };
const newer = (over: Partial<SettingsView["effective"]> = {}): SettingsView => {
  const v = view({ agents: [{ id: "lead", about: "Plans the work", clis: ["agy", "claude"], autonomy: "assisted", use: { claude: {}, codex: {}, agy: {} } }], use: { claude: {}, codex: {}, agy: {} }, ...over }, NEW);
  return { ...v, options: { ...v.options, clis: [...v.options.clis, ["agy", "claude"], ["claude", "agy"], ["agy", "codex"], ["codex", "agy"], ["agy"]] } };
};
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

test("phone: the same choices, as rows on the member's page", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts), width: 390, height: 844, platform: "ios" });
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.press("id:settings-section-members"); await app.press("id:member-lead");
  await app.waitFor("id:phone-member");
  expect(app.shows("text:Fable is the strongest. Some plans bill it to usage credits, without asking first.")).toBe(true);
  await app.press("id:model-claude-lead-fable");
  await app.waitUntil(() => puts.length === 1);
  expect(app.shows("id:choice-check-model-claude-lead-fable")).toBe(true);
  app.dispose();
});

test("a primary from before the choice existed offers only what it knows", async () => {
  const app = await open("../App.tsx", { storage: STORAGE, network: server([], { ...view({ use: undefined, assistant: undefined }), options: view({}, null).options }), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.press("id:member-lead");
  await app.waitFor("id:cli-lead");
  expect(app.count("id:member-@assistant")).toBe(0);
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
  expect(app.texts("id:member-summary-lead").join(" ")).toBe("Antigravity → Claude, Opus 5.6, Assisted");
  await app.press("id:member-lead");
  await app.waitFor("id:model-agy-lead");
  expect(app.count("id:model-codex-lead")).toBe(0); // it does not run on Codex
  expect(app.shows("text:A model id, as agy models lists it")).toBe(true);
  await app.type("id:model-agy-lead", "gemini-4-neon");
  await app.press("id:model-agy-lead-save");
  await app.waitUntil(() => puts.length === 1);
  await app.press("id:effort-agy-lead"); await app.press("id:effort-agy-lead-high");
  await app.waitUntil(() => puts.length === 2);
  await app.press("id:cli-lead"); await app.press("id:cli-lead-codex,agy");
  await app.waitUntil(() => puts.length === 3);
  expect(puts).toEqual([{ clis: { members: { lead: { agy: { model: "gemini-4-neon" } } } } }, { clis: { members: { lead: { agy: { effort: "high" } } } } }, { clis: { agents: { lead: ["codex", "agy"] } } }]);
  await app.waitFor("id:model-codex-lead");
  expect(app.value("id:model-agy-lead")).toBe("gemini-4-neon"); // what was saved stays, though the primary has not reported it
  await app.press("id:member-*");
  await app.press("id:effort-agy-*"); await app.press("id:effort-agy-*-low");
  await app.waitUntil(() => puts.length === 4);
  expect(puts[3]).toEqual({ clis: { agy: { effort: "low" } } });
  app.dispose();
});

test("wide: the chat assistant runs on the CLI picked for it, and shows only that one's choices", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts, newer({ assistant: { cli: "claude", model: "opus", effort: "high" } })), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.waitFor("id:member-@assistant");
  expect(app.texts("id:member-summary-@assistant").join(" ")).toBe("Opus, High thinking");
  await app.press("id:member-@assistant");
  await app.press("id:cli-@assistant"); await app.press("id:cli-@assistant-codex");
  await app.waitUntil(() => puts.length === 1);
  expect(puts[0]).toEqual({ assistant: { cli: "codex", model: "", effort: "" } });
  await app.waitFor("id:model-codex-@assistant");
  expect(app.texts("id:member-summary-@assistant").join(" ")).toBe("Codex");
  expect([app.count("id:model-claude-@assistant"), app.count("id:effort-claude-@assistant"), app.count("id:model-agy-@assistant")]).toEqual([0, 0, 0]);
  await app.type("id:model-codex-@assistant", "gpt-5.5-codex");
  await app.press("id:model-codex-@assistant-save");
  await app.waitUntil(() => puts.length === 2);
  await app.press("id:effort-codex-@assistant"); await app.press("id:effort-codex-@assistant-high");
  await app.waitUntil(() => puts.length === 3);
  expect(puts.slice(1)).toEqual([{ assistant: { cli: "codex", model: "gpt-5.5-codex" } }, { assistant: { cli: "codex", effort: "high" } }]);
  await app.waitUntil(() => app.texts("id:member-summary-@assistant").join(" ") === "Codex, gpt-5.5-codex, High thinking");
  await app.press("id:cli-@assistant"); await app.press("id:cli-@assistant-claude");
  await app.waitUntil(() => puts.length === 4);
  expect(puts[3]).toEqual({ assistant: { cli: "claude", model: "", effort: "" } });
  await app.press("id:model-claude-@assistant"); await app.press("id:model-claude-@assistant-haiku");
  await app.waitUntil(() => puts.length === 5);
  expect(puts[4]).toEqual({ assistant: { cli: "claude", model: "haiku" } });
  app.dispose();
});

test("phone: the chat assistant's page has the same rows", async () => {
  const puts: any[] = [];
  const app = await open("../App.tsx", { storage: STORAGE, network: server(puts, newer()), width: 390, height: 844, platform: "ios" });
  await app.waitFor("id:page-team-open"); await app.press("id:page-team-open"); await app.press("id:settings-section-members"); await app.press("id:member-@assistant");
  await app.waitFor("id:cli-@assistant-agy");
  expect(app.count("id:model-claude-@assistant-opus")).toBe(1);
  await app.press("id:cli-@assistant-agy");
  await app.waitUntil(() => puts.length === 1);
  expect(puts).toEqual([{ assistant: { cli: "agy", model: "", effort: "" } }]);
  await app.waitFor("id:model-agy-@assistant");
  expect(app.count("id:effort-agy-@assistant-max")).toBe(1);
  expect(app.count("id:model-claude-@assistant-opus")).toBe(0);
  app.dispose();
});

test("a primary that knows neither Antigravity nor another CLI for the assistant shows what it always did", async () => {
  const app = await open("../App.tsx", { storage: STORAGE, network: server([]), width: 1200, height: 900, platform: "macos" });
  await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-members");
  await app.press("id:member-@assistant");
  await app.waitFor("id:model-claude-@assistant");
  expect(app.count("id:effort-claude-@assistant")).toBe(1);
  expect(app.count("id:cli-@assistant")).toBe(0);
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
  // an older primary: no Antigravity, no CLI for the assistant
  const old = settingsShown({ ...view(), current: { assistant: { effort: "low" }, clis: { codex: { effort: "high" } } } });
  expect(assistantCli(old)).toBe("claude");
  expect(runSummary(old, ASSISTANT)).toBe("Sonnet 5.6, Low thinking");
  expect([runWithOf(old, EVERYONE, "codex"), runWithOf(old, EVERYONE, "agy"), runWithOf(old, "lead", "agy")]).toEqual([{ effort: "high" }, {}, {}]);
  const v = settingsShown({ ...newer({ assistant: { cli: "claude", model: "opus", effort: "high" } }), current: { assistant: { cli: "agy" }, clis: { agy: { model: "gemini-4-neon" }, members: { lead: { agy: { effort: "max" } } } } } });
  expect([runWithOf(v, EVERYONE, "agy"), runWithOf(v, "lead", "agy")]).toEqual([{ model: "gemini-4-neon" }, { effort: "max" }]);
  // the model reported for Claude is not Antigravity's
  expect([runWithOf(v, ASSISTANT, "agy").model, runWithOf(v, ASSISTANT, "claude")]).toEqual([undefined, {}]);
  expect(runSummary(v, ASSISTANT)).toBe("Antigravity");
});
