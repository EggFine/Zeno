// Routines every Zeno deployment can turn on (all off until the owner does), defined with the code (not in config.toml) so fixes and new safety checks reach
// every fleet with the next update. A [[routine]] of the same name in config.toml replaces one; the settings page can
// turn one off (settings.json routines.<name>.enabled) like any other routine.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { intervalMinutes, validEvery } from "../../src/state/schedule";

/** The built-in weekly routine (same-name [[routine]] in config.toml overrides it, and the settings page turns it on). Each machine checks itself; the result goes to the owner as the task's result. */
const SECURITY_ROUTINE = {
  name: "security-check",
  enabled: false,
  every: "weekly MON 09:00",
  scheduler: "each",
  agent: "ops-watcher",
  readonly: true,
  priority: "normal",
  prompt: `Weekly security check of THIS computer and of the Zeno deployment. Read-only: observe and report, change nothing.
1. Run \`zeno security\` and include its output as is (Worker: 2FA, sessions, OAuth clients, owner allow-list, mail, IP allow-list; this machine's Zeno files and listening address).
2. Check this computer with read-only commands that fit its OS (skip what doesn't apply, never use sudo or anything that prompts):
   - OS and package updates pending (security ones first); last reboot if a kernel update is waiting
   - firewall on; listening sockets reachable beyond localhost (ss -ltnp / lsof -iTCP -sTCP:LISTEN) and what owns them
   - SSH server: running? PasswordAuthentication / PermitRootLogin; ~/.ssh keys and authorized_keys permissions
   - disk encryption (FileVault / LUKS), screen lock / auto-login
   - recent logins (last / log show) from unexpected places; new launch agents, systemd user units or cron jobs
   - secrets readable by others: ~/.zeno, ~/.claude, ~/.codex, ~/.config/gh, ~/.aws, .env files in ~/work (permissions only, never print contents)
3. Write the full report to reports/security/<YYYY-MM-DD>-<host>.md: a verdict line, then findings by risk (high / medium / low), each with the evidence and the exact fix command.
4. Result summary for the owner: one verdict line (e.g. "This machine: 2 high-risk") plus the high-risk items and the report path. If anything is high risk, use needs_decision with options to fix now (as a gated follow-up) or accept; otherwise done.`,
};

/** Weekly usage report: computed from the hub files by code (backend/src/usage-report.ts, no AI run), saved under
 *  reports/usage/ and posted to the main chat so everyone using this Zeno can follow how it is used. */
const USAGE_ROUTINE = {
  name: "usage-report",
  kind: "usage-report",
  enabled: false,
  every: "weekly MON 09:00",
  scheduler: "primary",
};

/** Daily Discord digest (backend/src/discord.ts): the spool since the last digest, for the owner. */
const DIGEST_ROUTINE = {
  name: "discord-digest",
  enabled: false,
  every: "daily 10:00",
  scheduler: "primary",
  // only while the Discord watch is on (Settings → Discord); backend/src/cli.ts skips it otherwise
  only_if: "discord",
  agent: "lead",
  priority: "normal",
  // the spool's size: unchanged since the last run (or Discord off) → no AI run
  signal: "zeno discord size",
  prompt: `Daily Discord community digest. Run \`zeno discord digest --mark\` once and work only from its output (messages since the last digest).
Write for the owner, in the language set by [owner] language in config.toml (Chinese when unset), short:
1. Topics people discussed (1 line each).
2. Feedback and feature requests, each with a matching GitHub issue link if one exists (gh search issues in the owner's repositories, listed in memory/projects.md), else "no issue".
3. Likely bugs, same format.
4. Questions still unanswered (not marked "Zeno answered"), with the channel and message id, and anything about roadmap, dates, business or people that only the owner should answer.
Never repeat items from earlier digests (check the previous discord-digest task result). Do not reply on Discord from this task. If the output says there are no new messages, return done with "Discord: 今天没有新消息".`,
};

export const BUILTIN_ROUTINES: Record<string, unknown>[] = [SECURITY_ROUTINE, USAGE_ROUTINE, DIGEST_ROUTINE];

/** What may differ from the routine Zeno ships without making it another one: whether and when it runs, and what it is called. */
const FREE = new Set(["enabled", "every", "title", "desc"]);
const DAY = 24 * 60;
/** Every routine that comes with Zeno: the ones above, and those a new install gets in its config.toml. */
let shipped: Record<string, unknown>[] | undefined;
function shippedRoutines(): Record<string, unknown>[] {
  if (shipped) return shipped;
  const f = resolve(import.meta.dir, "../templates/config.toml");
  const own = existsSync(f) ? (Bun.TOML.parse(readFileSync(f, "utf8")) as { routine?: Record<string, unknown>[] }).routine ?? [] : [];
  return (shipped = [...BUILTIN_ROUTINES, ...own]);
}
/** True when this is a routine as Zeno ships it, doing the same by the same member with nothing added, at most once a day. The
 *  name alone proves nothing: a member can edit config.toml. The texts are those of 1.0.0 and 1.0.1 too; when one is changed here,
 *  installs that have the one before are asked about it again unless that is accepted as well. */
export function isShipped(r: Record<string, unknown>): boolean {
  const ship = shippedRoutines().find((s) => s.name === r.name), every = String(r.every ?? "");
  return !!ship && validEvery(every) && (intervalMinutes(every) ?? DAY) >= DAY && [...new Set([...Object.keys(ship), ...Object.keys(r)])].every((k) => FREE.has(k) || Bun.deepEquals(ship[k], r[k], true));
}
