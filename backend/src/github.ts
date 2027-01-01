// GitHub etiquette: agents use normal `gh` commands (mostly GraphQL), not per-item REST loops via `gh api`,
// so the owner's shared quota is never exhausted. A free `gh api rate_limit` check pauses GitHub-heavy work if low.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Cfg, HOME_DIR, L, P, TEMPLATE_GITHUB, _commitPush, _pull, journal, loadConfig, locked } from "./core";

const CACHE = join(HOME_DIR, "github-rate.json");
type Rate = { core: number; graphql: number; reset: number; checked: number };

/** REST shapes agents must not loop over (hard-gated for Claude Code). GraphQL & notifications stay allowed. */
export const GH_REST_GATES = [
  "Bash(gh api repos/:*)", "Bash(gh api /repos/:*)", "Bash(gh api users/:*)", "Bash(gh api /users/:*)",
  "Bash(gh api orgs/:*)", "Bash(gh api /orgs/:*)", "Bash(gh api search/:*)", "Bash(gh api /search/:*)",
  "Bash(gh api --paginate:*)",
];

async function rate(): Promise<Rate | null> {
  const c: Rate | null = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : null;
  if (c && Date.now() - c.checked < 5 * 60_000) return c;
  if (!Bun.which("gh")) return c; // Bun.spawn throws on a missing binary, which would fail the whole tick
  const p = Bun.spawn(["gh", "api", "rate_limit"], { stdout: "pipe", stderr: "ignore" }); // free call
  const out = await new Response(p.stdout).text();
  if ((await p.exited) !== 0) return c;
  try {
    const r = JSON.parse(out).resources;
    const v = { core: r.core.remaining, graphql: r.graphql.remaining, reset: Math.min(r.core.reset, r.graphql.reset) * 1000, checked: Date.now() };
    mkdirSync(join(CACHE, ".."), { recursive: true });
    writeFileSync(CACHE, JSON.stringify(v));
    return v;
  } catch { return c; }
}

/** Pause GitHub-heavy tasks while quota is low (leaves the owner headroom on the shared account). */
export async function githubStarved(cfg: Cfg): Promise<{ starved: boolean; note: string }> {
  const r = await rate();
  if (!r) return { starved: false, note: "" };
  const min = cfg.github?.min_remaining ?? 1000;
  const mins = Math.max(0, Math.round((r.reset - Date.now()) / 60_000));
  return {
    starved: (r.core < min || r.graphql < min) && r.reset > Date.now(),
    note: `GitHub quota (shared with the owner): REST ${r.core}, GraphQL ${r.graphql} left, resets in ${mins}m. Use normal gh commands `
      + `(gh pr list/view/diff/checks, gh issue list/view, gh search, gh run list/view); \`gh api\` only for graphql or one notifications call.`,
  };
}

/** The shared config.toml with `login` where `[owner] github` still has the template's; any other value, "" too, is the owner's. */
export const withOwnerLogin = (toml: string, login: string): string =>
  toml.replace(new RegExp(`^(\\[owner\\][^\\n]*\\n(?:(?!\\s*\\[)[^\\n]*\\n)*?\\s*github\\s*=\\s*)"${TEMPLATE_GITHUB}"`, "m"), (_, before: string) => `${before}"${login}"`);

async function ghLogin(): Promise<string> {
  if (!Bun.which("gh")) return "";
  const p = Bun.spawn(["gh", "api", "user", "--jq", ".login"], { stdout: "pipe", stderr: "ignore", timeout: 10_000 });
  const out = (await new Response(p.stdout).text()).trim();
  return (await p.exited) === 0 ? out : "";
}

let loginAsked = 0;
/** Nothing in the setup asks for the owner's GitHub login, and without it Zeno's line names nobody ("an AI team"). The primary
 *  takes the account `gh` is signed in to, which is the one Zeno posts from. Asked hourly until it is known: `gh` may be signed in later. */
export async function fillOwnerLogin(cfg: Cfg, host: string, ask: () => Promise<string> = ghLogin): Promise<void> {
  if (cfg.owner?.github !== TEMPLATE_GITHUB || Date.now() - loginAsked < 3_600_000) return;
  loginAsked = Date.now();
  const login = await ask().catch(() => "");
  if (!/^[a-z\d][\w-]*$/i.test(login)) return; // signed out, or an app's "name[bot]", which is nobody to mention
  await locked(async () => {
    await _pull();
    const f = P("config.toml"), toml = existsSync(f) ? readFileSync(f, "utf8") : "", next = withOwnerLogin(toml, login);
    if (next === toml || loadConfig().owner?.github !== TEMPLATE_GITHUB) return; // set by hand meanwhile
    writeFileSync(f, next);
    await _commitPush(`[${host}] owner's GitHub account`);
    if (loadConfig().owner?.github !== login) return; // another machine changed the file, and its copy won: in an hour again
    journal(host, L(`👤 your GitHub account is ${login}, from gh on this machine: the line under what Zeno posts names it. Another one: [owner] github in config.toml`,
      `👤 已从本机的 gh 填入你的 GitHub 账号 ${login}，Zeno 发出内容末尾的标注会写上它。要换成别的，改 config.toml 的 [owner] github`));
  });
}
