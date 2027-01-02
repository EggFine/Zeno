// A list in the settings is saved whole. What is changed in it goes onto the list as it is on the server at that moment: what another
// device added stays, and nothing is saved when the list cannot be read.
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";
const mcp = (name: string) => ({ name, type: "http", url: `https://${name}.example.com/mcp`, headers: {}, enabled: true });
const command = (name: string) => ({ name, text: `Write the ${name} report` });

const watched = (...channels: string[]) => [{ id: "g1", name: "Acme", channels }];
/** What is changed (`c`) laid over the saved (`a`), as the server does it: a list replaces the saved one. */
const over = (a: any, c: any): any => { const o = { ...a }; for (const [k, v] of Object.entries(c)) o[k] = v && typeof v === "object" && !Array.isArray(v) ? over(o[k], v) : v; return o; };

/** The server's settings and allow-list. `down`: they cannot be read; `empty`: no computer has reported any yet; `slow`: a saved
 *  allow-list waits for the primary to apply it, and until then the server's entries are the old ones; `lost`: the next save goes
 *  through but its answer does not arrive; `refuse`: an allow-list is not taken. */
function server(down = false) {
  const s = { down, empty: false, slow: false, lost: false, refuse: false, current: { commands: [command("daily")], mcp_servers: [mcp("linear")], github: { repos: ["acme/app"] }, slack: { channels: ["C0000DAILY1"] }, discord: { guilds: watched("help") } } as any, allowed: ["203.0.113.7"], pending: null as null | { value: string; at: number }, saves: 0 };
  const view = () => s.empty ? { current: {}, effective: {}, options: {} } : ({ current: s.current, effective: { agents: [], autonomy: "onboarding", routines: [], max_parallel: 2, github: { repos: s.current.github.repos, default_merge_method: "squash" },
    slack: { state: "connected", received: 0, replied: 0, waiting: 0, manifest: {}, rules: { enabled: true, channels: [], daily_limit: 5, signature: "" } },
    discord: { state: "connected", app: "1", permissions: "0", received: 0, replied: 0, waiting: 0, rules: { enabled: true, guilds: [], daily_limit: 5, signature: "", keywords: [] }, guilds: [{ id: "g1", name: "Acme", channels: ["help", "bugs", "ideas"].map((id) => ({ id, name: id })) }] } }, options: { clis: [], autonomy: [] } });
  const allow = () => ({ entries: s.allowed.map((value) => ({ value, mine: false })), on: true, ip: "", allowed: true, machines: [], pending: s.pending });
  const busy = { status: 503, body: { error: "busy" } };
  const network = {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/settings`]: () => (s.down ? busy : { body: view() }),
    [`PUT ${URL}/api/settings`]: (r: { body?: string | null }) => { const p = JSON.parse(r.body!); s.saves++; s.current = over(s.current, p); if (s.lost) { s.lost = false; return busy; } return { body: view() }; },
    [`GET ${URL}/api/allow-ips`]: () => (s.down ? busy : { body: allow() }),
    [`PUT ${URL}/api/allow-ips`]: (r: { body?: string | null }) => { if (s.refuse) return { status: 400, body: { error: "would lock you out", code: "self", ips: [] } }; s.saves++; const { entries } = JSON.parse(r.body!); if (s.slow) s.pending = { value: entries.join(","), at: Date.now() }; else s.allowed = entries; return { body: allow() }; },
  };
  return { s, network };
}
const settings = async (network: any, tab: string) => {
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok" }, width: 1200, height: 800, platform: "macos", network });
  await app.waitFor("id:user-menu");
  await app.press("id:user-menu"); await app.press("id:settings"); await app.press(`id:settings-tab-${tab}`);
  return app;
};
type App = Awaited<ReturnType<typeof settings>>;

/** One thing added on each page, and the list on the server it goes into. `shown`: the list has been read. */
const pages: { tab: string; shown: string; add: (app: App) => Promise<void>; names: (s: ReturnType<typeof server>["s"]) => string[]; before: string; added: string; elsewhere: (s: ReturnType<typeof server>["s"]) => void; other: string }[] = [
  { tab: "commands", shown: "text:/daily/", before: "daily", added: "standup", other: "weekly", names: (s) => s.current.commands.map((c: any) => c.name), elsewhere: (s) => { s.current = { ...s.current, commands: [...s.current.commands, command("weekly")] }; },
    add: async (app) => { await app.press("id:command-new"); await app.type("id:command-name", "standup"); await app.type("id:command-text", "What is everyone at?"); await app.press("id:command-save"); } },
  { tab: "mcp", shown: "id:mcp-row-linear", before: "linear", added: "github", other: "figma", names: (s) => s.current.mcp_servers.map((c: any) => c.name), elsewhere: (s) => { s.current = { ...s.current, mcp_servers: [...s.current.mcp_servers, mcp("figma")] }; },
    add: async (app) => { await app.press("id:mcp-new"); await app.type("id:mcp-name", "github"); await app.type("id:mcp-command", "npx -y server-github"); await app.press("id:mcp-save"); } },
  { tab: "github", shown: "text:acme/app", before: "acme/app", added: "acme/docs", other: "acme/web", names: (s) => s.current.github.repos, elsewhere: (s) => { s.current = { ...s.current, github: { repos: [...s.current.github.repos, "acme/web"] } }; },
    add: async (app) => { await app.type("id:github-repo-input", "acme/docs"); await app.press("id:github-repo-add"); } },
  { tab: "account", shown: "id:allow-row-203.0.113.7", before: "203.0.113.7", added: "192.0.2.44", other: "198.51.100.0/24", names: (s) => s.allowed, elsewhere: (s) => { s.allowed = [...s.allowed, "198.51.100.0/24"]; },
    add: async (app) => { await app.press("id:allow-add"); await app.type("id:allow-entry", "192.0.2.44"); await app.press("id:allow-confirm"); await app.press("id:allow-save"); } },
];
const channels: typeof pages = [
  { tab: "slack", shown: "id:slack-channel-C0000DAILY1", before: "C0000DAILY1", added: "C0000STAND1", other: "C0000WEEKLY1", names: (s) => s.current.slack.channels, elsewhere: (s) => { s.current = over(s.current, { slack: { channels: [...s.current.slack.channels, "C0000WEEKLY1"] } }); },
    add: async (app) => { await app.press("id:slack-channel-add"); await app.type("id:slack-channel-entry", "C0000STAND1"); await app.press("id:slack-channel-confirm"); } },
  { tab: "discord", shown: "id:discord-channel-help", before: "help", added: "ideas", other: "bugs", names: (s) => s.current.discord.guilds[0].channels, elsewhere: (s) => { s.current = over(s.current, { discord: { guilds: watched("help", "bugs") } }); },
    add: async (app) => { await app.press("id:discord-add-g1"); await app.press("id:discord-add-ideas"); } },
];

for (const p of [...pages, ...channels]) {
  test(`${p.tab}: what is added goes beside what another device added since`, async () => {
    const { s, network } = server(), app = await settings(network, p.tab);
    await app.waitFor(p.shown);
    p.elsewhere(s);
    await p.add(app);
    await app.waitUntil(() => s.saves > 0);
    expect(p.names(s)).toEqual([p.before, p.other, p.added]);
  });
}
for (const p of pages) {
  test(`${p.tab}: nothing is saved while the list cannot be read, and it says so`, async () => {
    const { s, network } = server(true), app = await settings(network, p.tab);
    await p.add(app);
    await app.waitFor("text:/Nothing was changed|什么都没改/");
    expect([s.saves, p.names(s)]).toEqual([0, [p.before]]);
  });
}

test("a command or server that another device gave the same name meanwhile is not overwritten", async () => {
  const { s, network } = server(), app = await settings(network, "commands");
  await app.waitFor("id:command-new");
  s.current = { ...s.current, commands: [...s.current.commands, { name: "standup", text: "Theirs" }] };
  await pages[0]!.add(app);
  await app.waitFor("text:/already exists|已经有一条/");
  expect([s.saves, s.current.commands.map((c: any) => c.text)]).toEqual([0, ["Write the daily report", "Theirs"]]);
});

test("an address saved while another is still being applied goes beside it, and one taken off stays off", async () => {
  const { s, network } = server(), app = await settings(network, "account");
  s.slow = true;
  await app.waitFor("id:allow-row-203.0.113.7");
  const add = async (ip: string) => { await app.press("id:allow-add"); await app.type("id:allow-entry", ip); await app.press("id:allow-confirm"); await app.press("id:allow-save"); };
  await add("192.0.2.44");
  await app.waitUntil(() => s.saves === 1);
  await app.waitFor("id:allow-pending");
  await add("192.0.2.55");
  await app.waitUntil(() => s.saves === 2);
  expect(s.pending!.value).toBe("203.0.113.7,192.0.2.44,192.0.2.55");
  await app.waitUntil(() => !app.shows("id:allow-save"));
  await app.press("id:allow-remove-192.0.2.44");
  await app.press("id:allow-save");
  await app.waitUntil(() => s.saves === 3);
  expect(s.pending!.value).toBe("203.0.113.7,192.0.2.55");
});

test("a notification switch changes that one only: quiet hours set on another device stay", async () => {
  const { s, network } = server(), app = await settings(network, "notify");
  await app.waitFor("id:notify-result");
  const quiet_hours = { start: "22:00", end: "08:00" };
  s.current = { ...s.current, notify_prefs: { kinds: { menu: false }, quiet_hours, tz: "UTC" } };
  await app.press("id:notify-result");
  await app.waitUntil(() => s.saves > 0);
  expect(s.current.notify_prefs).toEqual({ kinds: { menu: false, result: false }, quiet_hours, tz: "UTC" });
});

test("the first notification switch saves the time zone along, which security mails use too", async () => {
  const { s, network } = server(), app = await settings(network, "notify");
  await app.waitFor("id:notify-result");
  await app.press("id:notify-result");
  await app.waitUntil(() => s.saves > 0);
  expect([s.current.notify_prefs.kinds, typeof s.current.notify_prefs.tz]).toEqual([{ result: false }, "string"]);
});

test("a refused address does not leave another device's list at Applying…", async () => {
  const { s, network } = server(), app = await settings(network, "account");
  await app.waitFor("id:allow-row-203.0.113.7");
  s.pending = { value: "203.0.113.7,192.0.2.44", at: Date.now() }; s.refuse = true; // the other device's, still on its way
  await app.press("id:allow-remove-203.0.113.7");
  await app.press("id:allow-save");
  await app.waitFor("id:allow-note");
  await app.waitFor("id:allow-pending");
  s.allowed = s.pending.value.split(","); s.pending = null;
  await app.waitUntil(() => !app.shows("id:allow-pending"), { timeout: 10_000 });
});

/** Saves, loses the answer, and presses Save again: the form closes, as what it holds is on the list. */
const again = async (app: App, s: ReturnType<typeof server>["s"], save: string, press: () => Promise<void>) => {
  s.lost = true;
  await press();
  await app.waitFor("text:/503/");
  expect(app.shows(save)).toBe(true);
  await app.press(save);
  await app.waitUntil(() => !app.shows(save));
};
for (const p of pages.slice(0, 2)) {
  const row = p.tab === "commands" ? "command" : "mcp", save = `id:${row}-save`;
  test(`${p.tab}: one whose save went through but was never answered is not refused when saved again`, async () => {
    const { s, network } = server(), app = await settings(network, p.tab);
    await app.waitFor(p.shown);
    await again(app, s, save, () => p.add(app));
    expect(p.names(s)).toEqual([p.before, p.added]);
  });

  test(`${p.tab}: nor is one that was given another name`, async () => {
    const { s, network } = server(), app = await settings(network, p.tab);
    await app.waitFor(p.shown);
    await app.press(p.tab === "commands" ? "id:command-row-daily" : "label:Edit MCP server linear");
    await app.waitFor(save);
    await again(app, s, save, async () => { await app.clear(`id:${row}-name`); await app.type(`id:${row}-name`, "renamed"); await app.press(save); });
    expect(p.names(s)).toEqual(["renamed"]);
  });
}

test("a command deleted on another device is not put back by an edit; what was typed can be added as a new one", async () => {
  const { s, network } = server(), app = await settings(network, "commands");
  await app.press("id:command-row-daily");
  await app.waitFor("id:command-save");
  s.current = { ...s.current, commands: [command("day")] };
  await app.clear("id:command-text"); await app.type("id:command-text", "Mine");
  await app.press("id:command-save");
  await app.waitFor("id:command-note");
  expect([s.saves, app.texts().some((t) => /was deleted or renamed on another device/.test(t)), app.value("id:command-text")]).toEqual([0, true, "Mine"]);
  await app.press("id:command-save");
  await app.waitUntil(() => s.saves === 1);
  expect(s.current.commands.map((c: any) => c.name)).toEqual(["day", "daily"]);
});

test("an MCP server deleted on another device is not put back by its switch or an edit", async () => {
  const { s, network } = server(), app = await settings(network, "mcp");
  await app.waitFor("id:mcp-row-linear");
  await app.press("label:Edit MCP server linear");
  await app.waitFor("id:mcp-save");
  s.current = { ...s.current, mcp_servers: [mcp("figma")] };
  await app.press("id:mcp-save");
  await app.waitFor("id:mcp-note");
  await app.keyboard.press("escape");
  await app.waitFor("id:mcp-row-figma");
  s.current = { ...s.current, mcp_servers: [mcp("sentry")] };
  await app.press("id:mcp-enabled-figma");
  await app.waitFor("id:mcp-row-sentry");
  expect([s.saves, app.shows("id:settings-toast-failed"), s.current.mcp_servers.map((c: any) => c.name)]).toEqual([0, true, ["sentry"]]);
});

test("before any computer has reported, a change says so, and can be made once one has", async () => {
  const { s, network } = server();
  s.empty = true;
  const app = await settings(network, "commands");
  await pages[0]!.add(app);
  await app.waitFor("text:/Nothing was changed/");
  expect(s.saves).toBe(0);
  s.empty = false;
  await app.press("id:command-save");
  await app.waitUntil(() => s.saves === 1);
  expect(pages[0]!.names(s)).toEqual(["daily", "standup"]);
});
