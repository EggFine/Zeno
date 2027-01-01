// How much of each AI subscription is used and when it starts over, before it runs out. The CLIs tell without a prompt, so asking
// uses none of it: Claude Code on its control channel (`get_usage`, undocumented), Codex through its app server, Antigravity
// with `agy usage --json`. One that gives no answer, or another one than expected, shows no numbers; nothing else depends on them.
// The readings stay in ~/.zeno/accounts/quota.json and go out with the heartbeat, which is sent anyway.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { QuotaWindow } from "../../src/state/quota";
import { HOME_DIR, unshim } from "./core";

const DIR = join(HOME_DIR, "accounts"), FILE = join(DIR, "quota.json");
const ASK_EVERY = 15 * 60_000, RETRY_AFTER = 60 * 60_000, KEEP = 3 * 3600_000, TIMEOUT = 20_000;
const WEEK = 7 * 24 * 60;

// ------------------------------------------------------------------ what the CLIs answer
const percent = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : undefined);
/** An ISO time from one, or from seconds since 1970. */
const time = (v: unknown): string | undefined => {
  const ms = typeof v === "number" ? v * 1000 : typeof v === "string" ? Date.parse(v) : NaN;
  return ms > 0 && ms < 8e15 ? new Date(ms).toISOString() : undefined;
};
const reading = (mins: number, used: unknown, resets: unknown, model?: string): QuotaWindow[] => {
  const pct = percent(used), at = time(resets);
  return pct === undefined ? [] : [{ mins, ...(model ? { model } : {}), used: pct, ...(at ? { resets: at } : {}) }];
};

/** Claude Code's `get_usage`. A model's own limit counts only once it is used: every account lists some at 0. */
export function claudeQuota(raw: any): QuotaWindow[] {
  const r = raw?.rate_limits_available === false ? undefined : raw?.rate_limits;
  const own = (model: unknown, used: unknown, resets: unknown) => (typeof model === "string" && model && percent(used) ? reading(WEEK, used, resets, model) : []);
  const scoped = (Array.isArray(r?.limits) ? r.limits : []).filter((l: any) => l?.kind === "weekly_scoped").flatMap((l: any) => own(l.scope?.model?.display_name, l.percent, l.resets_at));
  return [
    ...reading(5 * 60, r?.five_hour?.utilization, r?.five_hour?.resets_at),
    ...reading(WEEK, r?.seven_day?.utilization, r?.seven_day?.resets_at),
    ...(scoped.length ? scoped : [...own("Opus", r?.seven_day_opus?.utilization, r?.seven_day_opus?.resets_at), ...own("Sonnet", r?.seven_day_sonnet?.utilization, r?.seven_day_sonnet?.resets_at)]),
  ];
}

/** Codex's `account/rateLimits/read`: one or two windows, each with its own length. */
export function codexQuota(raw: any): QuotaWindow[] {
  return [raw?.rateLimits?.primary, raw?.rateLimits?.secondary].flatMap((w: any) =>
    (typeof w?.windowDurationMins === "number" && w.windowDurationMins > 0 ? reading(w.windowDurationMins, w.usedPercent, w.resetsAt) : []));
}

/** `agy usage --json`: Gemini and the other models have windows of their own, each with what is left of it (0 to 1). */
export function agyQuota(raw: any): QuotaWindow[] {
  const groups = raw?.command?.data?.groups;
  return (Array.isArray(groups) ? groups : []).flatMap((g: any) => (Array.isArray(g?.buckets) ? g.buckets : []).flatMap((b: any) => {
    const mins = b?.window === "5h" ? 5 * 60 : b?.window === "weekly" ? WEEK : 0;
    return mins && typeof b.remaining_fraction === "number" ? reading(mins, (1 - b.remaining_fraction) * 100, b.reset_time, String(g.name ?? "").replace(/ models$/i, "").replace(" and ", " / ")) : [];
  }));
}

// ------------------------------------------------------------------ asking them
/** Start a CLI, write it `lines` and read its answers, one per line, until `pick` takes one. Without lines it is not a
 *  conversation: all it prints is one answer. Null when none comes in time. */
export async function converse(cmd: string[], env: Record<string, string>, lines: object[], pick: (m: any) => unknown, timeout = TIMEOUT): Promise<unknown> {
  mkdirSync(DIR, { recursive: true });
  const proc = Bun.spawn(unshim(cmd), { cwd: DIR, env: { ...process.env, ...env }, stdin: "pipe", stdout: "pipe", stderr: "ignore", windowsHide: true, detached: process.platform !== "win32" });
  const take = (line: string) => { try { return pick(JSON.parse(line)); } catch { return undefined; } };
  const answer = async () => {
    if (!lines.length) { proc.stdin.end(); return take(await new Response(proc.stdout).text()) ?? null; }
    for (const l of lines) proc.stdin.write(JSON.stringify(l) + "\n");
    proc.stdin.flush();
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of proc.stdout) {
      buf += dec.decode(chunk, { stream: true });
      const whole = buf.split("\n");
      buf = whole.pop()!;
      for (const line of whole) { const r = take(line); if (r !== undefined) return r; }
    }
    return null;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([answer().catch(() => null), new Promise<null>((done) => { timer = setTimeout(() => done(null), timeout); })]);
  } finally {
    clearTimeout(timer);
    // the end of its input ends it, with a login it may be renewing written in full; one that stays is stopped, with what it started
    try { proc.stdin.end(); } catch {}
    if ((await Promise.race([proc.exited, Bun.sleep(2000).then(() => "stays" as const)])) === "stays") {
      if (process.platform === "win32") Bun.spawnSync(["taskkill", "/PID", String(proc.pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore", windowsHide: true, timeout: 5000 });
      else try { process.kill(-proc.pid, "SIGKILL"); } catch { proc.kill(9); }
    }
  }
}

/** What a CLI says of the account in `env`; empty when it does not tell. */
export async function askQuota(cli: string, env: Record<string, string>): Promise<QuotaWindow[]> {
  if (cli === "claude") {
    const ask = (id: string, request: object) => ({ type: "control_request", request_id: id, request });
    // Nobody's hooks, plugins or MCP servers start for this, and it leaves no conversation behind. Without its settings the CLI
    // needs their `env` from us: a proxy is set there.
    const { claudeSettingsPath, userSettingsEnv } = await import("./brain"); // which imports accounts.ts, which imports this
    env = { ...userSettingsEnv(claudeSettingsPath({ ...process.env, ...env })), ...env };
    return claudeQuota(await converse(["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"], env,
      [ask("hello", { subtype: "initialize" }), ask("usage", { subtype: "get_usage", skip_behaviors: true })],
      (m) => (m.type === "control_response" && m.response?.request_id === "usage" ? m.response.response ?? null : undefined)));
  }
  if (cli === "codex") return codexQuota(await converse(["codex", "app-server"], env,
    [{ id: 1, method: "initialize", params: { clientInfo: { name: "zeno", title: null, version: "1" }, capabilities: null } }, { method: "initialized" }, { id: 2, method: "account/rateLimits/read", params: null }],
    (m) => (m.id === 2 ? m.result ?? null : undefined)));
  if (cli === "agy") return agyQuota(await converse(["agy", "usage", "--json"], env, [], (m) => m));
  return [];
}

// ------------------------------------------------------------------ what was read last
/** `login` is whose account it was: another sign-in makes an older reading somebody else's. */
type Kept = { login: string; asked: number; read?: number; windows?: QuotaWindow[] };
let unsaved: Record<string, Kept> | undefined; // on a full disk: or every tick would ask again
export function keptQuotas(): Record<string, Kept> {
  if (unsaved) return unsaved;
  try { const all = JSON.parse(readFileSync(FILE, "utf8")); return all && typeof all === "object" && !Array.isArray(all) ? all : {}; } catch { return {}; }
}
/** The last reading, unless it is another sign-in's or hours old. */
export const quotaOf = (k: Kept | undefined, login: string, now = Date.now()): QuotaWindow[] | undefined =>
  (k?.windows?.length && k.login === login && now - (k.read ?? 0) < KEEP ? k.windows : undefined);

/** Every quarter of an hour, and as soon as a window has started over; an hour after an account that did not tell. */
export function quotaDue(k: Kept | undefined, login: string, now = Date.now()): boolean {
  if (!k || k.login !== login || k.asked > now) return true;
  if (k.read !== k.asked) return now - k.asked >= RETRY_AFTER;
  return now - k.asked >= ASK_EVERY || !!k.windows?.some((w) => w.resets && Date.parse(w.resets) > k.asked && Date.parse(w.resets) <= now);
}

/** An account that did not tell this time keeps its last reading. */
export function keepQuota(key: string, login: string, windows: QuotaWindow[], now = Date.now()) {
  const all = keptQuotas(), had = all[key]?.login === login ? all[key] : undefined;
  all[key] = windows.length ? { login, asked: now, read: now, windows } : { login, asked: now, read: had?.read, windows: had?.windows };
  try { mkdirSync(DIR, { recursive: true }); writeFileSync(FILE, JSON.stringify(all, null, 2), { mode: 0o600 }); unsaved = undefined; } catch { unsaved = all; }
}
