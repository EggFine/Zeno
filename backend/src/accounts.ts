// Multi-account rotation for Claude Code / Codex + remote-assisted login via Slack/Discord.
// Antigravity (`agy`) has one sign-in per machine, in a store only it can read, and no way to point it at another one.
// Accounts are per machine (credentials never enter the shared data repo):
//   ~/.zeno/accounts/<cli>-<name>/   → CLAUDE_CONFIG_DIR or CODEX_HOME for that account
//   ~/.zeno/accounts/state.json      → cooldowns, auth status, pending logins
import { existsSync, statSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Cfg, AGENT_CLIS, L, P, allowedClis, cliName, cliOrder, failoverAllowed, hm, hostName, journal, list, readDoc, setBeatAccounts, teamClis, unshim, watchClis, HOME_DIR } from "./core";
import { loginReply } from "../../src/state/answers";
import type { QuotaWindow } from "../../src/state/quota";
import { notify } from "./notify";
import { askQuota, keepQuota, keptQuotas, quotaDue, quotaOf } from "./quota";
import { cachedSecrets, secretsLoaded, sharedSecrets } from "./secrets";
import { serverNow } from "./sync";

const HOME = join(HOME_DIR, "accounts");
const STATE = join(HOME, "state.json");

export type Account = { cli: string; name: string; dir: string; default?: boolean; auth?: "oauth" | "api";
  /** A named account from Settings, AI accounts: the <NAME> of its CLAUDE_ACCOUNT_<NAME>_* keys. */ shared?: string };
type AState = { cooldown_until?: string; needs_login?: boolean; last_error?: string; login_id?: string; token?: string; cred?: number; told?: string; login_fails?: number; login_tried?: number; key?: string;
  /** Claude: the machine's own login goes before `token`, as the owner signed in here after it. The token waits for when that
   *  login is refused or gone. */ own?: boolean;
  /** Who was signed in to Claude Code here when the account was parked (machineLogin); "" for nobody, or a login that is refused. */ who?: string;
  /** `cred` of a login on this machine that was refused: until its file is written again it counts as nobody's. */ dead?: number;
  /** When the cooldown was last set, on the server's clock: compared with the owner's switch-on time (AccountPref.on_at). */ limited_at?: string };
type State = { accounts: Record<string, AState>; seq: number; alerted?: Record<string, string>; modes?: Record<string, AuthMode> };

const load = (): State => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { accounts: {}, seq: 0 });
const save = (s: State) => { mkdirSync(HOME, { recursive: true }); writeFileSync(STATE, JSON.stringify(s, null, 2), { mode: 0o600 }); };
const key = (a: Account) => `${a.cli}-${a.name}`;

/** How a machine signs in to a CLI, chosen by the owner on the machine page: "auto" fails over between the
 *  subscription and the API key; "oauth" / "api" pin one, so a run never silently lands on the other. */
export type AuthMode = string; // "auto" | "oauth" | "api" | an account's name
export const AUTH_MODES = ["auto", "oauth", "api"];
/** A mode the owner may pin: auto, a kind, or one account by name. */
export const validMode = (m: unknown): m is AuthMode => typeof m === "string" && /^[\w.-]{1,40}$/.test(m);
/** fleet/auth.json (synced): { "<host>": { "claude": "api" } }. Written by the primary on the owner's request. */
export const AUTH_FILE = () => P("fleet", "auth.json");
export function authModes(): Record<string, Record<string, AuthMode>> {
  try { return JSON.parse(readFileSync(AUTH_FILE(), "utf8")) ?? {}; } catch { return {}; }
}
export function authMode(cfg: Cfg, cli: string, all = authModes()): AuthMode {
  const m = all[hostName(cfg)]?.[cli];
  return validMode(m) ? m : "auto";
}
/** Apply a pinned mode: keep only that kind of account. A pin with no such account changes nothing. */
export function applyMode(list: Account[], mode: AuthMode): Account[] {
  if (mode === "auto") return list;
  const kept = AUTH_MODES.includes(mode) ? list.filter((a) => (a.auth ?? "oauth") === mode) : list.filter((a) => a.name === mode);
  return kept.length ? kept : list;
}

/** Configured accounts; a CLI with none configured uses its normal default login. */
export function accounts(cfg: Cfg, cli: string): Account[] {
  const mode = authMode(cfg, cli);
  const s = load();
  if ((s.modes?.[cli] ?? "auto") !== mode) {
    // the owner just switched this machine: try the chosen account now instead of waiting out an old cooldown
    (s.modes ??= {})[cli] = mode;
    save(s);
    clearCooldown(cfg, cli, mode);
    journal(hostName(cfg), `🔐 ${cli} sign-in switched to ${mode} by the owner`);
  }
  const on = allAccounts(cfg, cli).filter((a) => enabled(a, cfg));
  dropOldLimits(cfg, on);
  return applyMode(on, mode);
}

/** The owner switches an account back on because it has credit again: forget a limit it hit before that. Without this only
 *  a machine that had never hit the limit used the account; the others sat out the old cooldown, until midnight for a
 *  daily budget, with work queued (T-17751). Times are compared, not on/off states, so a machine that slept through the
 *  switch catches up, and a run still holding older settings cannot drop a limit hit since. */
function dropOldLimits(cfg: Cfg, list: Account[]) {
  const prefs = accountPrefs(cfg);
  const s = load();
  let changed = false;
  for (const a of list) {
    const onAt = Date.parse(prefs[prefKey(a)]?.on_at ?? ""), st = s.accounts[key(a)];
    if (!onAt || !st?.cooldown_until || Date.parse(st.limited_at ?? "") > onAt) continue;
    if (Date.parse(st.cooldown_until) > Date.now()) journal(hostName(cfg), `🔐 ${key(a)} was switched back on by the owner: its old cooldown is dropped`);
    s.accounts[key(a)] = { ...st, cooldown_until: undefined, told: undefined };
    changed = true;
  }
  if (changed) save(s);
}

/** The owner's on/off switch for an account (Settings → AI accounts): off parks it on every machine until switched
 *  back on, whatever its quota. A pin on a switched-off account falls back to the others, like a pin on a missing one. */
export const enabled = (a: Pick<Account, "cli" | "name">, cfg: Cfg) => accountPrefs(cfg)[prefKey(a)]?.enabled !== false;

/** Every account this machine has for a CLI, whatever the owner pinned. */
export function allAccounts(cfg: Cfg, cli: string): Account[] {
  if (cli !== "claude") return byPriority(baseAccounts(cfg, cli), cfg);
  const list = [...baseAccounts(cfg, cli), ...namedAccounts()];
  // The machine's own login is only an account where somebody signed in. It used to be tried first everywhere: an owner
  // who had entered a token or a key in Settings was still asked to log in to Claude Code on each machine.
  const real = list.filter((a) => !a.default || a.shared || a.auth === "api" || claudeSignedIn(a));
  return byPriority(real.length ? real : list, cfg);
}

let keychain = { at: 0, found: false };
/** Whether Claude Code has a login of its own on this machine, or its environment signs it in. */
export function claudeSignedIn(a: Account, env: Record<string, string | undefined> = process.env, home = homedir()): boolean {
  if (claudeOAuthToken(a) || usesGateway(a)) return true;
  if (env.CLAUDE_CODE_OAUTH_TOKEN || env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX || env.CLAUDE_CODE_USE_FOUNDRY) return true;
  const json = (f: string) => { try { return JSON.parse(readFileSync(f, "utf8")) ?? {}; } catch { return {}; } };
  const dir = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  if (existsSync(join(dir, ".credentials.json"))) return true;
  if (json(env.CLAUDE_CONFIG_DIR ? join(dir, ".claude.json") : join(home, ".claude.json")).oauthAccount) return true;
  const settings = json(join(dir, "settings.json"));
  if (settings.apiKeyHelper || settings.env?.CLAUDE_CODE_USE_BEDROCK || settings.env?.CLAUDE_CODE_USE_VERTEX || settings.env?.CLAUDE_CODE_USE_FOUNDRY) return true;
  if (process.platform !== "darwin") return false;
  // this list is read many times a tick, and each look into the Keychain starts a process
  if (Date.now() - keychain.at > 60_000) keychain = { at: Date.now(), found: keychainStamp("Claude Code-credentials") > 0 };
  return keychain.found;
}

/** The owner's per-account settings (settings.json `claude_accounts`, keyed by account name: "default" is the
 *  subscription login, "api" the API key, a named account its lowercase name; Codex accounts as "codex.<name>"):
 *  a display label, a priority, and whether it is switched on (default on). */
export type AccountPref = { label?: string; priority?: number; enabled?: boolean;
  /** Set by the hub when the owner switches the account back on (saveSettings), never by the app. */ on_at?: string };
export function accountPrefs(cfg: Cfg): Record<string, AccountPref> {
  const t = cfg.claude_accounts;
  return t && typeof t === "object" && !Array.isArray(t) ? t : {};
}
/** The settings key of an account's label and priority. */
export const prefKey = (a: Pick<Account, "cli" | "name">) => (a.cli === "claude" ? a.name : `${a.cli}.${a.name}`);
/** Use order: the owner's priority first (higher first, default 0), then subscriptions before API keys so paid
 *  credits wait until every subscription is spent, then the configured order. Every pick walks this order, so a
 *  higher account is used again as soon as its limit resets. */
export function byPriority(list: Account[], cfg: Cfg): Account[] {
  const prefs = accountPrefs(cfg);
  const prio = (a: Account) => { const p = Number(prefs[prefKey(a)]?.priority); return Number.isFinite(p) ? p : 0; };
  const api = (a: Account) => (a.auth === "api" || (a.auth === undefined && usesGateway(a)) ? 1 : 0);
  return list.map((a, i) => ({ a, i })).sort((x, y) => prio(y.a) - prio(x.a) || api(x.a) - api(y.a) || x.i - y.i).map((x) => x.a);
}

/** Named Claude accounts the owner added in Settings, AI accounts, shared by every machine:
 *  CLAUDE_ACCOUNT_<NAME>_TOKEN (a `claude setup-token` subscription token), or
 *  CLAUDE_ACCOUNT_<NAME>_API_KEY with an optional CLAUDE_ACCOUNT_<NAME>_BASE_URL (an API key, at a gateway or not). */
export const NAMED = /^CLAUDE_ACCOUNT_([A-Z0-9]+(?:_[A-Z0-9]+)*?)_(TOKEN|API_KEY|BASE_URL)(?:_([2-9]|[1-9]\d))?$/;
/** A shared credential by name. One account holds one API key and one host. Zeno 1.2.11 could store extra ones as
 *  numbered siblings (NAME_2, NAME_3 …), and an account may still have only those (its first one deleted): the
 *  lowest-numbered one stands in until the owner saves the account again in Settings, which tidies them up. */
export function sharedValue(shared: Record<string, string>, name: string): string {
  if (shared[name]) return shared[name];
  const re = new RegExp(`^${name}_([2-9]|[1-9]\\d)$`);
  const legacy = Object.keys(shared).flatMap((k) => { const m = k.match(re); return m && shared[k] ? [{ n: +m[1], v: shared[k] }] : []; });
  return legacy.sort((x, y) => x.n - y.n)[0]?.v ?? "";
}
export function namedAccounts(shared: Record<string, string> = cachedSecrets()): Account[] {
  const names = new Map<string, "oauth" | "api">();
  for (const k of Object.keys(shared)) {
    const m = k.match(NAMED);
    if (!m || !shared[k]) continue;
    if (m[2] === "TOKEN" && !m[3]) names.set(m[1], "oauth");
    else if (m[2] === "API_KEY" && !names.has(m[1])) names.set(m[1], "api");
  }
  return [...names].sort(([a], [b]) => a.localeCompare(b))
    .map(([n, auth]) => ({ cli: "claude", name: n.toLowerCase(), dir: "", default: true, auth, shared: n }));
}
/** The env a named account runs with, from the shared keys. */
export function namedEnv(a: Account, shared: Record<string, string> = cachedSecrets()): Record<string, string> {
  const v = (k: string) => sharedValue(shared, `CLAUDE_ACCOUNT_${a.shared}_${k}`);
  return a.auth === "api"
    ? { ZENO_CLAUDE_AUTH: "api", ANTHROPIC_API_KEY: v("API_KEY"), ANTHROPIC_BASE_URL: v("BASE_URL"), ANTHROPIC_AUTH_TOKEN: "", CLAUDE_CODE_OAUTH_TOKEN: "" }
    : { ZENO_CLAUDE_AUTH: "oauth", CLAUDE_CODE_OAUTH_TOKEN: v("TOKEN"), ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", ANTHROPIC_BASE_URL: "" };
}

function baseAccounts(cfg: Cfg, cli: string): Account[] {
  const list: Account[] = (cfg.accounts ?? []).filter((a: Account) => a.cli === cli && cli !== "agy")
    .map((a: Account) => ({ ...a, dir: (a.dir ?? join(HOME, `${a.cli}-${a.name}`)).replace(/^~/, homedir()) }));
  if (list.length) return list;
  const primary: Account = { cli, name: "default", dir: "", default: true };
  // An explicitly parked key is a fallback, never the subscription's replacement.
  const api = cli === "claude" ? claudeApiEnv() : {};
  if (api.ANTHROPIC_API_KEY || api.ANTHROPIC_AUTH_TOKEN) return [
    { ...primary, auth: "oauth" }, { ...primary, name: "api", auth: "api" },
  ];
  return [primary];
}

/** Claude API credentials, in order: the team's shared keys set once in Zeno's Settings, AI accounts (every machine), then
 *  this machine's ~/.claude/settings.json, where underscore-prefixed entries are the owner's parked fallback.
 *  A shared key always comes with its own base URL (or none): a machine's gateway URL never pairs with a shared key. */
export const CLAUDE_KEYS = ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN"] as const;
export function claudeApiEnv(dir = join(homedir(), ".claude"), shared: Record<string, string> = cachedSecrets()): Record<string, string> {
  const key = sharedValue(shared, "ANTHROPIC_API_KEY"), base = sharedValue(shared, "ANTHROPIC_BASE_URL");
  if (key) return Object.fromEntries([["ANTHROPIC_API_KEY", key], ...(base ? [["ANTHROPIC_BASE_URL", base]] : [])]);
  try {
    const env = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"))?.env ?? {};
    return Object.fromEntries(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"]
      .map((key) => [key, env[key] || env[`_${key}`]])
      .filter(([, value]) => typeof value === "string" && value.length));
  } catch { return {}; }
}

/** The subscription login: a `claude setup-token` token shared in Settings, AI accounts (one login, every machine),
 *  else the one this machine's assisted login saved, unless the owner signed in on the machine after it. */
export function claudeOAuthToken(a: Account, shared: Record<string, string> = cachedSecrets()): string | undefined {
  return shared.CLAUDE_CODE_OAUTH_TOKEN || savedToken(a, load().accounts[key(a)] ?? {});
}
/** The token from Zeno's sign-in link, where runs use it. */
const savedToken = (a: Account, st: AState): string | undefined => (st.own && machineLogin(a) !== "" ? undefined : st.token);

/** Who is signed in to Claude Code itself, as a fingerprint: "" for nobody, undefined when its file cannot be read. */
function machineLogin(a: Account): string | undefined {
  const f = join(a.default ? homedir() : a.dir, ".claude.json");
  if (!existsSync(f)) return "";
  try {
    const o = JSON.parse(readFileSync(f, "utf8"))?.oauthAccount, who = o?.accountUuid ?? o?.emailAddress;
    return who ? Bun.hash(`${who} ${o.organizationUuid ?? ""}`).toString(36) : "";
  } catch { return undefined; }
}

/** Override user-level API auth without rewriting settings or putting secrets in argv. */
export function claudeAuthArgs(env: Record<string, string | undefined>): string[] {
  const settings = claudeAuthSettings(env);
  return Object.keys(settings).length ? ["--settings", JSON.stringify(settings)] : [];
}
/** The same as settings, for a command that has others to pass: of two `--settings` flags only the last one counts. */
export const claudeAuthSettings = (env: Record<string, string | undefined>): Record<string, unknown> => (env.ZENO_CLAUDE_AUTH === "oauth"
  ? { apiKeyHelper: "", env: { ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", ANTHROPIC_BASE_URL: "" } } : {});

/** Claude Code can authenticate through an API gateway instead of an Anthropic OAuth login: the `env` block of
 *  settings.json (or the inherited environment) sets ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN. `claude
 *  setup-token` only performs the OAuth dance and cannot finish there, so an auth-shaped failure must not park
 *  the account behind a login link that can never complete. Returns what makes the account gateway-backed. */
export function gatewayAuth(dir: string, env: Record<string, string | undefined> = process.env): string | null {
  let fileEnv: Record<string, string> = {};
  try {
    const parsed = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"))?.env;
    if (parsed && typeof parsed === "object") fileEnv = Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  } catch {}
  const merged = { ...fileEnv, ...env };
  if (merged.ANTHROPIC_AUTH_TOKEN) return "auth-token";
  if (merged.ANTHROPIC_API_KEY) return "api-key";
  const base = merged.ANTHROPIC_BASE_URL;
  return base && !/^https?:\/\/api\.anthropic\.com(\/|$)/.test(base) ? "base-url" : null;
}

/** Codex can authenticate through a gateway too: `model_provider` in ~/.codex/config.toml names an entry of
 *  `[model_providers.*]` that carries a bearer token / env key / non-OpenAI base URL. `codex login --device-auth`
 *  only performs the ChatGPT OAuth dance and exits immediately against such a config, so it can never renew the
 *  key. Returns what makes the account gateway-backed. */
export function codexGatewayAuth(dir: string): string | null {
  let conf: { model_provider?: string; model_providers?: Record<string, Record<string, unknown>> };
  try { conf = Bun.TOML.parse(readFileSync(join(dir, "config.toml"), "utf8")) as typeof conf; } catch { return null; }
  const id = conf.model_provider;
  if (!id || id === "openai") return null;
  const p = conf.model_providers?.[id];
  if (!p) return null;
  if (p.experimental_bearer_token || p.env_key) return "api-key";
  const base = typeof p.base_url === "string" ? p.base_url : "";
  return base && !/^https?:\/\/api\.openai\.com(\/|$)/.test(base) ? "base-url" : null;
}

/** Antigravity with a Gemini API key instead of a Google sign-in: its settings name the provider, the key is in the environment. */
export function agyApiKey(home = homedir(), env: Record<string, string | undefined> = process.env): boolean {
  if (!env.GEMINI_API_KEY) return false;
  try { return JSON.parse(readFileSync(join(home, ".gemini", "antigravity-cli", "settings.json"), "utf8"))?.modelProvider === "gemini"; } catch { return false; }
}

let agyLogin = { at: 0, ok: false };
const askAgy = () => { try { return Bun.spawnSync(unshim(["agy", "login", "--status"]), { stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 15_000, env: { ...process.env } }).exitCode === 0; } catch { return false; } };
/** Whether Antigravity is signed in here. Only it can tell (a third of a second), and the accounts are read many times a
 *  tick: asked again after ten minutes, after one while it is signed out. */
export function agySignedIn(fresh = false, ask = askAgy): boolean {
  if (agyApiKey()) return true;
  if (fresh || Date.now() - agyLogin.at > (agyLogin.ok ? 10 : 1) * 60_000) { const ok = ask(); agyLogin = { at: Date.now(), ok }; }
  return agyLogin.ok;
}

function usesGateway(a: Account): boolean {
  if (a.cli === "agy") return agyApiKey();
  if (a.auth) return a.auth === "api";
  const dir = a.default ? join(homedir(), a.cli === "claude" ? ".claude" : ".codex") : a.dir;
  if (a.cli === "claude") return !!gatewayAuth(dir);
  if (a.cli === "codex") return !!codexGatewayAuth(dir);
  return false;
}

/** When the CLI's login was last written: a new login (another account) changes it. Antigravity keeps no date we can read:
 *  1 while it is signed in, so an account parked for having no login is used again once it has one. */
function credStamp(a: Account, fresh = false): number {
  if (a.cli === "agy") return agySignedIn(fresh) ? 1 : 0;
  if (a.auth === "api") return 0; // a key: no login on the machine says anything about it
  const dir = a.default ? join(homedir(), a.cli === "claude" ? ".claude" : ".codex") : a.dir;
  const f = join(dir, a.cli === "claude" ? ".credentials.json" : "auth.json");
  try { return statSync(f).mtimeMs; } catch {}
  // On macOS Claude Code keeps the default login in the Keychain, not .credentials.json: without this the stamp is
  // always 0, a stale needs_login never clears after the owner logs in again, and the fleet stays paused for good.
  if (a.cli === "claude" && a.default && process.platform === "darwin") return keychainStamp("Claude Code-credentials");
  return 0;
}

/** Modification time of a macOS Keychain generic password (no secret is read), 0 if missing. */
function keychainStamp(service: string): number {
  try {
    const r = Bun.spawnSync(["security", "find-generic-password", "-s", service], { stdout: "pipe", stderr: "pipe" });
    return r.exitCode === 0 ? parseKeychainMdat(r.stdout.toString()) : 0;
  } catch { return 0; }
}

/** `"mdat"<timedate>=0x… "20261126020914Z\000"` → epoch ms, 0 if absent. */
export function parseKeychainMdat(out: string): number {
  const m = out.match(/"mdat"<timedate>=\S*\s+"(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
}

/** Which Settings, AI accounts credential an account runs with (a fingerprint, never the secret); "" for a machine's own login.
 *  When it changes (the owner added or replaced a shared token or key), an old login flag or limit no longer applies. */
export function sharedKeyId(a: Account, shared: Record<string, string> = cachedSecrets()): string {
  if (a.cli !== "claude") return "";
  const v = a.shared ? (a.auth === "api" ? sharedValue(shared, `CLAUDE_ACCOUNT_${a.shared}_API_KEY`) : shared[`CLAUDE_ACCOUNT_${a.shared}_TOKEN`])
    : a.auth === "api" ? sharedValue(shared, "ANTHROPIC_API_KEY") : shared.CLAUDE_CODE_OAUTH_TOKEN;
  return v ? Bun.hash(v).toString(36) : "";
}

export function usable(a: Account): boolean {
  const all = load();
  const s = all.accounts[key(a)] ?? {};
  // Before the first fetch every shared key looks removed: each restart (and each `zeno` command) dropped the limits,
  // and the next batch of tasks spent three minutes per account finding out again (T-17686).
  if (secretsLoaded() && (s.needs_login || s.cooldown_until) && (s.key ?? "") !== sharedKeyId(a)) {
    // A subscription parked for login before the owner shared a setup-token in Settings, AI accounts stayed parked for good:
    // the shared token never touches .credentials.json, and setup-token cannot replace it. Try the new credential now.
    all.accounts[key(a)] = { ...s, needs_login: false, cooldown_until: undefined, cred: undefined, told: undefined, login_fails: undefined, key: undefined };
    save(all);
    return true;
  }
  if (s.cooldown_until && !s.needs_login && s.last_error && /API Error: 50[234]\b/.test(s.last_error) && classify(s.last_error) === null) {
    // Older versions treated the gateway's vague retry hint as exhausted credits.
    all.accounts[key(a)] = { ...s, cooldown_until: undefined, told: undefined };
    save(all);
    return true;
  }
  // `s.key`: it ran on a token or key from the settings, which the machine's own login has nothing to do with
  if ((s.needs_login || s.cooldown_until) && !s.key && s.cred !== undefined && credStamp(a) > s.cred && !renewing(a, s.cred)) {
    // the owner logged in again (maybe another account): try it right away instead of waiting out the old limit
    const next = { ...s, needs_login: false, cooldown_until: undefined, cred: undefined, told: undefined };
    if (a.cli !== "claude" || !savedToken(a, s)) { all.accounts[key(a)] = next; save(all); return true; }
    // Runs use the token of Zeno's link, which outranks that login. Claude Code also writes its login anew to renew it, so a
    // token that is only out of quota gives way to another account than the one signed in here when it ran out (or to the
    // first one), and a token that was refused to any.
    const who = machineLogin(a);
    const own = !!who && (s.needs_login || (s.who !== undefined && who !== s.who));
    if (own || s.who === undefined) { // parked by a version that did not note who: the token is tried again, as it was then
      all.accounts[key(a)] = { ...next, own: own || undefined };
      save(all);
      return true;
    }
  }
  if (s.needs_login) return false;
  return !s.cooldown_until || Date.parse(s.cooldown_until) < Date.now();
}

/** The command that signs a CLI in on a machine, for notices. */
export const loginHint = (cli: string) => (cli === "claude" ? "claude /login" : cli === "codex" ? "codex login" : `${cli} login`);

/** Pick an available (cli, account) honoring preference order. */
export function pickAccount(cfg: Cfg, clis: string[]): Account | null {
  for (const cli of clis) for (const a of accounts(cfg, cli)) if (usable(a)) return a;
  return null;
}

/** After `failed` hit a quota/login wall (or nothing in `wanted` is usable when failed is null):
 *  another usable account of the same CLI first, else another CLI that `crossOk` allows: the wanted ones in their order,
 *  then the rest. Antigravity only where the owner chose it (failoverAllowed in core.ts). */
export function failoverAccount(cfg: Cfg, failed: Account | null, wanted: string[], installed: (cli: string) => boolean = (c) => !!Bun.which(c), crossOk: (cli: string) => boolean = (c) => c !== "agy"): Account | null {
  const same = failed ? [failed.cli] : wanted;
  const first = same.filter(installed);
  for (const cli of first) for (const a of accounts(cfg, cli)) if (usable(a) && !(failed && key(a) === key(failed))) return a;
  const others = [...new Set([...wanted, ...AGENT_CLIS])].filter((c) => !first.includes(c) && installed(c) && crossOk(c));
  return pickAccount(cfg, others);
}

/** The account a task would start on here right now: a usable account of one of its own CLIs, else the failover
 *  its member policy allows. The picker asks this before claiming and processTask starts on it, so both follow one
 *  rule. Before they shared it the picker only checked that the CLI was installed: a Claude-only task with every
 *  Claude account cooling, on a host whose Codex was usable, was claimed, found unrunnable and put back on every
 *  tick — T-J0506 went inbox ↔ active over 4,100 times in an evening, ~95% of the Durable Object's rows written. */
export function taskAccount(cfg: Cfg, meta: Record<string, string>, installed: (cli: string) => boolean = (c) => !!Bun.which(c)): Account | null {
  const wanted = allowedClis(meta, cfg);
  return pickAccount(cfg, wanted.filter(installed)) ?? failoverAccount(cfg, null, wanted, installed, failoverAllowed(meta, cfg));
}

/** Runs `attempt` on the CLI's usable accounts in order, optionally trying the first when all are parked. An attempt that
 *  hit a quota or login wall parks that account (as a task's would) and the next one is tried; any other miss stops,
 *  since another account would fail the same way. Used by one-shot calls (the judge) that have no task to requeue. */
export async function onAccounts<T>(cfg: Cfg, cli: string, attempt: (a: Account) => Promise<{ result: T | null; output: string }>, { tryParked = true } = {}): Promise<T | null> {
  await sharedSecrets(cfg).catch(() => {}); // the shared setup-token decides the env; without it claude says "Not logged in"
  const list = accounts(cfg, cli);
  const tries = list.filter(usable);
  if (!tries.length && !tryParked) return null;
  for (const a of tries.length ? tries : list.slice(0, 1)) {
    const login = loginOf(a);
    const { result, output } = await attempt(a);
    if (result !== null) return result;
    const kind = classifyFor(a, output);
    if (!kind) break;
    await reportFailure(a, kind, output, cfg, login);
  }
  return null;
}

export function accountEnv(a: Account): Record<string, string> {
  if (a.shared) return namedEnv(a);
  const env: Record<string, string> = {};
  if (a.auth === "oauth") Object.assign(env, { ZENO_CLAUDE_AUTH: "oauth", ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", ANTHROPIC_BASE_URL: "" });
  if (a.auth === "api") Object.assign(env, claudeApiEnv(a.default ? undefined : a.dir), { ZENO_CLAUDE_AUTH: "api", CLAUDE_CODE_OAUTH_TOKEN: "" });
  // setup-token is saved in Zeno's account state, including the default account.
  if (a.cli === "claude" && a.auth !== "api") {
    const tok = claudeOAuthToken(a);
    if (tok) env.CLAUDE_CODE_OAUTH_TOKEN = tok;
  }
  if (a.default) return env;
  mkdirSync(a.dir, { recursive: true });
  if (a.cli === "claude") {
    env.CLAUDE_CONFIG_DIR = a.dir;
  }
  if (a.cli === "codex") env.CODEX_HOME = a.dir;
  return env;
}

// ------------------------------------------------------------------ failure classification
// "try again at/in <time>" is a quota reset hint. A vague "try again in a moment" is what a gateway 5xx says
// ("a server-side issue, usually temporary"): counting it as quota put the account on a one-hour cooldown
// and moved all its work to the other CLI over a blip.
const QUOTA = /usage limit|rate[ -]?limit|limit reached|quota|credit balance is too low|no credits remaining|insufficient credits|purchase more credits|out of credits|\b402\b|add credits to continue|payment is past due|too many requests|\b429\b|overloaded|hit your .*limit|try again (at|in)(?! (?:a|a few|some) (?:moments?|bit|while|seconds?|minutes?)\b)/i;
// "login reached its time limit" is Claude Code's wording for a subscription login that expired and cannot be renewed.
// Unrecognised, it is not an auth failure: the account is never parked and chat never fails over to the next account.
const AUTH = /not logged in|please run \/login|invalid api key|authentication[_ ]error|\b401\b|oauth (token|session) (has )?expired|login reached its time limit|login required|unauthorized|codex login|no valid authentication found|please sign in|matches no signed-in account/i;
/** Antigravity's words for it, looked for in its own runs only: a task's output may say the same of npm or Vercel. */
const AGY_AUTH = /not signed in|authentication required|authentication failed or timed out/i;

export type Failure = "quota" | "auth" | null;

/** The model API's edge refusing this machine's egress IP: a VPN, proxy or hosting network, or an unsupported
 *  region. It is not an account problem — "signing in again won't change this" — so it must never park the
 *  account behind a login link, and the medic cannot repair it either: only the owner's network can. */
const NETWORK = /blocked before it reached [^.\n]*API|the reply came from a network proxy, not Anthropic|network this request came from isn't allowed|supported-countries|not currently available in your location|a web page, not an API reply[^\n]*?(?:Unable to load site|using a VPN)|Unable to load site[^\n]*?using a VPN/i;

export function networkBlocked(output: string): boolean {
  return NETWORK.test(output.slice(-4000));
}

export function classify(output: string): Failure {
  const tail = output.slice(-4000);
  if (NETWORK.test(tail)) return null; // the same network carries every account: no login, cooldown or failover helps
  if (AUTH.test(tail)) return "auth";
  if (QUOTA.test(tail)) return "quota";
  return null;
}

/** A bare "403 Forbidden" with no reason: an API gateway's proxy turning this machine away (an IP allow-list that only
 *  admits the company network). The key is never looked at. */
export function gatewayRefused(output: string): boolean {
  const tail = output.slice(-4000);
  return /API Error: 403 Forbidden[ \t]*(?=["\\\r\n]|$)/.test(tail) && !NETWORK.test(tail);
}

/** What Antigravity says itself, apart from the report of its task: its error lines, and what follows the exit code. */
function agySays(output: string): string {
  const tail = output.slice(-4000), exit = tail.search(/^\[exit \d+\]/m);
  return [...(exit < 0 ? tail : tail.slice(0, exit)).split("\n").filter((l) => /^error: /i.test(l)), exit < 0 ? "" : tail.slice(exit)].join("\n");
}

/** Google turning down the account or the region. Signing in again does not change it, and it says nothing of the CLIs of
 *  other makers: park this one and fail over, unlike a network that Anthropic or OpenAI refuses (`NETWORK`). */
const agyRefused = (a: Account, output: string) => a.cli === "agy" && (networkBlocked(agySays(output)) || /not eligible for Antigravity/i.test(agySays(output)));

/** `classify` for a run on a known account. A gateway that refuses this machine says nothing about the other accounts,
 *  which do not go through it: park this one and fail over. Unrecognised, the run woke the medic and used up the task's
 *  attempts while working subscriptions sat idle (T-J1006). On a direct login the same 403 stays unclassified. */
export function classifyFor(a: Account, output: string): Failure {
  if (agyRefused(a, output) || (a.cli === "agy" && AGY_AUTH.test(agySays(output)))) return "auth";
  return classify(output) ?? (gatewayRefused(output) && usesGateway(a) ? "auth" : null);
}

/** Try to read the reset time from messages like "resets at 3pm", "resets 7:20pm", "try again in 2h 13m". */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(${MONTHS.join("|")})(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember)?\.?`;
export function resetTime(output: string, now = new Date()): Date {
  return statedReset(output, now) ?? new Date(now.getTime() + 60 * 60_000);
}

/** An account is tried this long after its reset. */
const GRACE = 2 * 60_000;
/** The longest limits are for a month. */
const LONGEST = 32 * 86_400_000;
/** "7:20pm", "3:38 PM", "19:20": hour, minute, am/pm. */
const TIME = String.raw`(\d{1,2})(?::(\d{2}))?(?::\d{2})?(?![\d:-])\s*(?:([ap]m)\b)?`;
/** The zone right behind a time, as Claude Code names its own: "(Asia/Singapore)", "(UTC)". */
const ZONE = String.raw`(?:\s*\(([a-z][\w+-]*(?:\/[\w+-]+)*)\))?`;
/** The zone in which to read a clock; undefined (this machine's) for a name that is none. */
const zoneNamed = (name?: string): string | undefined => { try { return name && new Intl.DateTimeFormat("en-US", { timeZone: name }) ? name : undefined; } catch { return undefined; } };
/** What a clock in `zone` (this machine's without one) shows at a moment, in the UTC fields of a Date. */
function clock(at: number, zone?: string): Date {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
    .formatToParts(at).map((x) => [x.type, +x.value]));
  return new Date(Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second));
}
/** The moment at which a clock in `zone` shows `wall` (see `clock`), by that day's own offset: summer time may begin or end before. */
function moment(wall: number, zone?: string): number {
  let t = wall;
  for (let i = 0; i < 2; i++) t = wall - (clock(t, zone).getTime() - Math.floor(t / 1000) * 1000);
  return t;
}

/** The reset time the message itself names; null when it names none (the caller then guesses 1h). Claude Code writes
 *  "resets 7:20pm (Asia/Singapore)", for a day further on "resets Dec 1, 4pm (…)", with the year only when it is another one
 *  ("resets Jan 3, 2027, 5am (…)") and for a month's limit no time; Codex "try again at 3:38 PM" or "… at Dec 10th, 2026 3:38 PM"
 *  on this machine's clock; Antigravity and the APIs "Resets in 2h6m7s", "will reset after 21h34m18s", "try again in 2 days 3 hours". */
export function statedReset(output: string, now = new Date()): Date | null {
  // Only the end of a run is its failure message, and the run's own words may name any time ("the cookie resets after 30 days"):
  // what counts is a line about a limit, or the one below when that names no time. A CLI may add a line or two that speak of
  // limits as well ("/upgrade to increase your usage limit"), so up to two above the last such line are looked at too, from the
  // end on. What follows the exit code is another program's word, and may leave the time out.
  const tail = output.slice(-4000), exit = tail.search(/^\[exit \d+\]/m), at = now.getTime();
  let limited = false;
  for (const part of exit < 0 ? [tail] : [tail.slice(exit), tail.slice(0, exit)]) {
    const lines = part.split("\n").filter((l) => l.trim()), last = lines.findLastIndex((l) => ABOUT_LIMIT.test(l));
    for (let i = last; i >= 0 && i >= last - 2; i--) {
      const from = lines[i]!.search(ABOUT_LIMIT);
      if (from < 0) continue;
      limited = true;
      // behind the limit any "in 4h" is the reset ("you can continue in 4h")
      const reset = resetIn(lines[i]!, at) ?? resetIn(lines[i]!.slice(from), at, true) ?? resetIn(lines[i + 1] ?? "", at);
      if (reset) return new Date(reset);
    }
  }
  const reset = limited ? undefined : resetIn(tail, at);
  return reset ? new Date(reset) : null;
}
const ABOUT_LIMIT = new RegExp(`${QUOTA.source}|limit|quota|credit|上限|额度`, "i");
/** The reset that a text names last, two minutes of grace included. `bare`: an "in 4h" without "resets" or "again" before it counts. */
function resetIn(text: string, at: number, bare = false): number | undefined {
  const found: { index: number; at: number }[] = [];
  /** `read` gives the moment that a match names, or several that it may mean, the likeliest first. */
  const look = (re: RegExp, read: (m: RegExpMatchArray) => number | number[] | undefined) => {
    for (const m of text.matchAll(re)) for (const t of [read(m) ?? []].flat()) {
      // a time just gone (a late report, clock skew) is now; one long gone, or further off than any limit lasts, is no answer
      if (!(t + GRACE > at - 30 * 60_000 && t < at + LONGEST)) continue;
      found.push({ index: m.index!, at: Math.max(t, at) + GRACE });
      break;
    }
  };
  /** Hour and minute of the three groups from `i` on; undefined where they are no time of day. */
  const time = (m: RegExpMatchArray, i: number): [number, number] | undefined => {
    const pm = m[i + 2]?.toLowerCase(), h = pm ? +m[i]! % 12 + (pm === "pm" ? 12 : 0) : +m[i]!, min = +(m[i + 1] ?? 0);
    return h < 24 && min < 60 && !(pm && +m[i]! > 12) ? [h, min] : undefined;
  };
  look(/(?:resets?|again)\s+(?:(?:at|on)\s+)?(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?)\s?(Z|UTC|[+-]\d\d:?\d\d)?/gi,
    (m) => Date.parse(`${m[1]}T${m[2]}${/^(?:Z|UTC)$/i.test(m[3] ?? "") ? "Z" : m[3] ?? ""}`));
  look(/limit reached\|(\d{10})\b/gi, (m) => +m[1]! * 1000); // older versions of Claude Code
  look(new RegExp(String.raw`(?:resets?|again\s+at)\s+(?:(?:at|on)\s+)?${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?(?!\d)(?:,?\s+(\d{4})(?![\d:]))?(?:,?\s+(?:at\s+)?${TIME})?${ZONE}`, "gi"), (m) => {
    const mon = MONTHS.indexOf(m[1]!.toLowerCase()), zone = zoneNamed(m[7]);
    const [h, min] = m[4] && (m[5] || m[6]) ? time(m, 4) ?? [0, 0] : [0, 0]; // a limit for the month names no time
    const year = clock(at, zone).getUTCFullYear(), on = (y: number) => moment(Date.UTC(y, mon, +m[2]!, h, min), zone);
    // without a year it is the nearest such day: in December January is next year's, and in January December was last year's
    return m[3] ? on(+m[3]) : [year - 1, year, year + 1].map(on).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
  });
  // The API gateway's daily budget: "今日 Claude 模型的用量已达上限 $600（分组 vip），明天 0 点恢复". Unparsed it fell to a 1h
  // cooldown, so every machine spent another run on a key that stays refused until midnight (T-13928).
  look(/(今天|明天)\s*(\d{1,2})\s*[点時时](?:\s*(\d{1,2})\s*分)?\s*恢复/g, (m) => {
    const d = clock(at);
    return moment(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + (m[1] === "明天" ? 1 : 0), +m[2]!, +(m[3] ?? 0)));
  });
  // Without am/pm the hour must carry minutes or an "at" ("resets 19:20"), so a bare number elsewhere is not read as a time.
  look(new RegExp(String.raw`(?:resets?|again)\s+(at\s+)?${TIME}${ZONE}`, "gi"), (m) => {
    const t = time(m, 2), zone = zoneNamed(m[5]), d = clock(at, zone);
    if (!t || !(m[1] || m[3] || m[4])) return;
    return [-1, 0, 1].map((day) => moment(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + day, ...t), zone));
  });
  const LENGTH = String.raw`(?=\d)(?:(\d+)\s*d(?:ays?)?(?![a-z])[\s,]*)?(?:(\d+)\s*h(?:ours?|rs?)?(?![a-z])[\s,]*)?(?:(\d+)\s*m(?:in(?:ute)?s?)?(?![a-z])[\s,]*)?(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?(?![a-z]))?`;
  const length = (m: RegExpMatchArray) => (m[1] || m[2] || m[3] || m[4]
    ? at + (((+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * 60 + +(m[4] ?? 0)) * 1000 : undefined);
  look(new RegExp(String.raw`${bare ? String.raw`\bin` : String.raw`(?:reset(?:s|ting)?|again|retry|available|back)\s+(?:in|after)`}\s+${LENGTH}`, "gi"), length);
  return found.sort((a, b) => a.index - b.index).at(-1)?.at;
}

/** Keep concurrent failures in the same cooldown episode so they share one notification; a later failure that
 *  names a reset well past the current one (the first only got the 1h guess) moves the cooldown to it. */
export function quotaCooldownUntil(current: string | undefined, output: string): string {
  const now = new Date();
  if (!current || Date.parse(current) <= now.getTime()) return resetTime(output, now).toISOString();
  const stated = statedReset(output, now);
  return stated && stated.getTime() - Date.parse(current) > 5 * 60_000 ? stated.toISOString() : current;
}

/** The end of a cooldown for the owner, with the date when it is on another day. */
function backAt(iso: string): string {
  const until = new Date(iso), loc = L("en-US", "zh-CN");
  const day = until.toDateString() === new Date().toDateString() ? "" : `${until.toLocaleDateString(loc, { month: "short", day: "numeric" })} `;
  return day + until.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
}

/** Whose sign-in an account runs with now, as a fingerprint or a name, never the secret: to tell whether a reading of its quota, or
 *  the end of a run that started a while ago, is still about the same one. */
export function loginOf(a: Account): string {
  const claude = a.cli === "claude" && a.auth !== "api", token = claude ? claudeOAuthToken(a) : undefined;
  return sharedKeyId(a) || (token ? Bun.hash(token).toString(36) : (claude ? machineLogin(a) : accountIdentity(a)) ?? "");
}

/** `login`: loginOf when the run started. Two runs may be refused at once, or one end long after the owner signed in as somebody
 *  else: what an earlier login ran into says nothing about the one the account has now. */
export async function reportFailure(a: Account, kind: Failure, output: string, cfg: Cfg, login = loginOf(a)) {
  if (!kind) return;
  if (login !== loginOf(a)) {
    journal(hostName(cfg), `${key(a)}: a run on its earlier login ${kind === "quota" ? "hit the usage limit" : "was refused"}; it has another one by now`);
    return;
  }
  const s = load();
  const st = (s.accounts[key(a)] ??= {});
  const host = hostName(cfg);
  st.last_error = output.slice(-300);
  st.cred = credStamp(a, kind === "auth");
  st.key = sharedKeyId(a);
  if (a.cli === "claude") st.who = st.dead === st.cred ? "" : machineLogin(a);
  const turnedDown = kind === "auth" && agyRefused(a, output);
  const gateway = kind === "auth" && !turnedDown && usesGateway(a);
  // A shared setup-token outranks anything a login on this machine saves: only replacing it in Settings, AI accounts helps.
  const sharedToken = kind === "auth" && !gateway && !!st.key;
  if (kind === "quota") {
    st.cooldown_until = quotaCooldownUntil(st.cooldown_until, output);
    st.limited_at = serverNow().toISOString();
    journal(host, `${key(a)} hit usage limit → cooldown until ${hm(st.cooldown_until)}`);
    if (st.told !== st.cooldown_until) {
      st.told = st.cooldown_until;
      const same = accounts(cfg, a.cli).filter((other) => key(other) !== key(a) && usable(other)).map((other) => `${other.cli}/${other.name}`);
      const others = [...same, ...clisInUse(cfg).filter((c) => c !== a.cli && Bun.which(c) && accounts(cfg, c).some(usable))];
      const at = backAt(st.cooldown_until);
      void notify([L(`${cliName(a.cli)} (${host}) is out of quota. This account is on cooldown until ${at}.`, `${cliName(a.cli)}（${host}）额度用完了。此账号冷却至 ${at}。`),
        others.length
          ? L(`This machine can use ${others.join(", ")} where the member's CLI settings allow it.`, `本机的其他可用选项为 ${others.join("、")}，任务仍按角色配置分配。`)
          : L("No other configured account is available on this machine.", "本机配置的其他账号当前均不可用。"),
        // Antigravity does not show that its account changed, and a token shared in the settings outranks a login here: both are
        // used again at the time above. Beside an account of its own in the settings, a login here is one more.
        ...(a.cli === "agy" || (st.key && !a.shared && a.auth !== "api") ? []
          // signing in again as the one who is signed in here looks like Claude Code renewing its login (usable)
          : a.cli === "claude" && !st.key && st.who && savedToken(a, st) ? [L(`To recover now: run ${loginHint(a.cli)} on this machine and sign in with another account than the one signed in there now; then it is picked up automatically.`, `想马上恢复：在这台机器上运行 ${loginHint(a.cli)}，换成一个和现在登录的不同的账号，登录后会自动接着用，不用等。`)]
          : [L(`To recover now: run ${loginHint(a.cli)} on this machine to switch account; it is picked up automatically.`, `想马上恢复：在这台机器上运行 ${loginHint(a.cli)} 换个账号，登录后会自动接着用，不用等。`)])].join("\n"),
        cfg, { kind: "notice" });
    }
  } else if (turnedDown) {
    st.needs_login = false;
    st.cooldown_until = new Date(Date.now() + 60 * 60_000).toISOString();
    st.limited_at = serverNow().toISOString();
    const day = new Date().toISOString().slice(0, 10);
    if (st.told !== `refused:${day}`) {
      st.told = `refused:${day}`;
      journal(host, `${key(a)} refused for this Google account or region → cooldown 1h`);
      void notify(L(`Antigravity (${host}): Google does not offer it for this account or in this machine's region. Signing in again does not help. Tasks go to the other accounts their member may use; those with Antigravity only wait.`,
        `Antigravity（${host}）：Google 不向这个账号或这台机器所在的地区提供服务，重新登录没有用。任务暂时交给成员可用的其他账号，只选了 Antigravity 的任务会先等着。`), cfg, { kind: "notice" });
    }
  } else if (gateway) {
    // Gateway/API-key auth has no OAuth login to refresh. Retrying `claude setup-token` / `codex login --device-auth`
    // against a gateway 401s or exits at once, which used to mail a dead login link every 30 minutes while parking
    // the account forever (L-0288…L-0310 for claude, L-0019…L-0073 for a codex gateway).
    st.needs_login = false;
    st.cooldown_until = new Date(Date.now() + 60 * 60_000).toISOString();
    st.limited_at = serverNow().toISOString();
    const day = new Date().toISOString().slice(0, 10);
    if (st.told !== `gateway:${day}`) {
      st.told = `gateway:${day}`;
      const refused = classify(output) === null && gatewayRefused(output);
      journal(host, refused ? `${key(a)} gateway refused this machine (403 Forbidden) → cooldown 1h` : `${key(a)} gateway auth failed → cooldown 1h (no OAuth login for gateway accounts)`);
      const other = cliName(a.cli === "claude" ? "codex" : "claude");
      const where = a.cli === "claude" ? "~/.claude/settings.json (ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN)"
        : a.cli === "agy" ? "GEMINI_API_KEY" : "~/.codex/config.toml ([model_providers.*]: experimental_bearer_token / env_key / base_url)";
      if (refused) void notify(L(`${cliName(a.cli)} (${host}): the API gateway refuses this machine (403 Forbidden), most likely because it is not on the company network. Tasks go to the other accounts for now. Connect the VPN on that machine, or have its IP allowed on the gateway.`,
        `${cliName(a.cli)}（${host}）：API 网关拒绝了这台机器（403 Forbidden），多半是因为它不在公司网络里，任务暂时交给其他账号。请在那台机器上连接 VPN，或在网关放行它的 IP。`), cfg, { kind: "notice" });
      else void notify([L(`${cliName(a.cli)} (${host}) authenticates through an API gateway and the gateway rejected the token. Tasks go to ${other} for now. No login link will be sent: replace the token in ${where}.`,
        `${cliName(a.cli)}（${host}）使用 API 网关鉴权，网关拒绝了令牌，任务暂时交给 ${other}。这里不适用 OAuth 登录，不会再发登录链接；请更换 ${where} 里的令牌。`)].join("\n"), cfg, { kind: "notice" });
    }
  } else if (sharedToken) {
    st.needs_login = true;
    const day = new Date().toISOString().slice(0, 10);
    if (st.told !== `shared:${day}`) {
      st.told = `shared:${day}`;
      journal(host, `🔑 ${key(a)} shared token rejected → parked until it is replaced in Settings, AI accounts`);
      void notify(L(`Claude (${host}) was refused with the subscription token shared in Settings, AI accounts. Tasks go to the other accounts for now. Replace the token in Settings, AI accounts (claude setup-token); every machine picks it up at once.`,
        `Claude（${host}）用设置 的 AI 账号里共享的订阅令牌被拒绝，任务暂时交给其他账号。请在设置 的 AI 账号换一个令牌（用 claude setup-token 生成），各机器会立刻改用新令牌。`), cfg, { kind: "notice" });
    }
  } else if (st.token && !savedToken(a, st)) {
    // the login that took the place of Zeno's own token does not work any more: that token may
    st.own = undefined;
    st.dead = st.cred;
    journal(host, `🔑 ${key(a)}: the login on this machine was refused, back to the token of the last sign-in link`);
  } else {
    if (!st.needs_login) {
      st.login_tried = undefined;
      st.login_fails = undefined;
      // Once per episode: with every account parked, onAccounts still retries the first one on each judge
      // call, so journaling every refusal wrote this line ~1,400 times in a 25-hour outage and crowded every other
      // event out of the recent-journal block in agent prompts. Login attempts and their failures are journaled apart.
      journal(host, `🔑 ${key(a)} needs login`);
    }
    st.needs_login = true;
  }
  save(s);
  if (st.needs_login && kind === "auth" && !turnedDown && !gateway && !sharedToken && loginRetryDue(st)) await startLogin(a, cfg);
  await alertIfAllExhausted(cfg);
}

/** The model API refused this machine's network. Retrying is worth it (a proxy picks a different exit next
 *  time) but nothing on this machine can fix it, so tell the owner at most once every 6 hours instead of
 *  waking the medic on every run. */
export async function reportNetworkBlock(cfg: Cfg, host: string) {
  const s = load();
  const last = s.alerted?.network ? Date.parse(s.alerted.network) : 0;
  if (Date.now() - last < 6 * 3600_000) return;
  (s.alerted ??= {}).network = new Date().toISOString();
  save(s);
  journal(host, `🌐 the model API refused this machine's network (VPN / proxy / unsupported region); runs keep retrying`);
  await notify(L(`${host} cannot reach the model API: it refuses this machine's network (a VPN, proxy, or an unsupported region). Signing in again does not help — check the VPN or proxy on that machine and pick an exit in a supported country.`,
    `${host} 连不上模型 API：对方拒绝了这台机器的网络（VPN、代理或不支持的地区）。重新登录没用——请检查那台机器上的 VPN/代理，换一个受支持地区的节点。`), cfg, { kind: "notice" });
}

/** Every CLI some member may run on: the order for all, and the members' own. A member who was removed leaves an order
 *  behind, which counts for nothing. */
const clisInUse = (cfg: Cfg): string[] => [...new Set([...teamClis(cfg),
  ...Object.entries(cfg.clis?.agents ?? {}).flatMap(([id, own]) => (existsSync(P("agents", id, "profile.md")) ? cliOrder(own) : []))])];

/** Whether anything here still runs on a CLI: an order that some member has, the assistant's (without one of its own, the CLI it
 *  tries first), Slack's or Discord's, the judge's and the router's own where the members have no order, or a task that waits. */
async function inUse(cfg: Cfg, cli: string): Promise<boolean> {
  const { assistantOrder } = await import("./assistant"); // which imports this
  const chat = cliOrder(cfg.assistant?.clis).length ? assistantOrder(cfg) : assistantOrder(cfg).slice(0, 1);
  const own = cliOrder(cfg.clis?.preference).length ? [] : [cfg.judge?.cli, cfg.router?.cli];
  if ([...clisInUse(cfg), ...chat, ...watchClis(cfg.slack?.cli), ...watchClis(cfg.discord?.cli), ...own].includes(cli)) return true;
  // asked on every tick for as long as the CLI is signed out: the files of the tasks are read every ten minutes only
  if (Math.abs(Date.now() - (lookedForTasks.get(cli) ?? 0)) < 10 * 60_000) return false;
  lookedForTasks.set(cli, Date.now());
  return list(P("tasks", "inbox")).some((f) => { try { return allowedClis(readDoc(f).meta, cfg).includes(cli); } catch { return false; } });
}
const lookedForTasks = new Map<string, number>();

async function alertIfAllExhausted(cfg: Cfg) {
  const installed = clisInUse(cfg).filter((c) => Bun.which(c));
  if (pickAccount(cfg, installed)) return;
  // every account switched off is the owner's own pause, not an outage to report
  const on = installed.flatMap((c) => accounts(cfg, c));
  if (!on.length) return;
  const s = load();
  const last = s.alerted?.all ? Date.parse(s.alerted.all) : 0;
  if (Date.now() - last < 3 * 3600_000) return;
  (s.alerted ??= {}).all = new Date().toISOString();
  save(s);
  const lines = on.map((a) => {
    const st = load().accounts[key(a)] ?? {};
    return L(`• ${key(a)}: ${st.needs_login ? "needs login" : st.cooldown_until ? `out of quota, back around ${backAt(st.cooldown_until)}` : "?"}`, `• ${key(a)}：${st.needs_login ? "需要登录" : st.cooldown_until ? `额度用尽，约 ${backAt(st.cooldown_until)} 恢复` : "?"}`);
  });
  await notify([L(`All AI accounts on ${hostName(cfg)} are unavailable, so the team is paused:`, `${hostName(cfg)} 上所有 AI 账号都不可用，团队先暂停：`), ...lines,
    L("You can finish a sign-in that is waiting, or add an account in Settings, AI accounts.", "可以完成还没做完的登录，或者在 设置 的 AI 账号 里加一个账号。")].join("\n"), cfg);
}

// ------------------------------------------------------------------ remote-assisted login
type Pending = { id: string; account: string; proc: ReturnType<typeof Bun.spawn>; started: number; of: Account; needsCode: boolean;
  /** What was replied to it. */ seen: Set<string>; cancelled?: boolean; /** The owner signed in another way: this one ends, and nothing failed. */ over?: boolean };
const pending = new Map<string, Pending>();

function loginCommand(a: Account): { cmd: string[]; needsCode: boolean } {
  if (a.cli === "codex") return { cmd: ["codex", "login", "--device-auth"], needsCode: false };
  if (a.cli === "agy") return { cmd: ["agy", "login", "--no-browser"], needsCode: true }; // prints a Google link, then reads the code it gives
  // claude setup-token prints an OAuth URL, waits for the pasted code, then prints a long-lived token
  return { cmd: ["claude", "setup-token"], needsCode: true };
}

/** How to run a login command so it can print its link without a monitor.
 * - codex `login --device-auth` and agy `login --no-browser` print plain text: run them as is. Wrapping it in BSD `script` on macOS broke it,
 *   because Bun's stdin pipe is a socket and `script` exits 1 with "tcgetattr/ioctl: Operation not supported on socket".
 * - claude `setup-token` is a TUI that prints nothing without a terminal: give it a real pseudo-terminal
 *   (Bun's `terminal` spawn option) on macOS, `script` on Linux, the bare command elsewhere. */
export function loginSpawn(cli: string, cmd: string[], platform: string = process.platform, hasScript = !!Bun.which("script")): { argv: string[]; pty: boolean } {
  if (cli === "codex" || cli === "agy") return { argv: cmd, pty: false };
  if (platform === "linux" && hasScript) return { argv: ["script", "-qfec", cmd.map((c) => `'${c}'`).join(" "), "/dev/null"], pty: false };
  if (platform === "darwin") return { argv: cmd, pty: true };
  return { argv: cmd, pty: false };
}

// claudeAuthArgs only fits `claude -p`: `claude setup-token` rejects --settings and exits 1 before printing a link.
export function loginArgv(a: Account): string[] {
  const { cmd } = loginCommand(a);
  return a.cli === "codex" ? [...cmd, ...claudeAuthArgs(accountEnv(a))] : cmd;
}

export async function startLogin(a: Account, cfg: Cfg) {
  const k = key(a);
  if (a.cli === "claude" && a.default) {
    // right after a start the shared keys are not read yet: with one of them, nobody has to sign in here
    await sharedSecrets(cfg).catch(() => {});
    if (!allAccounts(cfg, "claude").some((x) => key(x) === k)) return;
  }
  if ([...pending.values()].some((p) => p.account === k)) return;
  const s = load();
  const id = `L-${String(++s.seq).padStart(4, "0")}`;
  s.accounts[k] = { ...(s.accounts[k] ?? {}), login_id: id, login_tried: Date.now() };
  save(s);
  const { needsCode } = loginCommand(a);
  const env = { ...process.env, ...accountEnv(a), BROWSER: "/bin/false", TERM: "xterm-256color", COLUMNS: "500" };
  const { argv, pty } = loginSpawn(a.cli, loginArgv(a));
  const dec = new TextDecoder();
  const proc = pty
    ? Bun.spawn(argv, { env, terminal: { cols: 500, rows: 50, data: (_t, d) => void onData(dec.decode(d, { stream: true })) } })
    : Bun.spawn(argv, { env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  pending.set(id, { id, account: k, proc, started: Date.now(), of: a, needsCode, seen: new Set() });
  let buf = "";
  let sent = false;
  const host = hostName(cfg);
  const strip = (t: string) => t.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, "");
  const onData = async (chunk: string) => {
    buf += strip(chunk);
    const url = buf.match(/https:\/\/\S+/)?.[0];
    const code = buf.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/)?.[1]; // device code (codex)
    if (url && !sent && (needsCode || code || buf.length > 2000 || /enter|code/i.test(buf))) {
      sent = true;
      await notify([
        a.cli === "agy" ? L(`🔑 *${id}*: Antigravity on ${host} needs to sign in with a Google account`, `🔑 *${id}*：${host} 上的 Antigravity 需要用 Google 账号登录`)
          : L(`🔑 *${id}*: the ${a.cli} account "${a.name}" on ${host} needs to log in again`, `🔑 *${id}*：${host} 上的 ${a.cli} 账号「${a.name}」需要重新登录`),
        L(`1. Open: ${url}`, `1. 打开：${url}`),
        code ? L(`2. Enter the device code: \`${code}\` (takes effect automatically, no reply needed)`, `2. 输入设备码：\`${code}\`（完成后会自动生效，无需回复）`) : L(`2. After logging in, put the code the page gives you in the box below. In Slack or Discord, reply \`${id} <code>\``, `2. 登录后把页面给出的授权码填到下面的框里。在 Slack 或 Discord 里就回复 \`${id} <授权码>\``),
      ].join("\n"), cfg);
      journal(host, `🔑 ${id} login link sent for ${k}`);
    }
    const token = buf.match(/\b(sk-ant-oat[\w-]+)/)?.[1];
    if (token) { const st = load(); st.accounts[k] = { ...st.accounts[k], token, own: undefined }; save(st); }
  };
  const pump = async (stream: ReadableStream<Uint8Array>) => {
    const dec = new TextDecoder();
    for await (const c of stream) await onData(dec.decode(c));
  };
  if (!pty) void Promise.all([pump(proc.stdout as ReadableStream), pump(proc.stderr as ReadableStream)]);
  proc.exited.then(async (code) => {
    if (pending.get(id)?.over) return void pending.delete(id);
    const cancelled = pending.get(id)?.cancelled;
    const started = pending.get(id)?.started; // this attempt's own start, kept across a mid-flight backoff reset
    pending.delete(id);
    const ok = code === 0;
    if (a.cli === "agy") agyLogin = { at: 0, ok: false }; // ask it again
    if (!ok) usable(a); // sees a sign-in on the machine that nobody has looked at yet
    const st = load();
    const prev = st.accounts[k] ?? {};
    if (!ok && !prev.needs_login) {
      // Nobody used the link, and the account was signed in another way since: it works, and a limit it ran into meanwhile stays.
      st.accounts[k] = { ...prev, login_id: undefined };
      save(st);
      journal(host, `${k} is signed in by now, login ${id} ended unused`);
      return;
    }
    const fails = nextLoginFails(prev.login_fails ?? 0, ok);
    st.accounts[k] = { ...prev, needs_login: !ok, login_id: undefined, cooldown_until: undefined, login_fails: fails || undefined };
    // A reportFailure while this login was pending resets login_tried, and startLogin's pending guard then records
    // nothing: a failed attempt must still re-arm the backoff from when it began, or the next retry skips it.
    if (!ok) st.accounts[k].login_tried = started ?? prev.login_tried ?? Date.now();
    save(st);
    const next = fails ? ` → next try in ${Math.round(loginBackoffMs(fails) / 60_000)}m` : "";
    journal(host, ok ? `${k} logged in (${id})` : `${k} login ${id} ${cancelled ? "cancelled" : `failed (exit ${code})`}${next}`);
    // The owner can act on a sent link or the first silent failure; repeating the same silent failure is noise.
    if (!cancelled && (ok || sent || fails === 1))
      await notify(ok ? L(`${k} logged in, the fleet continues`, `${k} 登录成功，fleet 继续运转`) : sent ? L(`${id} login did not finish (exit ${code}), a new link will follow`, `${id} 登录未完成（exit ${code}），稍后会再发新链接`) : L(`${id} login for ${k} exited (code ${code}) without printing a link; retrying with backoff, run \`${a.cli} login\` on ${host} to fix it now`, `${id}：${k} 的登录命令没打出链接就退出了（exit ${code}），之后会逐步拉长重试间隔；可在 ${host} 上手动执行 \`${a.cli} login\` 立即修复`), cfg);
  });
  setTimeout(() => { if (pending.has(id)) proc.kill(); }, 30 * 60_000); // link expiry
}

export const pendingLoginIds = () => new Set(pending.keys());

/** Type a pasted login code, then press Enter in a separate write. `claude setup-token` (an Ink TUI) reads one
 *  multi-character chunk as a paste and drops the "\r" inside it: the code sat in the field unsubmitted until the
 *  30-minute kill (exit 143), so every code the owner replied with was lost. */
export function typeLoginCode(write: (s: string) => void, code: string, enterDelayMs = 500, enter = "\r"): void {
  write(code.trim());
  setTimeout(() => write(enter), enterDelayMs);
}

export function submitLoginCode(id: string, code: string): boolean {
  const p = pending.get(id);
  if (!p) return false;
  if (p.proc.terminal) { const t = p.proc.terminal; typeLoginCode((s) => t.write(s), code); return true; }
  const stdin = p.proc.stdin as import("bun").FileSink;
  typeLoginCode((s) => { stdin.write(s); stdin.flush(); }, code, undefined, p.account.startsWith("agy-") ? "\n" : "\r"); // agy reads a line, it has no terminal
  return true;
}

/** What the owner's reply does to a sign-in that runs here. Only a code is typed into it, and only "done" or "cancel" ends it: a question
 *  used to go in as the code, which spoiled the sign-in. Otherwise it goes on, and the line to tell them so comes back. A code
 *  counts once, and so does each reply from Slack and Discord, which hand the last messages over at every look. */
export function answerLogin(id: string, reply: string, source = "chat"): { did: "code" | "ended" } | { did: "waits"; say: string } | undefined {
  const p = pending.get(id);
  if (!p) return undefined;
  const said = loginReply(reply), pasted = typeof said === "object" ? said.code : undefined, once = pasted ?? `${source} ${reply}`;
  if ((pasted || source !== "chat") && p.seen.has(once)) return undefined;
  p.seen.add(once);
  if (pasted && p.needsCode) {
    // claude takes the page's code with the state behind "#"; a link has the two apart
    const state = p.of.cli === "claude" && !pasted.includes("#") ? reply.match(/[?&]state=([\w.~%-]+)/)?.[1] : undefined;
    if (submitLoginCode(id, state ? `${pasted}#${state}` : pasted)) return { did: "code" };
  }
  if (said === "done" || said === "cancel") {
    p.over = usable(p.of); // signed in on that computer meanwhile
    p.cancelled = said === "cancel";
    if (p.over || p.cancelled) { p.proc.kill(); return { did: "ended" }; }
  }
  return { did: "waits", say: p.needsCode
    ? L(`${id} still waits for the code from the sign-in page: reply with the code alone (\`${id} <code>\`), or \`${id} cancel\``, `${id} 还在等登录页给出的授权码：请只回复授权码（\`${id} <授权码>\`），不登录就回复 \`${id} 取消\``)
    : L(`${id} finishes by itself once the device code is entered on the page. To stop it, reply \`${id} cancel\``, `${id} 在网页上输入设备码后会自动完成。不登录就回复 \`${id} 取消\``) };
}

/** Consecutive logins that did not finish. Both kinds back off: a command that dies before printing a link
 * (L-0001…L-0019 overnight), and a link that expires unanswered — once the link could be sent, a fresh one every
 * 30 minutes meant two owner notifications per half hour while nobody was at the machine (L-0009…L-0022 overnight). */
export function nextLoginFails(prev: number, ok: boolean): number {
  return ok ? 0 : prev + 1;
}

/** Retry delay after `fails` consecutive logins that did not finish: 30m, 1h, 2h … capped at 12h. */
export function loginBackoffMs(fails: number): number {
  return Math.min(30 * 60_000 * 2 ** Math.max(0, fails - 1), 12 * 3600_000);
}

function loginRetryDue(st: AState): boolean {
  // startLogin persists the attempt before spawning, so the schedule survives daemon restarts.
  return st.login_tried === undefined || Date.now() - st.login_tried >= loginBackoffMs(st.login_fails ?? 0);
}

/** Periodically retry logins for accounts still flagged (e.g. after an expired link), of the CLIs that are still used. */
export async function retryLogins(cfg: Cfg) {
  const s = load();
  for (const cli of AGENT_CLIS) for (const a of accounts(cfg, cli)) {
    const st = s.accounts[key(a)];
    if (!st?.needs_login || pending.size || !Bun.which(cli)) continue;
    // a shared token is replaced in Settings, AI accounts, a login here cannot; `st.key` says it ran on one while they are not read yet
    if (sharedKeyId(a) || (st.key && !secretsLoaded())) continue;

    if (usesGateway(a)) {
      // A gateway account signs in with its gateway token; setup-token can never finish. Clear a stale flag
      // (left by an older build) and let the next task try instead of sending another dead link.
      const cur = load();
      cur.accounts[key(a)] = { ...st, needs_login: false, told: undefined };
      save(cur);
      journal(hostName(cfg), `${key(a)} is gateway-authenticated; cleared the stale login flag instead of sending an OAuth link`);
      continue;
    }
    if (loginRetryDue(st) && await inUse(cfg, cli)) await startLogin(a, cfg);
  }
}

/** Who an account signs in as, without any secret: the subscription's email, or the API host it calls. */
export function accountIdentity(a: Account, shared: Record<string, string> = cachedSecrets()): string | undefined {
  const dir = a.default ? homedir() : a.dir;
  if (a.shared) {
    const base = sharedValue(shared, `CLAUDE_ACCOUNT_${a.shared}_BASE_URL`);
    return a.auth === "api" ? (base ? (() => { try { return new URL(base).host; } catch { return base; } })() : "api.anthropic.com") : L("Subscription token", "订阅令牌");
  }
  if (a.cli === "claude" && a.auth === "api") {
    const env = claudeApiEnv(a.default ? undefined : a.dir, shared);
    const base = env.ANTHROPIC_BASE_URL;
    const where = base ? (() => { try { return new URL(base).host; } catch { return base; } })() : "api.anthropic.com";
    return where;
  }
  if (a.cli === "claude") {
    if (shared.CLAUDE_CODE_OAUTH_TOKEN) return L("Subscription token", "订阅令牌");
    try {
      const j = JSON.parse(readFileSync(join(a.default ? dir : a.dir, ".claude.json"), "utf8"));
      return j?.oauthAccount?.emailAddress || undefined;
    } catch { return undefined; }
  }
  if (a.cli === "agy") return agyApiKey() ? L("Gemini API key", "Gemini API 密钥") : undefined; // it does not say whose sign-in it holds
  if (a.cli === "codex") {
    try {
      const tok = JSON.parse(readFileSync(join(a.default ? join(dir, ".codex") : a.dir, "auth.json"), "utf8"))?.tokens?.id_token;
      const claims = tok ? JSON.parse(Buffer.from(String(tok).split(".")[1], "base64url").toString()) : null;
      return claims?.email || undefined;
    } catch { return undefined; }
  }
  return undefined;
}

/** Whether Codex has a login on this machine: its own file, a key in the environment or a gateway; a keyring cannot be looked into. */
export function codexSignedIn(a: Account, env: Record<string, string | undefined> = process.env, home = homedir()): boolean {
  if (usesGateway(a) || env.OPENAI_API_KEY || env.CODEX_API_KEY) return true;
  const dir = a.default ? env.CODEX_HOME || join(home, ".codex") : a.dir;
  if (existsSync(join(dir, "auth.json"))) return true;
  try { return /^\s*cli_auth_credentials_store\s*=\s*"(?!file)/m.test(readFileSync(join(dir, "config.toml"), "utf8")); } catch { return false; }
}
/** An account nobody has signed in to yet: listed, so that it can be signed in to, but not as one that works. */
export const signedOut = (a: Account) => !!a.default && !a.shared && a.auth !== "api" && !(a.cli === "codex" ? codexSignedIn(a) : a.cli === "agy" ? agySignedIn() : claudeSignedIn(a));

export type AccountInfo = { cli: string; name: string; label?: string; priority?: number; auth: "oauth" | "api"; mode: AuthMode; identity?: string; active?: boolean;
  state: "ok" | "cooldown" | "login" | "off"; until?: string; model?: string; quota?: QuotaWindow[] };

let asking = false;
/** The account whose CLI is being asked, and when its login was written before that. The CLI may renew the login to answer: that
 *  is not the owner signing in again, so a parked account stays parked, in the meantime (usable) as well as after it. */
let asked: { key: string; stamp: number } | undefined;
const renewing = (a: Account, cred: number) => asked?.key === key(a) && cred >= asked.stamp;
/** Ask the CLIs how much of each subscription is used (quota.ts), one after the other, those that are due. */
export async function refreshQuotas(cfg: Cfg, ask = askQuota): Promise<void> {
  if (asking) return;
  asking = true;
  try {
    for (const cli of AGENT_CLIS.filter((c) => Bun.which(c))) for (const a of allAccounts(cfg, cli)) {
      if (!enabled(a, cfg) || a.auth === "api" || usesGateway(a) || load().accounts[key(a)]?.needs_login || signedOut(a)) continue;
      const login = loginOf(a);
      if (!quotaDue(keptQuotas()[key(a)], login)) continue;
      asked = { key: key(a), stamp: credStamp(a) };
      const windows = await ask(cli, accountEnv(a)).catch(() => []);
      if (loginOf(a) !== login) continue; // signed in to another account meanwhile: whose numbers these are is unclear
      keepQuota(key(a), login, windows);
      const s = load(), st = s.accounts[key(a)], stamp = credStamp(a);
      if (st?.cred !== undefined && stamp > st.cred && renewing(a, st.cred)) { st.cred = stamp; save(s); }
    }
  } finally { asking = false; asked = undefined; }
}

/** Structured account states for this machine (its heartbeat → the app's machine page): every account, which
 *  mode the owner pinned, and which one the next run uses. */
export function accountsInfo(cfg: Cfg): AccountInfo[] {
  const s = load();
  const modes = authModes(), quotas = keptQuotas();
  return AGENT_CLIS.filter((c) => Bun.which(c)).flatMap((c) => {
    const mode = authMode(cfg, c, modes);
    const using = accounts(cfg, c).find(usable);
    return allAccounts(cfg, c).map((a): AccountInfo => {
      const st = s.accounts[key(a)] ?? {};
      const cool = !!st.cooldown_until && Date.parse(st.cooldown_until) > Date.now();
      const pref = accountPrefs(cfg)[prefKey(a)];
      const auth = a.auth ?? (usesGateway(a) ? "api" : "oauth"), state = !enabled(a, cfg) ? "off" : st.needs_login || signedOut(a) ? "login" : cool ? "cooldown" : "ok";
      return { cli: a.cli, name: a.name, label: pref?.label || undefined, priority: pref?.priority, auth, mode, identity: accountIdentity(a),
        active: !!using && key(using) === key(a), state, until: cool ? st.cooldown_until : undefined,
        quota: auth === "api" || state === "off" || state === "login" ? undefined : quotaOf(quotas[key(a)], loginOf(a)) };
    });
  });
}

/** The owner's manual switch from the machine page: clear the chosen account's cooldown so it is tried at once. */
export function clearCooldown(cfg: Cfg, cli: string, mode: AuthMode) {
  const s = load();
  for (const a of applyMode(allAccounts(cfg, cli), mode)) {
    const st = s.accounts[key(a)];
    if (st?.cooldown_until && mode !== "auto") s.accounts[key(a)] = { ...st, cooldown_until: undefined, told: undefined };
  }
  save(s);
}

export function accountsStatus(cfg: Cfg): string[] {
  const s = load();
  return AGENT_CLIS.filter((c) => Bun.which(c)).flatMap((c) => allAccounts(cfg, c)).map((a) => {
    const st = s.accounts[key(a)] ?? {};
    const state = !enabled(a, cfg) ? "off" : st.needs_login ? "needs login" : st.cooldown_until && Date.parse(st.cooldown_until) > Date.now()
      ? `cooldown → ${backAt(st.cooldown_until)}` : "ok";
    return `${key(a).padEnd(20)} ${state}`;
  });
}

setBeatAccounts(accountsInfo);
