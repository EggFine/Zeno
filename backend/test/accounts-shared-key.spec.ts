// A subscription parked for login stayed parked after the owner shared a setup-token in Settings → Keys: the shared token
// never touches .credentials.json, so huacnlee-omarchy-lb ran without its subscription for a day and chat reported
// "No Claude account available" as soon as the API key hit its limit (T-12665, 2026-12-02).
import { beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { accounts, pendingLoginIds, reportFailure, retryLogins, sharedKeyId, usable } from "../src/accounts";
import { HOME_DIR, P } from "../src/core";
import * as notifications from "../src/notify";
import { _resetSecretCache, sharedSecrets } from "../src/secrets";

const dir = mkdtempSync(join(tmpdir(), "shared-key-"));
mkdirSync(P("journal"), { recursive: true });
const cfg = { accounts: [{ cli: "claude", name: "shared-sub", dir: join(dir, "shared-sub") }], server: { token: "t" }, cloud: { url: "http://hub.test" } } as any;
const share = async (values: Record<string, string>) => {
  _resetSecretCache();
  await sharedSecrets(cfg, (async () => Response.json({ values })) as any);
};
const STATE = join(HOME_DIR, "accounts", "state.json");
const park = (st: object) => {
  const s = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { accounts: {}, seq: 0 };
  s.accounts["claude-shared-sub"] = st;
  mkdirSync(join(HOME_DIR, "accounts"), { recursive: true });
  writeFileSync(STATE, JSON.stringify(s));
};

beforeEach(() => _resetSecretCache());

test("a login flag from before a shared token was added clears once the token is there", async () => {
  park({ needs_login: true, login_fails: 7 });
  const [a] = accounts(cfg, "claude");
  await share({});
  expect(usable(a)).toBe(false);
  await share({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-new" });
  expect(usable(a)).toBe(true);
  expect(usable(a)).toBe(true); // cleared for good, not just once
});

test("a rejected shared token parks the account without a login, until the token is replaced", async () => {
  await share({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-old" });
  const [a] = accounts(cfg, "claude");
  await reportFailure(a, "auth", "OAuth token has expired", cfg);
  expect(pendingLoginIds().size).toBe(0);
  expect(usable(a)).toBe(false);
  await share({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-fresh" });
  expect(usable(a)).toBe(true);
});

test("a limit on one shared API key does not outlive the key", async () => {
  const api = { cli: "claude", name: "shared-sub", dir: "", auth: "api" as const };
  await share({ ANTHROPIC_API_KEY: "k1" });
  park({ cooldown_until: new Date(Date.now() + 3600_000).toISOString(), key: sharedKeyId(api) });
  expect(usable(api)).toBe(false);
  await share({ ANTHROPIC_API_KEY: "k2" });
  expect(usable(api)).toBe(true);
});

test("a restart keeps a limit: shared keys not fetched yet are unknown, not changed (T-17686)", async () => {
  const api = { cli: "claude", name: "shared-sub", dir: "", auth: "api" as const };
  await share({ ANTHROPIC_API_KEY: "k1" });
  park({ cooldown_until: new Date(Date.now() + 3600_000).toISOString(), key: sharedKeyId(api) });
  _resetSecretCache(); // a new process: the daemon after an update, or any `zeno` command
  expect(usable(api)).toBe(false);
  await sharedSecrets(cfg, (async () => new Response("", { status: 503 })) as any); // the hub does not answer
  expect(usable(api)).toBe(false);
  await share({ ANTHROPIC_API_KEY: "k1" });
  expect(usable(api)).toBe(false);
  await share({ ANTHROPIC_API_KEY: "k2" });
  expect(usable(api)).toBe(true);
});

test("a restart sends no login link for an account parked on a shared token", async () => {
  // auth is explicit: a shell with gateway variables would otherwise make it a gateway account, which never gets a link
  const cfg = { accounts: [{ cli: "claude", name: "shared-sub", dir: join(dir, "shared-sub"), auth: "oauth" }], server: { token: "t" }, cloud: { url: "http://hub.test" } } as any;
  const [a] = accounts(cfg, "claude");
  await share({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-old" });
  park({ needs_login: true, key: sharedKeyId(a) });
  const which = spyOn(Bun, "which").mockImplementation((cli) => cli === "claude" ? "/fake/claude" : null);
  const spawn = spyOn(Bun, "spawn").mockImplementation(() => { throw new Error("no login may start"); });
  try {
    await retryLogins(cfg);
    _resetSecretCache();
    await retryLogins(cfg);
    expect(spawn).not.toHaveBeenCalled();
  } finally { which.mockRestore(); spawn.mockRestore(); }
});

test("the fingerprint never carries the secret", () => {
  const a = { cli: "claude", name: "x", dir: "" };
  const id = sharedKeyId(a, { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-secret" });
  expect(id).not.toBe("");
  expect(id).not.toContain("secret");
  expect(sharedKeyId(a, {})).toBe("");
});

import { byPriority } from "../src/accounts";
import { accountPrefsPatch } from "../src/server";
test("accounts are ordered by owner priority, then subscriptions before API keys", () => {
  const list = [
    { cli: "claude", name: "default", dir: "", auth: "oauth" as const },
    { cli: "claude", name: "api", dir: "", auth: "api" as const },
    { cli: "claude", name: "work", dir: "", auth: "oauth" as const, shared: "WORK" },
  ];
  expect(byPriority(list, {}).map((a) => a.name)).toEqual(["default", "work", "api"]);
  expect(byPriority(list, { claude_accounts: { work: { priority: 5 } } }).map((a) => a.name)).toEqual(["work", "default", "api"]);
  expect(byPriority(list, { claude_accounts: { api: { priority: 1 } } }).map((a) => a.name)).toEqual(["api", "default", "work"]);
  // Codex accounts take their priority from "codex.<name>", never from a Claude account's same name
  const codex = [{ cli: "codex", name: "default", dir: "" }, { cli: "codex", name: "work", dir: "/x" }] as any;
  expect(byPriority(codex, { claude_accounts: { "codex.work": { priority: 2 }, default: { priority: 9 } } }).map((a: any) => a.name)).toEqual(["work", "default"]);
});
test("account prefs are sanitized", () => {
  expect(accountPrefsPatch({ work: { label: "  Work  ", priority: 300 }, "Bad Name": { label: "x" }, api: { priority: null } }))
    .toEqual({ work: { label: "Work", priority: 99 }, api: { priority: 0 } });
  // the on/off switch is a boolean or nothing, and saving only it leaves the label and priority alone
  expect(accountPrefsPatch({ work: { enabled: false }, api: { enabled: "no" } })).toEqual({ work: { enabled: false }, api: {} });
});

test("the way out that a quota notice names is one that helps", async () => {
  const said: string[] = [], notify = spyOn(notifications, "notify").mockImplementation((async (t: string) => { said.push(t); return []; }) as any);
  try {
    const [a] = accounts(cfg, "claude");
    for (const values of [{ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-team" }, {}] as Record<string, string>[]) {
      await share(values);
      park({});
      await reportFailure(a, "quota", "You've hit your weekly limit, try again in 90h", cfg);
    }
    expect(said.map((t) => t.includes("claude /login"))).toEqual([false, true]); // the shared token outranks a login
  } finally { notify.mockRestore(); }
});

// A named account of the settings, or one on the shared token or key, has nothing to do with the machine's own Claude login, which
// Claude Code writes anew every few hours to renew it. Each time a weekly limit was tried, hit and told to the owner again.
test.skipIf(process.platform === "win32")("renewing the machine's own login does not end the limit of an account from the settings", () => {
  const home = mkdtempSync(join(tmpdir(), "own-login-")), login = join(home, ".claude", ".credentials.json");
  mkdirSync(join(home, ".claude"));
  writeFileSync(login, "{}");
  const proc = Bun.spawnSync([process.execPath, "--preload", "./test/preload.ts", "--eval", `
    const { accounts, allAccounts, reportFailure, usable } = await import("./src/accounts"), { HOME_DIR, P } = await import("./src/core");
    const { sharedSecrets, _resetSecretCache } = await import("./src/secrets"), fs = await import("node:fs");
    fs.mkdirSync(P("journal"), { recursive: true });
    const cfg = { cloud: { url: "https://hub.test" }, server: { token: "t" }, clis: { preference: ["claude"] }, notify: {} };
    const out = {}, limit = "You've hit your weekly limit, try again in 90h";
    let at = Date.now();
    const renew = () => { at += 60_000; fs.utimesSync(${JSON.stringify(login)}, new Date(at), new Date(at)); };
    const check = async (values, name) => {
      fs.rmSync(HOME_DIR + "/accounts/state.json", { force: true });
      _resetSecretCache();
      await sharedSecrets(cfg, async () => Response.json({ values }));
      const a = allAccounts(cfg, "claude").find((x) => x.name === name);
      await reportFailure(a, "quota", limit, cfg);
      const before = usable(a);
      renew();
      const after = usable(a);
      _resetSecretCache(); // a restart: the shared keys are not read yet
      return [before, after, usable(a)];
    };
    out.named = await check({ CLAUDE_ACCOUNT_WORK_TOKEN: "sk-ant-oat01-work" }, "work");
    out.namedKey = await check({ CLAUDE_ACCOUNT_GW_API_KEY: "k" }, "gw");
    out.shared = await check({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-team" }, "default");
    out.sharedKey = await check({ ANTHROPIC_API_KEY: "k" }, "api");
    fs.writeFileSync(${JSON.stringify(join(home, ".claude", "settings.json"))}, JSON.stringify({ env: { _ANTHROPIC_API_KEY: "parked" } }));
    out.machineKey = await check({}, "api");
    out.own = await check({}, "default");
    console.log("RESULT " + JSON.stringify(out));
    process.exit(0);`],
    { cwd: resolve(import.meta.dir, ".."), env: { PATH: "/usr/bin:/bin", TMPDIR: tmpdir(), HOME: home, CLAUDE_CONFIG_DIR: "" }, stdout: "pipe", stderr: "pipe" });
  const line = proc.stdout.toString().split("\n").find((l) => l.startsWith("RESULT "));
  const parked = [false, false, false];
  expect(line ? JSON.parse(line.slice(7)) : proc.stderr.toString()).toEqual({ named: parked, namedKey: parked, shared: parked, sharedKey: parked, machineKey: parked,
    own: [false, true, true] }); // the machine's own account is tried again, as before: the owner may have switched it
});
