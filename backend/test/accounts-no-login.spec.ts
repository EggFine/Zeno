// An owner who entered a Claude token or key in Settings was still asked to log in to Claude Code: the machine's own login
// was always listed, first, whether or not anyone had ever signed in there.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { accounts, accountsInfo, allAccounts, claudeSignedIn, pendingLoginIds, startLogin } from "../src/accounts";
import { HOME_DIR } from "../src/core";
import { signIn } from "../src/medic";
import { _resetSecretCache, sharedSecrets } from "../src/secrets";

const cfg = { server: { token: "t" }, cloud: { url: "http://hub.test" } } as any;
const share = async (values: Record<string, string>) => { _resetSecretCache(); await sharedSecrets(cfg, (async () => Response.json({ values })) as any); };
const names = () => allAccounts(cfg, "claude").map((a) => a.name);
const machine = { cli: "claude", name: "default", dir: "", default: true };
const VARS = ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"];
const before = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
let dir = "";

beforeEach(() => {
  for (const k of VARS) delete process.env[k];
  dir = mkdtempSync(join(tmpdir(), "claude-dir-"));
  process.env.CLAUDE_CONFIG_DIR = dir; // no login in there, whoever runs this suite
  rmSync(join(HOME_DIR, "accounts", "state.json"), { force: true });
  _resetSecretCache();
});
afterEach(() => { _resetSecretCache(); for (const k of VARS) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; });

// the default login is found in the real home too (settings.json, the Keychain), so these need a machine without one
const bare = !claudeSignedIn({ ...machine }, {}, homedir());

test.if(bare)("with a token or key entered, a machine nobody signed in on uses only that", async () => {
  await share({ CLAUDE_ACCOUNT_WORK_TOKEN: "sk-ant-oat-x" });
  expect(names()).toEqual(["work"]);
  expect(accounts(cfg, "claude").map((a) => a.name)).toEqual(["work"]);
  expect(accountsInfo(cfg).filter((a) => a.cli === "claude").map((a) => a.name)).not.toContain("default"); // nor shown in the app
  await share({ ANTHROPIC_API_KEY: "sk-ant-api-x" });
  expect(names()).toEqual(["api"]);
});

test.if(bare)("without any key the machine's login stays, so it can still be asked for", async () => {
  await share({});
  expect(names()).toEqual(["default"]);
});

test.if(bare)("a login on the machine is an account like the others", async () => {
  writeFileSync(join(dir, ".credentials.json"), "{}");
  await share({ CLAUDE_ACCOUNT_WORK_TOKEN: "sk-ant-oat-x" });
  expect(names()).toEqual(["default", "work"]);
});

test.if(bare)("no login link goes out for a machine that has a key", async () => {
  await share({ CLAUDE_ACCOUNT_WORK_TOKEN: "sk-ant-oat-x" });
  await startLogin(machine, cfg);
  expect(pendingLoginIds().size).toBe(0);
});

test("signed in: a credentials file, an account in .claude.json, a key helper or a cloud provider", () => {
  const home = mkdtempSync(join(tmpdir(), "claude-home-")), a = { ...machine, auth: "oauth" as const };
  mkdirSync(join(home, ".claude"));
  if (process.platform !== "darwin") expect(claudeSignedIn(a, {}, home)).toBe(false);
  expect(claudeSignedIn(a, { CLAUDE_CODE_USE_BEDROCK: "1" }, home)).toBe(true);
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ apiKeyHelper: "/bin/key" }));
  expect(claudeSignedIn(a, {}, home)).toBe(true);
  writeFileSync(join(home, ".claude", "settings.json"), "{}");
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "a@example.com" } }));
  expect(claudeSignedIn(a, {}, home)).toBe(true);
});

test.if(bare)("the medic repairs with the entered key too", async () => {
  await share({ CLAUDE_ACCOUNT_WORK_TOKEN: "sk-ant-oat-x" });
  const s = await signIn(cfg, ["claude"]);
  expect(s.cli).toBe("claude");
  expect(s.env.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat-x");
  expect(s.args[0]).toBe("--settings");
});
