/** How much of an AI subscription is used, and when it starts over: on the computer's page and in Settings, AI accounts. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787", WEEK = 10080;
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const WIDE = { width: 1280, height: 900, platform: "macos" } as const;
const host = (name: string, accounts: object[], o: object = {}) => ({ host: name, caps: [], seen: inHours(0), busy: 0, clis: ["claude", "codex"], accounts, running: [], recent: [], ...o });
const own = (cli: string, identity: string, quota?: object[], o: object = {}) => ({ cli, name: "default", auth: "oauth", mode: "auto", state: "ok", active: true, identity, quota, ...o });

function start(hosts: object[], secrets: object[] = [], o: object = {}) {
  return open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": "en" }, ...WIDE, ...o,
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts } },
      [`GET ${URL}/api/settings`]: { body: { current: {}, effective: { agents: [], routines: [] }, options: { clis: [["claude"]], autonomy: [] } } },
      [`GET ${URL}/api/secrets`]: { body: { secrets } },
      [`POST ${URL}/api/secrets/reveal`]: { body: { values: {} } },
    },
  } as any);
}
type App = Awaited<ReturnType<typeof open>>;
const accounts = async (app: App) => { await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-claude"); await app.waitFor("id:account-codex.default"); };

test("a computer's page says how much of each subscription is used and when it starts over", async () => {
  const app = await start([host("studio", [
    own("claude", "me@example.com", [{ mins: 300, used: 20, resets: inHours(-1) }, { mins: WEEK, used: 93, resets: inHours(5) }, { mins: WEEK, model: "Opus", used: 41, resets: inHours(5) }]),
    own("codex", "me@example.com"),
  ], { primary: true })]);
  await app.waitFor("id:machine-studio"); await app.press("id:machine-studio");
  await app.waitFor("id:quota-claude-default");
  expect(app.shows("id:quota-claude-default >> text:Weekly limit")).toBe(true);
  expect(app.shows("id:quota-claude-default >> text:Weekly limit, Opus")).toBe(true);
  expect(app.count("id:quota-claude-default >> text:/^93% used, resets /")).toBe(1);
  // a window that has started over since it was read says nothing, and neither does an AI that did not tell
  expect(app.count("text:5-hour limit")).toBe(0);
  expect(app.count("id:quota-codex-default")).toBe(0);
});

test("Settings lists the computers' own Claude sign-in with its quota, once for one account on two computers", async () => {
  const week = (used: number, h = 50) => [{ mins: WEEK, used, resets: inHours(h) }];
  const app = await start([
    host("studio", [own("claude", "me@example.com", week(60)), own("codex", "a@example.com", week(10))], { primary: true }),
    host("linux-box", [own("claude", "me@example.com", week(64)), own("codex", "b@example.com", week(80))]),
  ]);
  await accounts(app);
  expect(app.shows("id:account-default >> text:/Claude, each computer's own login/")).toBe(true);
  expect(app.count("id:account-quota-default")).toBe(1);
  expect(app.count("id:account-quota-default >> text:/^64% used, resets /")).toBe(1);
  // two different Codex accounts: each under its computer's name, no email
  expect(app.count("id:account-quota-codex.default")).toBe(2);
  for (const name of ["studio", "linux-box"]) expect(app.count(`id:account-codex.default >> text:${name}`)).toBe(1);
  expect(app.count("text:/example\\.com/")).toBe(0);
});

test("a shared token stands for the computers' own sign-in, and a sign-in nobody made is not listed beside other accounts", async () => {
  const signedOut = own("claude", "", undefined, { state: "login", active: false });
  const key = (name: string) => ({ name, updated: "2026-12-01T00:00:00Z" });
  const shared = await start([host("studio", [own("claude", "Subscription token", [{ mins: WEEK, used: 30 }])], { primary: true })], [key("CLAUDE_CODE_OAUTH_TOKEN")]);
  await accounts(shared);
  await shared.waitFor("id:account-default >> text:/Claude subscription token/");
  expect(shared.count("id:account-default")).toBe(1);
  expect(shared.count("id:account-quota-default >> text:30% used")).toBe(1);
  const named = await start([host("studio", [signedOut], { primary: true })], [key("CLAUDE_ACCOUNT_GW_API_KEY")]);
  await accounts(named);
  await named.waitFor("id:account-gw");
  expect(named.count("id:account-default")).toBe(0);
});
