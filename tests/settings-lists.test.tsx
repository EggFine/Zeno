// A list in the settings is saved whole. What is changed in it goes onto the list as it is on the server at that moment: what another
// device added stays, and nothing is saved when the list cannot be read.
import { expect, open, test } from "nsh/test";

const URL = "http://hub.test:8787";
const mcp = (name: string) => ({ name, type: "http", url: `https://${name}.example.com/mcp`, headers: {}, enabled: true });
const command = (name: string) => ({ name, text: `Write the ${name} report` });

/** The server's settings and allow-list. `down`: they cannot be read. */
function server(down = false) {
  const s = { down, current: { commands: [command("daily")], mcp_servers: [mcp("linear")], github: { repos: ["acme/app"] } } as any, allowed: ["203.0.113.7"], saves: 0 };
  const view = () => ({ current: s.current, effective: { agents: [], autonomy: "onboarding", routines: [], max_parallel: 2, github: { repos: s.current.github.repos, default_merge_method: "squash" } }, options: { clis: [], autonomy: [] } });
  const allow = () => ({ entries: s.allowed.map((value) => ({ value, mine: false })), on: true, ip: "", allowed: true, machines: [], pending: null });
  const busy = { status: 503, body: { error: "busy" } };
  const network = {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/settings`]: () => (s.down ? busy : { body: view() }),
    [`PUT ${URL}/api/settings`]: (r: { body?: string | null }) => { const p = JSON.parse(r.body!); s.saves++; s.current = { ...s.current, ...p, github: { ...s.current.github, ...p.github } }; return { body: view() }; },
    [`GET ${URL}/api/allow-ips`]: () => (s.down ? busy : { body: allow() }),
    [`PUT ${URL}/api/allow-ips`]: (r: { body?: string | null }) => { s.saves++; s.allowed = JSON.parse(r.body!).entries; return { body: allow() }; },
  };
  return { s, network };
}
const settings = async (network: any, tab: string) => {
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok" }, width: 1200, height: 800, platform: "macos", network });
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

for (const p of pages) {
  test(`${p.tab}: what is added goes beside what another device added since`, async () => {
    const { s, network } = server(), app = await settings(network, p.tab);
    await app.waitFor(p.shown);
    p.elsewhere(s);
    await p.add(app);
    await app.waitUntil(() => s.saves > 0);
    expect(p.names(s)).toEqual([p.before, p.other, p.added]);
  });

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
