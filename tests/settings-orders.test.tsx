// The orders and the lists typed as text in the settings are saved whole as well. What was moved, added or taken out here is done on
// the list as it is on the server at that moment: another device's change of the same minute stays.
import { expect, test } from "nsh/test";
import { open } from "./open";
import { listChange } from "../src/state/lists";

const URL = "http://hub.test:8787";
const KNOWN = ["claude", "codex", "agy"];
/** What is changed (`c`) laid over the saved (`a`), as the server does it: a list replaces the saved one. */
const over = (a: any, c: any): any => { const o = { ...a }; for (const [k, v] of Object.entries(c)) o[k] = v && typeof v === "object" && !Array.isArray(v) ? over(o[k], v) : v; return o; };

/** The server's settings; what another device saves goes through `change` too. */
function server() {
  const s = { saves: 0, current: { clis: { agents: { lead: ["claude", "codex"] }, preference: ["claude", "codex"] }, assistant: { clis: ["claude", "codex"] }, slack: { cli: ["claude", "codex"] },
    discord: { cli: ["claude", "codex"], keywords: ["crash"] }, resources: { work_dirs: ["~/work"] }, gates: { extra: ["Bash(kubectl delete:*)"] }, fleet: { host_tags: { mini: ["ios"] } } } as any };
  const use = { claude: {}, codex: {}, agy: {} }, rules = { enabled: true, daily_limit: 5, signature: "", cli: [] };
  const effective = { agents: [{ id: "lead", about: "Plans the work", clis: ["claude"], autonomy: "assisted", use }], clis: ["claude"], use, assistant: { clis: ["claude"], use }, autonomy: "assisted", routines: [], max_parallel: 2, language: "en",
    work: { timeout_minutes: 60, work_dirs: [], judge: true, idle: { enabled: false, after_minutes: 20 }, blocked: [] }, hosts: [{ host: "mini", priority: 0, tags: [], caps: [] }],
    slack: { state: "connected", received: 0, replied: 0, waiting: 0, manifest: {}, rules: { ...rules, channels: [] } },
    discord: { state: "connected", app: "1", permissions: "0", received: 0, replied: 0, waiting: 0, guilds: [], rules: { ...rules, guilds: [], keywords: [] } } };
  const view = () => ({ current: s.current, effective, options: { clis: [["claude"], ["codex"]], autonomy: ["assisted"], models: { claude: ["opus"], efforts: { claude: ["low"], codex: ["low"], agy: ["low"] }, default: "Opus 5.6", assistant: "Sonnet 5.6" } } });
  const change = (c: object) => { s.current = over(s.current, c); };
  const network = {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
    [`GET ${URL}/api/secrets`]: { body: { secrets: [] } },
    [`GET ${URL}/api/settings`]: () => ({ body: view() }),
    [`PUT ${URL}/api/settings`]: (r: { body?: string | null }) => { change(JSON.parse(r.body!)); s.saves++; return { body: view() }; },
  };
  return { s, change, network };
}
const settings = async (network: any, tab: string) => {
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, width: 1200, height: 900, platform: "macos", network });
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press(`id:settings-tab-${tab}`);
  return app;
};

test("a change of a list, made on the list as it is by then", () => {
  const on = (from: string, to: string, now: string) => listChange([...from], [...to])([...now]).join("");
  expect(on("abc", "cab", "abc")).toBe("cab");
  expect(on("abc", "cab", "abcd")).toBe("cabd"); // c goes before a; the other device's d stays
  expect(on("abc", "cab", "dabc")).toBe("dcab");
  expect(on("abc", "bca", "abcd")).toBe("bcda"); // made the last
  expect(on("ab", "ba", "abc")).toBe("bac");
  expect(on("abc", "cab", "cba")).toBe("bca"); // c before a, in the other device's order
  expect(on("abc", "bca", "bc")).toBe("bc"); // moved here, taken off there: it stays off
  expect(on("ab", "abx", "abc")).toBe("abcx");
  expect(on("ab", "axb", "cab")).toBe("caxb");
  expect(on("ab", "abxy", "abx")).toBe("abxy"); // both added x
  expect(on("abc", "ac", "dabc")).toBe("dac");
  expect(on("ab", "", "abc")).toBe("c");
  expect(on("", "ab", "c")).toBe("cab");
  expect(on("aab", "ab", "aab")).toBe("ab"); // saved twice before: one can be taken out
  expect(on("aab", "aabc", "aab")).toBe("abc");
  for (const to of ["abcd", "dcba", "bd", "cxay", ""]) expect(on("abcd", to, "abcd")).toBe(to); // nothing changed elsewhere: what was made here
});

/** Each order of the AIs: what it is saved as. */
const orders: [id: string, tab: string, save: (clis: string[]) => object, saved: (c: any) => string[]][] = [
  ["lead", "members", (clis) => ({ clis: { agents: { lead: clis } } }), (c) => c.clis.agents.lead],
  ["*", "members", (clis) => ({ clis: { preference: clis } }), (c) => c.clis.preference],
  ["@assistant", "members", (clis) => ({ assistant: { clis } }), (c) => c.assistant.clis],
  ["slack", "slack", (cli) => ({ slack: { cli } }), (c) => c.slack.cli],
  ["discord", "discord", (cli) => ({ discord: { cli } }), (c) => c.discord.cli],
];
for (const [id, tab, save, saved] of orders) test(`${id}: an AI moved up keeps the one another device put on the list`, async () => {
  const { s, change, network } = server(), app = await settings(network, tab);
  if (tab === "members") await app.press(`id:member-${id}`);
  await app.waitFor(`id:ai-${id}-place-codex`);
  change(save(KNOWN));
  await app.drag(`id:ai-${id}-grip-codex`, { y: -60 });
  await app.waitUntil(() => s.saves > 0);
  expect(saved(s.current)).toEqual(["codex", "claude", "agy"]);
  await app.waitFor(`id:ai-${id}-place-agy`); // and the page shows it
});

test("the last AI is not taken off when another device has taken off the others", async () => {
  const { s, change, network } = server(), app = await settings(network, "members");
  await app.press("id:member-lead"); await app.waitFor("id:ai-lead-place-codex");
  change({ clis: { agents: { lead: ["codex"] } } });
  await app.press("id:ai-lead-remove-codex");
  await app.waitFor("text:/Nothing was changed/");
  expect([s.saves, s.current.clis.agents.lead]).toEqual([0, ["codex"]]); // empty it would follow the default again
});

/** Each list typed as text: what stands in the field, what is typed, and what another device makes of the list meanwhile. */
const texts: { id: string; save: string; tab: string; typed: string; elsewhere: object; saved: (c: any) => string[]; both: string[] }[] = [
  { id: "discord-keywords", save: "discord-keywords-save", tab: "discord", typed: "crash, hangs", elsewhere: { discord: { keywords: ["crash", "slow"] } }, saved: (c) => c.discord.keywords, both: ["crash", "slow", "hangs"] },
  { id: "work-dirs", save: "work-dirs-save", tab: "parallel", typed: "~/work\n~/code", elsewhere: { resources: { work_dirs: ["~/work", "~/site"] } }, saved: (c) => c.resources.work_dirs, both: ["~/work", "~/site", "~/code"] },
  { id: "work-blocked", save: "work-blocked-save", tab: "parallel", typed: "kubectl delete\nterraform apply", elsewhere: { gates: { extra: ["Bash(kubectl delete:*)", "Bash(docker push:*)"] } }, saved: (c) => c.gates.extra, both: ["kubectl delete", "docker push", "terraform apply"] },
  { id: "tags-mini", save: "tags-mini-save", tab: "parallel", typed: "ios, bench", elsewhere: { fleet: { host_tags: { mini: ["ios", "gpu"] } } }, saved: (c) => c.fleet.host_tags.mini, both: ["ios", "gpu", "bench"] },
];
for (const t of texts) {
  test(`${t.id}: what is typed goes beside what another device added since`, async () => {
    const { s, change, network } = server(), app = await settings(network, t.tab);
    await app.waitUntil(() => !!app.count(`id:${t.id}`) && app.value(`id:${t.id}`) !== "");
    change(t.elsewhere);
    await app.clear(`id:${t.id}`); await app.type(`id:${t.id}`, t.typed);
    await app.press(`id:${t.save}`);
    await app.waitUntil(() => s.saves > 0);
    expect(t.saved(s.current)).toEqual(t.both);
  });

  test(`${t.id}: also when the page learns of it while the text is still being typed`, async () => {
    const { s, change, network } = server(), app = await settings(network, t.tab);
    await app.waitUntil(() => !!app.count(`id:${t.id}`) && app.value(`id:${t.id}`) !== "");
    await app.clear(`id:${t.id}`); await app.type(`id:${t.id}`, t.typed);
    change(t.elsewhere);
    await app.press(t.tab === "discord" ? "id:discord-enabled" : "id:work-judge"); // saved, and its answer brings the newest settings
    await app.waitUntil(() => s.saves === 1);
    await app.press(`id:${t.save}`);
    await app.waitUntil(() => s.saves === 2);
    expect(t.saved(s.current)).toEqual(t.both);
  });
}
