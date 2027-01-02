// hub init / install / update — out-of-the-box setup and self-update.
import { $ } from "bun";
import { closeSync, cpSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, uptime } from "node:os";
import { join, win32 } from "node:path";
import { type Cfg, CODE, DATA, HOME_DIR, P, isCloudDeployHost, runningRev } from "./core";
import { alive, leaseHeld, registerAgent, unregisterAgent } from "./bench";
import { pairOf } from "../../src/state/pair";
import { machineName } from "./machine";
import { sample } from "./resources";

const STATE_DIRS = [
  "tasks/proposed", "tasks/rejected", "tasks/waiting", "tasks/inbox", "tasks/active", "tasks/blocked", "tasks/failed", "tasks/done",
  "decisions/open", "decisions/closed", "journal", "fleet/hosts", "reports/daily", "evolution", "reviews",
];

/** Copy template files that don't exist yet (never overwrite user-evolved agents/memory/policies). */
function seedTemplates() {
  const walk = (rel: string) => {
    for (const e of readdirSync(join(CODE, "backend", "templates", rel), { withFileTypes: true })) {
      const r = join(rel, e.name);
      if (e.isDirectory()) { mkdirSync(P(r), { recursive: true }); walk(r); }
      else if (!existsSync(P(r))) cpSync(join(CODE, "backend", "templates", r), P(r));
    }
  };
  walk("");
  for (const d of STATE_DIRS) { mkdirSync(P(d), { recursive: true }); if (!readdirSync(P(d)).length) writeFileSync(P(d, ".gitkeep"), ""); }
}

/** Whether the last joinViaLogin failed for the link, the code or the lack of one, so that a new one helps; not for the network or the server. */
export let joinRefused = false;
/** A machine that joins: the owner signs in here, with a pairing link (`zeno pair` on the first machine, or Settings on a device
 *  that is signed in) or by email → POST /api/host/join → this machine's token. */
export async function joinViaLogin(url: string, host: string, pairCode?: string, ask: (q: string) => string | null = prompt): Promise<string | null> {
  const post = async (path: string, body: unknown, auth?: string) => {
    const r = await fetch(url + path, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) } }).catch(() => null);
    return { ok: !!r?.ok, status: r?.status ?? 0, json: (await r?.json().catch(() => ({}))) as any };
  };
  const failed = (status: number, line: string) => { console.error(line); joinRefused = status >= 400 && status < 500; return null; };
  joinRefused = true;
  const answer = pairCode ?? (ask("pairing link or code (run zeno pair on your first computer), or the owner's email:") ?? "").trim();
  if (!answer) return null;
  let v: Awaited<ReturnType<typeof post>>;
  if (answer.includes("@")) {
    const s = await post("/api/auth/start", { email: answer });
    if (!s.ok) return failed(s.status, `login failed (${s.status}): ${s.json?.error ?? ""}`);
    const code = (ask("code from the email:") ?? "").trim();
    const totp = (ask("6-digit code from the authenticator app:") ?? "").replace(/\s/g, "");
    v = await post("/api/auth/verify", { email: answer, code, totp });
  } else v = await post("/api/auth/pair", { code: pairOf(answer)?.code ?? answer });
  if (!v.ok || !v.json?.session) return failed(v.status, `verification failed (${v.status}): ${v.json?.error ?? ""}`);
  const j = await post("/api/host/join", { host }, v.json.session);
  await post("/api/auth/logout", {}, v.json.session); // the session was only needed to mint the machine token
  if (!j.ok || !j.json?.token) return failed(j.status, `join failed (${j.status}): ${j.json?.error ?? ""}; or use: zeno init ${url} --token <machine-token>`);
  return String(j.json.token);
}

/** `hub init [<hub-url>] [--token <machine-token>]` (the default): join an existing hub as a worker and mirror its data.
 *  `hub init --primary`: the fleet's one primary: deploy your own Worker, seed templates, push them.
 *  A host already set up as the primary (or already joined) keeps its role when init runs again. */
export async function init(opts: { worker?: string; token?: string; primary?: boolean } = {}) {
  const { commitPush, heartbeat, pull, loadConfig, hostName, nameInTeam, onlineHosts } = await import("./core");
  const { readHubToml, resetSyncState, syncMode, writeHubToml } = await import("./sync");
  mkdirSync(DATA, { recursive: true });
  const joinedHere = existsSync(P("config.local.toml")); // written last: the data alone may be from a join that was cut off
  // the data folder was deleted: everything comes anew. By the old record nothing would, and all that is missing here would
  // go up as deleted, for the whole team
  if (!existsSync(P("config.toml"))) resetSyncState();
  const me = hostName(loadConfig());
  const joined = readHubToml().cloud?.url;
  const primaryHere = joinedHere && existsSync(P("config.toml")) && new RegExp(`^\\s*primary\\s*=\\s*"${me}"`, "m").test(readFileSync(P("config.toml"), "utf8"));
  /** The end of a join: the name this computer goes by, its own settings, and its first sign of life. */
  const finish = async (url: string) => {
    const cfg = loadConfig(), file = P("config.local.toml");
    let name = process.env.HUB_HOST || cfg.host?.name ? me : nameInTeam(me, cfg, joinedHere && url === joined); // one that was set stays
    // the primary may be the computer this one was bought to replace, switched off a day or some minutes ago; nothing runs the
    // team until one has its name
    const primary = name !== me && cfg.fleet?.primary === me, online = onlineHosts(cfg).some((h) => h.host === me);
    if (primary && process.stdin.isTTY && /^\s*y/i.test(prompt(`your team's primary is named ${me} too, and it ${online
      ? "still looks online. Does this computer replace it? If so, Zeno must not run there any more" : "is not online. Does this computer replace it?"} [y/N]`) ?? "")) name = me;
    if (name !== me) {
      writeHubToml({ host: { name } }); // not in the data folder: it stays when that one is made anew
      console.log(`! your team already has another computer named ${me}, so this one is now called ${name}\n  ${primary
        ? `that one is the primary and ${online ? "still looks online" : "is not online"}. If this computer replaces it, ${online ? "stop Zeno there, then" : "no primary runs until you"} set name = "${me}" under [host] in ${file}`
        : `to call it something else, set name under [host] in ${file}`}`);
    }
    writeLocalConfig(name);
    heartbeat(loadConfig(), 0); // so that the next one to join sees this name taken
    if (!(await commitPush(`[${name}] joined`))) console.error("could not tell the team yet; the service will once it runs");
    console.log(`✔ joined ${url} as ${name}; data mirrored to ${DATA}\n  next: hub install   (runs the daemon as a service)`);
  };
  if (!opts.primary && !primaryHere) {
    const given = (opts.worker || joined || (prompt("pairing link (run zeno pair on your first computer), or your Zeno address (set up the first computer with --primary):") ?? "")).trim();
    const pair = pairOf(given), url = pair?.url ?? given.replace(/\/$/, "");
    if (!url) { console.error("no zeno URL: run init <zeno-url>, or init --primary on the machine that hosts it"); process.exitCode = 2; return; } // 2: nothing is broken, a new link helps (install.sh)
    const token = opts.token ?? (url === joined && !pair ? readHubToml().server?.token : undefined) ?? await joinViaLogin(url, me, pair?.code);
    if (!token) { process.exitCode = joinRefused ? 2 : 1; return; }
    writeHubToml({ cloud: { url }, server: { token } });
    // The first pull mirrors all of the data and can take minutes: show it moving instead of a silent terminal.
    let shown = false;
    const progress = (files: number, bytes: number) => {
      shown = true;
      process.stdout.write(`\r  syncing from ${url}: ${files.toLocaleString("en-US")} files, ${(bytes / 1e6).toFixed(1)} MB`);
    };
    const synced = await pull({ progress });
    if (shown) process.stdout.write("\n");
    if (!synced) { console.error(`could not sync from ${url} (check the URL / token)`); process.exitCode = 1; return; }
    return finish(url);
  }
  // `init --primary <url> --token <HUB_TOKEN>`: adopt a Worker deployed with the Deploy to Cloudflare button
  // (deploy/cloudflare) instead of deploying one with wrangler
  const adopt = opts.primary && opts.worker ? adoptedWorker(opts.worker, opts.token) : undefined;
  if (adopt === null) { process.exitCode = 1; return; }
  if (adopt) writeHubToml({ cloud: adopt.cloud, server: { token: adopt.token } });
  if (await syncMode() === "remote" && !(await pull()) && adopt) { // re-running init: start from what the Worker has
    console.error(`could not sync from ${adopt.cloud.url}: check the URL and that --token is the Worker's HUB_TOKEN`);
    process.exitCode = 1;
    return;
  }
  // another computer is at work under this name, as both took themselves for the primary: this one joins with its own
  if (!opts.primary && joined && !loadConfig().host?.name && nameInTeam(me, loadConfig(), true) !== me) return finish(joined);
  seedTemplates();
  const cfgPath = P("config.toml");
  let cfg = readFileSync(cfgPath, "utf8");
  if (adopt) { // record it in the shared config too, as `zeno cloud deploy` does
    const { withCloud } = await import("./cloud"), same = (Bun.TOML.parse(cfg) as Cfg).cloud?.url === adopt.cloud.url;
    try { cfg = withCloud(cfg, { ...adopt.cloud, ...(same ? {} : { account: null, domain: null }) }); } // those of another Worker lead elsewhere
    catch (e) { console.error((e as Error).message); process.exitCode = 1; return; }
    writeFileSync(cfgPath, cfg);
  }
  if (cfg.includes('"__LANGUAGE__"')) { cfg = cfg.replace('"__LANGUAGE__"', `"${/^zh/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? "zh" : "en"}"`); writeFileSync(cfgPath, cfg); }
  if (cfg.includes('primary = "__PRIMARY__"')) {
    cfg = cfg.replace('primary = "__PRIMARY__"', `primary = "${me}"`)
      .replace('# url = "__URL__"', `url = "http://${me}:8787"`);
    writeFileSync(cfgPath, cfg);
    console.log(`this host (${me}) is the fleet primary`);
  }
  // the machine token is the Worker's HUB_TOKEN; it stays machine-local (zeno.toml), not in the shared data
  if (!readHubToml().server?.token && !loadConfig().server?.token) writeHubToml({ server: { token: crypto.randomUUID().replace(/-/g, "") } });
  writeLocalConfig(me);
  const c = loadConfig();
  if ((c.fleet?.primary ?? "") === hostName(c) && !c.cloud?.url && !process.env.HUB_SYNC && !process.env.HUB_SYNC_FAKE) {
    const { cloudDeploy } = await import("./cloud"); // the owner's own fixed endpoint on Cloudflare (free)
    await cloudDeploy(c);
    if (!readHubToml().cloud?.url) console.log("Worker not deployed yet; data stays local until you run: hub cloud deploy");
  }
  if (await syncMode() === "remote" && !(await commitPush(`[${me}] init`))) console.error("could not push the initial data; it will sync on the next daemon tick");
  console.log(`✔ data: ${DATA}\n  next: hub install   (runs the daemon as a service)`);
}

/** The [cloud] settings for a Worker someone already deployed (the Deploy to Cloudflare button), or null with the
 *  reason printed. The Worker name is the first label of a workers.dev address; a custom domain keeps "zeno". */
export function adoptedWorker(worker: string, token?: string): { cloud: { url: string; name: string }; token: string } | null {
  const url = worker.trim().replace(/\/$/, "");
  if (!/^https?:\/\/[^/\s]+$/.test(url)) { console.error(`not a Worker address: ${worker} (e.g. https://zeno.<you>.workers.dev)`); return null; }
  if (!token?.trim()) { console.error("--token is required: the HUB_TOKEN you entered when deploying the Worker"); return null; }
  const name = url.match(/^https:\/\/([a-z0-9-]+)\.[a-z0-9-]+\.workers\.dev$/i)?.[1] ?? "zeno";
  return { cloud: { url, name }, token: token.trim() };
}

function writeLocalConfig(me: string) {
  if (!existsSync(P("config.local.toml")))
    writeFileSync(P("config.local.toml"), `# per-machine overrides & secrets (never synced)\n[host]\n# name = "${me}"\n# caps = []\n# max_parallel = 3\n# unattended = true  # a Mac nobody sits at: agents use all its cores, not only the efficiency cores\n# bench_tasks = 2  # benchmark tasks side by side; their measurements still run one at a time\n\n[notify]\n# slack_bot_token = ""\n# discord_bot_token = ""\n`);
}

// ------------------------------------------------------------------ self-update
const REJECTED = () => join(HOME_DIR, "update-rejected"); // machine-local: a release this host already refused
const BLOCKED = () => join(HOME_DIR, "update-blocked"); // machine-local: the last reason an update could not be applied

/** A release whose tests failed here is not tried again until origin moves on — otherwise every check
 *  re-installs the same bad code and wakes the medic again. An explicit `hub update` still retries.
 *  Timeouts are the exception: they measure the host's load, not the code (2026-11-27: a release was refused
 *  on two timeouts under load 176, and this host then sat 8 commits behind for 29 hours because nothing
 *  retries while origin stands still). Those are retried after TIMEOUT_RETRY_MS. */
export const TIMEOUT_RETRY_MS = 6 * 60 * 60_000;
export function updateRejected(up: string, file = REJECTED(), now = Date.now()): boolean {
  try {
    const [sha, at, kind] = readFileSync(file, "utf8").trim().split(/\s+/);
    if (sha !== up) return false;
    return kind === "timeout" ? now - Number(at) < TIMEOUT_RETRY_MS : true;
  } catch { return false; }
}

/** Report a blocked update once per distinct state: an uncommitted file (the medic is told to keep its fix applied
 *  locally) used to freeze self-update for days without a journal line or a medic call. Returns the text when this
 *  state is new, null when it was already reported; the caller journals the returned line. */
export function updateBlocked(detail: string, file = BLOCKED()): string | null {
  try { if (readFileSync(file, "utf8").trim() === detail) return null; } catch {}
  try { mkdirSync(HOME_DIR, { recursive: true }); writeFileSync(file, detail); } catch {}
  return detail;
}

/** Paths from `git status --porcelain` v1 output. Parse line by line, never trim the whole blob first:
 *  an unstaged entry starts with a space (` M src/x.ts`), so trimming makes slice(3) drop the path's first char. */
export function dirtyPaths(porcelain: string): string[] {
  return porcelain.split("\n").filter((l) => l.length > 3).map((l) => l.replace(/^.. /, ""));
}

/** Why a release was refused: a timeout depends on the host's load, a failed assertion (or a dependency install
 *  that failed) on the code. Only a run whose every failure is a timeout counts as "timeout". */
export function rejectionKind(depsExit: number, testOutput: string): { kind: "timeout" | "failure"; failed: number; timedOut: number } {
  const failed = (testOutput.match(/^\(fail\)/gm) ?? []).length;
  const timedOut = (testOutput.match(/timed out after \d+ms/g) ?? []).length;
  return { kind: depsExit === 0 && failed > 0 && timedOut >= failed ? "timeout" : "failure", failed, timedOut };
}

/** How long self-update waits for the release's test suite. The tick loop awaits self-update, so a suite that never
 *  exits stops the heartbeat and the fleet shows the machine offline (2026-12-07: a `bun test` under load 20/10 cores
 *  hung for 35 h; the host left the hosts list and its inbox stopped dispatching). Generous: a loaded Mac has needed
 *  20 min for a suite CI runs in a few. */
export const SUITE_DEADLINE_MS = 30 * 60_000;

/** End a process that was started `detached` (not on Windows) together with everything it started. */
export function killTree(p: Pick<Bun.Subprocess, "pid" | "exitCode" | "kill">) {
  try {
    // Windows has no process groups, and killing only the parent leaves its children running
    if (process.platform !== "win32") process.kill(-p.pid, "SIGKILL");
    else if (p.exitCode === null) Bun.spawnSync(["taskkill", "/PID", String(p.pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore", windowsHide: true, timeout: 5000 });
  } catch {}
  try { p.kill("SIGKILL"); } catch {}
}

/** Run a command to completion, or kill its whole process tree once `ms` passes (caffeinate and bun test's own
 *  workers included, so nothing is left holding the code directory). `started` gets its pid. Time while `held` is true (a
 *  measurement paused it) does not count, and `paused` tells the caller that wall-clock tests in it may have failed for that. */
export async function runWithDeadline(cmd: string[], cwd: string, ms: number, started?: (pid: number) => void, held?: () => boolean): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean; paused: boolean }> {
  const p = Bun.spawn(cmd, { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", detached: process.platform !== "win32", windowsHide: true });
  started?.(p.pid);
  let timedOut = false, paused = false, left = ms, at = Date.now();
  const timer = setInterval(() => {
    const t = Date.now();
    if (held?.()) paused = true; else left -= t - at;
    at = t;
    if (left > 0) return;
    clearInterval(timer);
    timedOut = true;
    killTree(p);
    // A child the kill missed (Git Bash's are not in the Windows process tree) still holds the pipes: stop reading
    setTimeout(() => { for (const r of readers) void r.cancel().catch(() => {}); }, 1000);
  }, Math.min(1000, ms / 4));
  const readers = [p.stdout.getReader(), p.stderr.getReader()];
  const text = async (r: (typeof readers)[number]) => {
    const decoder = new TextDecoder();
    let out = "";
    for (;;) {
      const { done, value } = await r.read();
      if (done) return out + decoder.decode();
      out += decoder.decode(value, { stream: true });
    }
  };
  const [stdout, stderr, exitCode] = await Promise.all([text(readers[0]), text(readers[1]), p.exited]);
  clearInterval(timer);
  return { exitCode: timedOut ? 124 : exitCode, stdout, stderr, timedOut, paused };
}

/** The host's load for the owner's eyes, e.g. "under load 18/8 cores, CPU 68% busy, 16% memory free". */
function hostLoad(cfg: Cfg): string {
  try {
    const s = sample(cfg);
    return `under load ${s.load1}/${s.cores} cores${s.cpuBusyPct == null ? "" : `, CPU ${s.cpuBusyPct}% busy`}, ${s.memFreePct}% memory free`;
  } catch { return "under load"; }
}

/** Save the uncommitted edits (staged or not) at `dir` as a patch under `backupDir`, before a reset deletes them. Returns what
 *  the journal says of it, empty when there were none. */
async function saveEdits(dir: string, backupDir: string): Promise<string> {
  const g = (...a: string[]) => $`git ${a}`.cwd(dir).quiet().nothrow();
  const dirty = dirtyPaths((await g("status", "--porcelain", "--untracked-files=no")).stdout.toString());
  if (!dirty.length) return "";
  const head = (await g("rev-parse", "HEAD")).stdout.toString().trim();
  const patch = join(backupDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${head.slice(0, 7)}.patch`);
  try {
    mkdirSync(backupDir, { recursive: true });
    const diff = await g("diff", "--no-ext-diff", "--no-color", "--binary", "HEAD");
    if (diff.exitCode !== 0) throw new Error("git diff failed");
    // a reset that git refused is tried again, with the same edits there still: one patch of them is enough
    const same = readdirSync(backupDir).filter((f) => f.endsWith(`-${head.slice(0, 7)}.patch`)).map((f) => join(backupDir, f)).find((f) => readFileSync(f).equals(diff.stdout));
    if (!same) writeFileSync(patch, diff.stdout);
    return `discarded local edits ${dirty.join(", ")} (saved to ${same ?? patch})`;
  } catch { return `discarded local edits ${dirty.join(", ")} (could not save a patch)`; }
}

/** Move the checkout at `dir` to `target`, whatever is in the way. Uncommitted edits (staged or not) are saved as a
 *  patch under `backupDir`; commits that `target` lacks stay reachable on a `zeno/local-<sha>` branch; then
 *  `switchTo` (when set) is checked out and reset hard to `target`. `note` says what was set aside, empty when nothing. */
export async function forceToUpstream(dir: string, switchTo: string | null, target: string, backupDir: string): Promise<{ ok: boolean; note: string; from: string; error?: string }> {
  const g = (...a: string[]) => $`git ${a}`.cwd(dir).quiet().nothrow();
  const notes: string[] = [];
  const head = (await g("rev-parse", "HEAD")).stdout.toString().trim();
  const edits = await saveEdits(dir, backupDir);
  if (edits) notes.push(edits);
  const branch = (await g("rev-parse", "--abbrev-ref", "HEAD")).stdout.toString().trim();
  if (switchTo && branch !== switchTo) {
    if (branch === "HEAD") {
      if ((await g("merge-base", "--is-ancestor", "HEAD", target)).exitCode !== 0) {
        const keep = `zeno/local-${(await g("rev-parse", "--short=7", "HEAD")).stdout.toString().trim()}`;
        const existing = (await g("rev-parse", "--verify", "-q", `refs/heads/${keep}`)).stdout.toString().trim();
        if (existing !== head && (await g("branch", keep, "HEAD")).exitCode !== 0)
          return { ok: false, note: notes.join("; "), from: head, error: `could not save detached HEAD on ${keep}` };
        notes.push(`kept detached commits on branch ${keep}`);
      }
    } else if ((await g("cherry", target, "HEAD")).stdout.toString().split("\n").some((l) => l.startsWith("+"))) {
      notes.push(`left branch ${branch} with commits not on ${target}`);
    }
    const sw = await g("checkout", "-f", "-q", switchTo);
    if (sw.exitCode !== 0) return { ok: false, note: notes.join("; "), from: head, error: (sw.stderr.toString() || sw.stdout.toString()).trim().slice(-300) };
  }
  if ((await g("cherry", target, "HEAD")).stdout.toString().split("\n").some((l) => l.startsWith("+"))) {
    // local commits upstream lacks (a history rewrite already contains them as new shas, `cherry` sees through it)
    const keep = `zeno/local-${(await g("rev-parse", "--short=7", "HEAD")).stdout.toString().trim()}`;
    await g("branch", "-f", keep, "HEAD");
    notes.push(`kept local commits on branch ${keep}`);
  }
  const from = (await g("rev-parse", "HEAD")).stdout.toString().trim(); // what a failed release rolls back to
  const reset = await g("reset", "--hard", "-q", target);
  if (reset.exitCode !== 0) return { ok: false, note: notes.join("; "), from, error: (reset.stderr.toString() || reset.stdout.toString()).trim().slice(-300) };
  return { ok: true, note: notes.join("; "), from };
}

const DISCARDED = () => join(HOME_DIR, "update-discarded"); // machine-local: patches of the local edits an update had to remove
const TESTING = () => join(HOME_DIR, "update-testing"); // machine-local: "<from> <to> <pid>", from before a release is put in place until its tests are over
/** The release that is in place without having passed its tests, or the code that is being deployed (from = to); `busy`: another process
 *  is at it right now. */
function untested(): { from: string; to: string; busy: boolean } | null {
  try {
    const [from, to, pid] = readFileSync(TESTING(), "utf8").trim().split(" "), at = statSync(TESTING()).mtimeMs, t = Date.now();
    // after a reboot, or hours later, that number may belong to any process. This one only asks while it tests nothing itself
    const busy = Number(pid) !== process.pid && alive(Number(pid)) && at > t - uptime() * 1000 - 5000 && t - at < 4 * SUITE_DEADLINE_MS;
    return from && to ? { from, to, busy } : null;
  } catch { return null; }
}
/** False when another process has just taken the code for an update or a deploy of its own. */
function noteUntested(from: string, to: string): boolean {
  try {
    mkdirSync(HOME_DIR, { recursive: true });
    let fd: number;
    try { fd = openSync(TESTING(), "wx"); } catch { if (untested()) return false; fd = openSync(TESTING(), "w"); }
    try { writeFileSync(fd, `${from} ${to} ${process.pid}`); fsyncSync(fd); } finally { closeSync(fd); } // it has to outlive a power cut
  } catch {}
  return true;
}
/** Waits until no other process updates or deploys the code here: `zeno update` and `zeno cloud deploy` in a terminal share one checkout
 *  with the daemon. False: an update was cut off before its tests were over, and git could not take it back. */
async function codeIsFree(): Promise<boolean> {
  if (untested()?.busy) console.log("another update or deploy is under way on this machine; waiting for it");
  do {
    while (untested()?.busy) await Bun.sleep(1000);
    await takeBackUntested();
  } while (untested()?.busy);
  return !untested();
}
/** Runs a deploy on code that has passed its tests and that no update replaces meanwhile. Null: there is none, see codeIsFree. */
export async function onSteadyCode<T>(deploy: () => Promise<T>): Promise<T | null> {
  for (;;) {
    if (!(await codeIsFree())) return null;
    const head = (await $`git rev-parse HEAD`.cwd(CODE).quiet().nothrow()).stdout.toString().trim();
    if (!head) return deploy(); // not a checkout: nothing updates it
    if (noteUntested(head, head)) break;
  }
  try { return await deploy(); } finally { rmSync(TESTING(), { force: true }); }
}

/** A release is in place, and the process that tested it is gone: a crash, a power cut, Ctrl+C in the terminal. Back to the
 *  version before it, so nothing untested stays in use. The release counts as one whose tests timed out: a machine that goes
 *  down under the very tests must not start them again at once. Returns true when this changed the code. */
export async function takeBackUntested(): Promise<boolean> {
  const u = untested();
  if (!u || u.busy) return false;
  if (u.from === u.to) { rmSync(TESTING(), { force: true }); return false; } // it was only deployed
  const g = (...a: string[]) => $`git ${a}`.cwd(CODE).quiet().nothrow();
  const head = (await g("rev-parse", "HEAD")).stdout.toString().trim();
  if (!head) return false;
  const say = async (line: string) => { try { const { loadConfig, hostName, journal } = await import("./core"); journal(hostName(loadConfig()), line); } catch {} };
  if (head === u.to || head === u.from) { // else somebody has moved it since
    // edits made since, or, on the old version still, the ones it had not come to save when it went down amid the switch
    const edits = await saveEdits(CODE, DISCARDED());
    const back = await g("reset", "--hard", "-q", u.from);
    if (back.exitCode !== 0) { // the next look tries again
      const line = `⏸ an interrupted self-update to ${u.to.slice(0, 7)} could not be taken back: ${back.stderr.toString().trim().slice(-300)}`;
      if (updateBlocked(line)) await say(line);
      return false;
    }
    if (head === u.to) await $`bun install --frozen-lockfile`.cwd(CODE).quiet().nothrow();
    if (!updateRejected(u.to)) try { writeFileSync(REJECTED(), `${u.to} ${Date.now()} timeout`); } catch {}
    await say(`↩️ self-update to ${u.to.slice(0, 7)} was interrupted before its tests were over: back on ${u.from.slice(0, 7)}${edits && `; ${edits}`}`);
  }
  rmSync(TESTING(), { force: true });
  return head === u.to;
}

/** Newer code is in place than this process runs: `zeno update` in a terminal or the installer put it there, and nothing
 *  restarted Zeno since. Not a release that is untested or was refused here, nor the commits of somebody who works on Zeno
 *  in this checkout. */
export async function codeWaits(): Promise<boolean> {
  const g = (...a: string[]) => $`git ${a}`.cwd(CODE).quiet().nothrow();
  const head = (await g("rev-parse", "HEAD")).stdout.toString().trim(), running = runningRev().rev;
  if (!head || !running || head === running || untested()) return false;
  try { if (readFileSync(REJECTED(), "utf8").startsWith(head)) return false; } catch {}
  return (await g("merge-base", "--is-ancestor", "HEAD", "@{u}")).exitCode === 0;
}

/** What the Worker is made of: its own code, and the app, whose web client it serves. */
const WORKER_FILES = /^(backend\/cloud\/|src\/|assets\/|App\.tsx$|theme\.json$|nsh\.(json|lock)$)/m;
const DEPLOY_RETRY_MS = 30 * 60_000;
/** Deploys after an update. A failure is told once, until a deploy works again or the owner `asked` for this one, and catchUpWorker tries
 *  again: at the next check, then ever more seldom, at last once a day, as a deploy that fails at its last step still restarts the Worker. */
async function deployWorker(c: Cfg, { asked = false, hasClient = false, now = Date.now() } = {}) {
  const cloud = await import("./cloud");
  const why = await cloud.cloudDeploy(c, hasClient).then((url) => (url ? "" : cloud.lastDeployError || "unknown"), (e) => String(e));
  if (!why) return;
  const last = cloud.lastDeploy(), failed = (last.failed ?? 0) + 1;
  cloud.saveDeploy({ ...last, failed, next: now + Math.min(DEPLOY_RETRY_MS * 2 ** (failed - 1), 24 * 60 * 60_000) - 5 * 60_000 });
  if (failed > 1 && !asked) return;
  const { L, hostName, journal } = await import("./core"), said = why.replace(/\s+/g, " ").trim().slice(-300), auto = c.update?.auto !== false;
  journal(hostName(c), L(`⚠️ the Worker and the web page are still the old version, updating them failed: ${said}. ${auto ? "Zeno tries again by itself; to do it now" : "To try again"}, run \`zeno cloud deploy\``, `⚠️ 云端和网页还是旧版，更新失败：${said}。${auto ? "Zeno 会自己再试；想马上更新" : "要再试一次"}，运行 \`zeno cloud deploy\``));
}

/** At a check that finds the code current, and before any other update can begin: brings the Worker up to date when its last deploy failed, or when the code here (the installer, an
 *  update that was cut off) or the released web client, which is published after its commit, has moved on since. One request to GitHub, none
 *  to the Worker. Leaves the Worker alone on a machine that never deployed it. */
export async function catchUpWorker(now = Date.now()) {
  const c = (await import("./core")).loadConfig(), { lastDeploy } = await import("./cloud"), last = lastDeploy();
  if (untested() || !c.cloud?.url || !isCloudDeployHost(c) || (!last.rev && !last.failed) || now < (last.next ?? 0)) return;
  const { clientRelease, ensureWebClient } = await import("./webclient");
  if (!(await ensureWebClient())) return;
  const changed = async () => { const d = await $`git diff --name-only ${last.rev} HEAD`.cwd(CODE).quiet().nothrow(); return d.exitCode !== 0 || WORKER_FILES.test(d.stdout.toString()); };
  if (last.failed || clientRelease() !== last.client || (await changed())) await deployWorker(c, { hasClient: true, now });
}

/** Why the last selfUpdate returned false: "" when the code was already the newest. */
export let lastUpdateError: "" | "unreachable" | "refused" = "";
/** Move framework code to origin's new commits if they pass tests, overriding local changes. Returns true if updated. */
export async function selfUpdate(opts: { busy?: number; force?: boolean; deploy?: boolean } = {}): Promise<boolean> {
  // Never restart under running work. A caller that says how busy the host is waits until it is idle; the daemon (a host
  // busy for hours, or the owner asking) updates the code now and lets the running tasks finish before it restarts.
  if ((opts.busy ?? 0) > 0 && !opts.force) return false;
  const g = (...a: string[]) => $`git ${a}`.cwd(CODE).quiet().nothrow();
  if (!existsSync(join(CODE, ".git"))) return false;
  lastUpdateError = "";
  if (!(await codeIsFree())) { lastUpdateError = "refused"; return false; }
  // a full fetch also fails on a stale branch name that is in the way of a new one, with main fetched all the same
  if ((await g("fetch", "-q", "origin")).exitCode !== 0 && (await g("fetch", "-q", "origin", "main")).exitCode !== 0) lastUpdateError = "unreachable";
  // The install must track main. A task that branched inside it (e.g. an evolve PR) leaves it following that
  // branch, which reads as "already current" forever. Go back to main; the branch keeps its commits.
  const branch = (await g("rev-parse", "--abbrev-ref", "HEAD")).stdout.toString().trim();
  const onOtherBranch = !!branch && branch !== "main" && (await g("rev-parse", "--verify", "-q", "origin/main")).exitCode === 0;
  let head = (await g("rev-parse", "HEAD")).stdout.toString().trim();
  const target = onOtherBranch ? "origin/main" : "@{u}";
  const up = (await g("rev-parse", target)).stdout.toString().trim();
  if (!up || (head === up && !onOtherBranch)) return false;
  if (!opts.force && updateRejected(up)) return false; // already failed its tests here; wait for the next release
  // Updating always wins over local changes (owner, 2026-12-02): a hand edit or a medic fix left in the install
  // froze a host for days ("self-update blocked — local edits"). Save them first, then follow origin.
  if (!noteUntested((onOtherBranch && (await g("rev-parse", "--verify", "-q", "refs/heads/main")).stdout.toString().trim()) || head, up)) return selfUpdate(opts); // look again after that one
  const forced = await forceToUpstream(CODE, onOtherBranch ? "main" : null, target, DISCARDED());
  if (!forced.ok) { // never test, report and restart on code that was not actually switched
    rmSync(TESTING(), { force: true });
    lastUpdateError ||= "refused";
    if (updateBlocked(`git could not move to ${up.slice(0, 7)}: ${forced.error}`)) {
      try {
        const { loadConfig, hostName, journal } = await import("./core");
        journal(hostName(loadConfig()), `⏸ self-update blocked — git could not move to ${up.slice(0, 7)}: ${forced.error}`);
      } catch {} // a CLI run without a hub still must not fail on the notice
    }
    return false;
  }
  const prev = head;
  head = forced.from; // a failed release rolls back to where this branch was, not to the branch it left
  if (forced.note) {
    try {
      const { loadConfig, hostName, journal } = await import("./core");
      journal(hostName(loadConfig()), `♻️ self-update ${prev.slice(0, 7)} → ${up.slice(0, 7)} overrode local changes: ${forced.note}`);
    } catch {}
  }
  const quiet = async () => { while (leaseHeld()) await Bun.sleep(2000); }; // a measurement that began since the caller looked goes first
  await quiet();
  const deps = await $`bun install --frozen-lockfile`.cwd(CODE).quiet().nothrow();
  // A sleeping Mac can exhaust test timeouts during maintenance wakes. Keep it awake only for validation
  // (-s also prevents system sleep on AC); caffeinate releases its assertions and preserves the test exit code.
  const testCmd = process.platform === "darwin" ? ["/usr/bin/caffeinate", "-is", "bun", "test"] : ["bun", "test"];
  await quiet();
  // Registered like an agent, so a `zeno bench` measurement that starts meanwhile pauses the suite too
  let suite = 0;
  const test = await runWithDeadline(testCmd, CODE, SUITE_DEADLINE_MS, (pid) => { suite = pid; try { registerAgent("self-update", pid); } catch {} }, () => !!leaseHeld());
  try { unregisterAgent("self-update", suite); } catch {}
  if (deps.exitCode !== 0 || test.exitCode !== 0) {
    lastUpdateError ||= "refused";
    const edits = await saveEdits(CODE, DISCARDED()); // made while the tests ran
    const back = await g("reset", "--hard", "-q", head); // roll back a bad release
    await $`bun install --frozen-lockfile`.cwd(CODE).quiet().nothrow();
    if (back.exitCode === 0) rmSync(TESTING(), { force: true }); // else takeBackUntested tries again
    // A suite that outlived its deadline counts as a timeout: it is retried later rather than refused for good
    // and so does one a measurement paused: its wall-clock tests can fail without a fault in the release
    const { kind, timedOut } = (test.timedOut || test.paused) && deps.exitCode === 0
      ? { kind: "timeout" as const, timedOut: 1 }
      : rejectionKind(deps.exitCode, `${test.stdout}\n${test.stderr}`);
    try { mkdirSync(HOME_DIR, { recursive: true }); writeFileSync(REJECTED(), `${up} ${Date.now()} ${kind}`); } catch {}
    console.error(`self-update to ${up.slice(0, 7)} failed tests → rolled back to ${head.slice(0, 7)}`);
    const { hostName, journal, loadConfig } = await import("./core");
    const cfg = loadConfig();
    if (edits) try { journal(hostName(cfg), `♻️ self-update ${up.slice(0, 7)} → ${head.slice(0, 7)} (taken back) ${edits}`); } catch {}
    if (kind === "timeout") {
      // Nothing for the medic to fix: the same suite passed CI, and the timeouts measure this host, not the code
      // (2026-12-02: a Mac with 600 MB of swap left took 20 min over the budget simulation's 2; each attempt woke
      // the medic, which only confirmed the load). Tell the owner, who can free the machine, and retry later.
      const what = test.timedOut ? `the test suite did not finish within ${SUITE_DEADLINE_MS / 60_000} min and was stopped` : test.paused ? "a benchmark measurement paused the test suite" : `${timedOut} test${timedOut === 1 ? "" : "s"} timed out`;
      try { journal(hostName(cfg), `⏳ self-update to ${up.slice(0, 7)} deferred — ${what} ${hostLoad(cfg)}, which measures this machine, not the release. Retrying in ${TIMEOUT_RETRY_MS / 3600_000} h, or run \`zeno update\` once the machine is free.`); } catch {}
      return false;
    }
    const { medic } = await import("./medic");
    void medic(`self-update ${head.slice(0, 7)} → ${up.slice(0, 7)} failed (deps exit ${deps.exitCode}, tests exit ${test.exitCode}); rolled back.\n${test.stdout.toString().slice(-3000)}${test.stderr.toString().slice(-3000)}`,
      cfg, { auto: true, kind: "update" });
    return false;
  }
  for (const f of [TESTING(), REJECTED()]) rmSync(f, { force: true }); // tested, whatever became of it before
  seedTemplates(); // new template agents/policies appear; existing ones untouched
  { // designated deployment host keeps its own Cloudflare hub in step with the code (Worker or app changed)
    const { loadConfig } = await import("./core");
    const c = loadConfig();
    const changed = (await g("diff", "--name-only", head, up)).stdout.toString();
    if (c.cloud?.url && isCloudDeployHost(c) && (opts.deploy || WORKER_FILES.test(changed))) {
      await deployWorker(c, { asked: opts.deploy });
    }
  }
  try { unlinkSync(BLOCKED()); } catch {} // the next block is a new event, not a repeat of this one
  console.log(`self-updated ${head.slice(0, 7)} → ${up.slice(0, 7)}`);
  return true;
}

// ------------------------------------------------------------------ service install
/** Machines installed before the rename keep their service name. */
export const SERVICE = existsSync(join(homedir(), ".config/systemd/user/agent-hub.service")) || existsSync(join(homedir(), "Library/LaunchAgents/com.agent-hub.daemon.plist")) ? "agent-hub" : "zeno";
const LABEL = SERVICE === "agent-hub" ? "com.agent-hub.daemon" : "com.eggfine.zeno.daemon";
const xml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** The Windows Scheduled Task, as Task Scheduler XML.
 *  - No window: bun is a console program, so a plain task opened a terminal window (titled "claude" by the agents
 *    sharing it). Closing it ended the daemon and every running agent at once (exit 0xC000013A, 2026-11-27).
 *    A headless conhost gives the same console without a window; the task stays in the logon session, so GUI work
 *    still has a desktop. Output goes to logs/daemon.log, as on macOS.
 *  - Kept alive: nothing restarted the daemon after `zeno restart`, a self-update or a crash (launchd has KeepAlive,
 *    systemd Restart=always). A time trigger from the install on repeats every minute and IgnoreNew drops the repeat
 *    while it runs. A repeat on the logon trigger only begins at the next logon: installed in a running session, the
 *    daemon exited by `zeno restart` stayed down (2026-11-27). The logon trigger starts it at logon.
 *    `zeno stop` disables the task so the repeat does not bring it back.
 *  - No battery or 72-hour limits (schtasks' defaults). */
export function winTaskXml(user: string, bun: string, cli: string, log: string, windir = "C:\\Windows", now = new Date()): string {
  const run = `--headless cmd.exe /d /c ""${bun}" "${cli}" start --foreground >> "${log}" 2>&1"`;
  const p = (n: number) => String(n).padStart(2, "0");
  const start = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}T${p(now.getHours())}:${p(now.getMinutes())}:00`; // local time
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Zeno fleet daemon</Description></RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>${xml(user)}</UserId>
    </LogonTrigger>
    <TimeTrigger>
      <Enabled>true</Enabled>
      <StartBoundary>${start}</StartBoundary>
      <Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <StartWhenAvailable>true</StartWhenAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <Enabled>true</Enabled>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec><Command>${xml(win32.join(windir, "System32", "conhost.exe"))}</Command><Arguments>${xml(run)}</Arguments></Exec>
  </Actions>
</Task>
`;
}

/** Write a launch agent without loading it; also supports fresh macOS accounts. */
export function writeMacAgent(home: string, data: string, bun: string, cli: string, path: string, label: string): string {
  const plist = join(home, `Library/LaunchAgents/${label}.plist`);
  mkdirSync(join(plist, ".."), { recursive: true });
  mkdirSync(join(data, "logs"), { recursive: true });
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${xml(label)}</string>
  <key>ProgramArguments</key><array><string>/usr/bin/caffeinate</string><string>-i</string><string>${xml(bun)}</string><string>${xml(cli)}</string><string>start</string><string>--foreground</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(path)}</string><key>HUB_DATA</key><string>${xml(data)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ExitTimeOut</key><integer>5400</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${xml(join(data, "logs", "daemon.log"))}</string>
  <key>StandardErrorPath</key><string>${xml(join(data, "logs", "daemon.log"))}</string>
</dict></plist>
`);
  return plist;
}

export async function install() {
  const bun = Bun.which("bun") ?? join(homedir(), ".bun/bin/bun");
  const cli = join(CODE, "backend", "src", "cli.ts");
  const path = [join(homedir(), ".bun/bin"), join(homedir(), ".local/bin"), join(homedir(), ".cargo/bin"), join(homedir(), "go/bin"), join(homedir(), ".local/share/mise/shims"),
    join(homedir(), ".local/share/mise/command-wrappers/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].join(":");
  if (process.platform === "linux") {
    const unit = join(homedir(), `.config/systemd/user/${SERVICE}.service`);
    mkdirSync(join(unit, ".."), { recursive: true });
    writeFileSync(unit, `[Unit]
Description=Zeno fleet daemon
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=${bun} ${cli} start --foreground
Restart=always
RestartSec=10
# stopping lets running agents finish (the daemon drains), so a restart never throws work away.
# The stop timeout must outlast the longest agent run (clis.timeout_minutes, default 60), or systemd
# SIGKILLs the agents mid-run and the restarted daemon redoes them.
KillMode=mixed
TimeoutStopSec=90min
Environment=PATH=${path}
Environment=HUB_DATA=${DATA}
Nice=5
# the daemon itself holds a systemd-inhibit sleep lock while it runs (backend/src/awake.ts)

[Install]
WantedBy=default.target
`);
    await $`systemctl --user daemon-reload`.nothrow();
    await $`systemctl --user enable --now ${SERVICE}.service`.nothrow();
    await $`loginctl enable-linger ${process.env.USER ?? ""}`.nothrow(); // run without a login session / monitor
    console.log(`✔ systemd user service installed: ${unit}
  logs:   journalctl --user -u ${SERVICE} -f
  24/7:   linger enabled (runs with no one logged in). To prevent sleep on this always-on box:
          sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`);
  } else if (process.platform === "darwin") {
    const plist = writeMacAgent(homedir(), DATA, bun, cli, path, LABEL);
    await $`launchctl bootout gui/${process.getuid!()} ${plist}`.quiet().nothrow();
    await $`launchctl bootstrap gui/${process.getuid!()} ${plist}`;
    console.log(`✔ launchd agent installed: ${plist} (starts at login; the daemon blocks idle and system sleep while it runs). Keep a primary Mac logged in and awake: sleep, logout or closing the lid pauses coordination until it returns.`);
  } else if (process.platform === "win32") {
    const log = join(DATA, "logs", "daemon.log");
    mkdirSync(join(DATA, "logs"), { recursive: true });
    const user = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${process.env.USERNAME}` : process.env.USERNAME ?? "";
    const file = join(HOME_DIR, "zeno-task.xml");
    mkdirSync(HOME_DIR, { recursive: true });
    writeFileSync(file, Buffer.from(`﻿${winTaskXml(user, bun, cli, log, process.env.SystemRoot ?? process.env.windir)}`, "utf16le")); // schtasks reads UTF-16
    const r = await $`schtasks /Create /F /TN ${SERVICE} /XML ${file}`.nothrow();
    if (r.exitCode !== 0) return void console.log(`✗ schtasks could not create the task: ${r.stderr.toString().trim()}`);
    await $`schtasks /Run /TN ${SERVICE}`.nothrow();
    console.log(`✔ Scheduled Task '${SERVICE}' installed (runs at logon without a window, restarted within a minute when it exits). Logs: ${log}. Disable sleep: powercfg /change standby-timeout-ac 0`);
  }
}

// ------------------------------------------------------------------ service control (zeno start / stop / status)
export type ServiceManager = "launchd" | "systemd" | "schtasks";
/** What the OS service manager says about Zeno on this machine. */
export type ServiceState = { manager: ServiceManager | null; installed: boolean; running: boolean; pid?: number; since?: string; lastExit?: string; logs?: string };

/** `launchctl print gui/<uid>/<label>`: only the job's own (one-tab) lines; nested endpoints print their own `state`. */
export function parseLaunchctl(out: string): Pick<ServiceState, "running" | "pid" | "lastExit"> {
  const pid = Number(out.match(/^\tpid = (\d+)/m)?.[1]) || undefined;
  const lastExit = out.match(/^\tlast exit code = (.+)$/m)?.[1]?.trim();
  return { running: /^\tstate = running$/m.test(out), pid, lastExit };
}

/** `systemctl --user show <unit> -p LoadState,ActiveState,SubState,MainPID,ActiveEnterTimestamp`. */
export function parseSystemctl(out: string): Pick<ServiceState, "installed" | "running" | "pid" | "since"> {
  const v = Object.fromEntries(out.split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
  return { installed: v.LoadState === "loaded", running: v.ActiveState === "active" || v.ActiveState === "deactivating",
    pid: Number(v.MainPID) || undefined, since: v.ActiveState === "active" && v.ActiveEnterTimestamp ? v.ActiveEnterTimestamp : undefined };
}

/** `schtasks /Query /TN <name> /FO LIST /V`: the Status line says Running / Ready / Disabled (in Windows' own language). */
export function parseSchtasks(out: string): Pick<ServiceState, "running" | "lastExit"> {
  return { running: /^Status:\s+Running/im.test(out), lastExit: out.match(/^Last Result:\s+(.+)$/im)?.[1]?.trim() };
}

/** What `zeno restart` and, on Windows, `zeno stop` ask of the running daemon: "<when> [force] [stop]". The daemon takes the file away. */
export const RESTART_FLAG = () => P("..", "restart-requested");

/** Daemon side of `zeno stop` on Windows: true once per request to stop. Taking the flag away tells `zeno stop` that the daemon heard it. */
export function takeStop(file = RESTART_FLAG()): boolean {
  try {
    if (!readFileSync(file, "utf8").includes("stop")) return false;
    unlinkSync(file);
    return true;
  } catch { return false; }
}

/** A request from before this daemon started is settled: the daemon it was meant for is gone, and this one runs the new code. */
export function dropOldRequest(file = RESTART_FLAG(), started = Date.now() - process.uptime() * 1000) {
  try { if (!(Date.parse(readFileSync(file, "utf8").split(" ")[0]!) >= started)) unlinkSync(file); } catch {}
}

/** The Windows service as processes: the cmd.exe that the task's conhost.exe runs, and the daemon inside it. */
export type WinDaemon = { shell: number; pid?: number };
export type WinProcess = { ProcessId: number; ParentProcessId: number; Name: string; CommandLine: string | null };

/** The daemons the scheduled task started (see winTaskXml), known by this install's cli.ts or its log file. Task Scheduler
 *  itself cannot tell: it only watches conhost.exe, and after `schtasks /End` the daemon runs on without it. */
export function winDaemons(procs: WinProcess[], cli: string, log: string): WinDaemon[] {
  const plain = (s: string) => s.replace(/"/g, "").replace(/\s+/g, " ").toLowerCase(); // conhost.exe passes the command on with its quotes moved
  const ours = [`${cli} start --foreground >> `, ` start --foreground >> ${log} 2>&1`].map(plain);
  return procs
    .filter((p) => /^cmd\.exe$/i.test(p.Name) && ours.some((s) => plain(p.CommandLine ?? "").includes(s)))
    .map((p) => ({ shell: p.ProcessId, pid: procs.find((c) => c.ParentProcessId === p.ProcessId)?.ProcessId }));
}

/** The running Windows daemons, or undefined when the process list could not be read. */
export async function findWinDaemons(): Promise<WinDaemon[] | undefined> {
  // base64: a path with Chinese characters does not survive the console's code page
  const script = "$p = @(Get-CimInstance Win32_Process -Filter 'Name=''cmd.exe'' or Name=''bun.exe''' -ErrorAction Stop | Select-Object ProcessId, ParentProcessId, Name, CommandLine); "
    + "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -Compress -InputObject $p)))";
  try {
    const p = Bun.spawn(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, timeout: 30_000 });
    const out = await new Response(p.stdout).text();
    if ((await p.exited) !== 0) return undefined;
    return winDaemons(JSON.parse(Buffer.from(out.trim(), "base64").toString("utf8")), join(CODE, "backend", "src", "cli.ts"), join(DATA, "logs", "daemon.log"));
  } catch { return undefined; }
}

const macPlist = () => join(homedir(), `Library/LaunchAgents/${LABEL}.plist`);
const macTarget = () => `gui/${process.getuid!()}/${LABEL}`;

export async function serviceState(): Promise<ServiceState> {
  if (process.platform === "darwin") {
    const installed = existsSync(macPlist()), logs = join(DATA, "logs", "daemon.log");
    if (!installed) return { manager: "launchd", installed, running: false, logs };
    const r = await $`launchctl print ${macTarget()}`.quiet().nothrow();
    return { manager: "launchd", installed, logs, ...(r.exitCode === 0 ? parseLaunchctl(r.stdout.toString()) : { running: false }) };
  }
  if (process.platform === "linux") {
    if (!Bun.which("systemctl")) return { manager: null, installed: false, running: false };
    const r = await $`systemctl --user show ${SERVICE}.service -p LoadState,ActiveState,SubState,MainPID,ActiveEnterTimestamp`.quiet().nothrow();
    return { manager: "systemd", logs: `journalctl --user -u ${SERVICE} -f`, ...parseSystemctl(r.stdout.toString()) };
  }
  if (process.platform === "win32") {
    const r = await $`schtasks /Query /TN ${SERVICE} /FO LIST /V`.quiet().nothrow();
    if (r.exitCode !== 0) return { manager: "schtasks", installed: false, running: false };
    const task = parseSchtasks(r.stdout.toString()), found = await findWinDaemons();
    if (!found) return { manager: "schtasks", installed: true, ...task };
    // the daemon asks this too, before it starts (`foreground` in cli.ts): name another one first, itself only when it is alone
    const self = [process.pid, process.ppid], other = found.find((d) => ![d.shell, d.pid].some((pid) => pid && self.includes(pid))) ?? found[0];
    return { manager: "schtasks", installed: true, running: !!other, pid: other?.pid ?? other?.shell, lastExit: task.lastExit, logs: join(DATA, "logs", "daemon.log") };
  }
  return { manager: null, installed: false, running: false };
}

/** The service's state once it is up, or as it is after `ms`: launchd and Task Scheduler start a service a moment after they
 *  were told to, and launchd waits up to 10 s between two starts. */
export async function whenUp(read: () => Promise<ServiceState> = serviceState, ms = 15_000, step = 500): Promise<ServiceState> {
  const end = Date.now() + ms;
  for (;;) {
    const st = await read();
    if (st.running || Date.now() >= end) return st;
    await Bun.sleep(step);
  }
}

/** `zeno start`: install the service the first time, otherwise (re)start it. Returns false when it could not. */
export async function startService(): Promise<boolean> {
  const st = await serviceState();
  if (!st.manager) { console.log("No service manager here (systemd / launchd / Task Scheduler). Run it in this terminal instead: zeno start --foreground"); return false; }
  if (!st.installed) { await install(); return reportStart(await whenUp()); }
  // `zeno stop` disabled it. Also for a daemon that is still finishing its tasks after a stop: the task then brings it back.
  if (st.manager === "schtasks") await $`schtasks /Change /TN ${SERVICE} /ENABLE`.quiet().nothrow();
  if (st.running) { console.log(`✓ zeno is already running${st.pid ? ` (pid ${st.pid})` : ""}. To pick up new code: zeno restart`); return true; }
  if (st.manager === "launchd") {
    const loaded = (await $`launchctl print ${macTarget()}`.quiet().nothrow()).exitCode === 0;
    const r = loaded ? await $`launchctl kickstart ${macTarget()}`.quiet().nothrow() : await $`launchctl bootstrap gui/${process.getuid!()} ${macPlist()}`.quiet().nothrow();
    if (r.exitCode !== 0) { console.log(`✗ launchctl failed: ${r.stderr.toString().trim()}`); return false; }
  } else if (st.manager === "systemd") {
    const r = await $`systemctl --user start ${SERVICE}.service`.quiet().nothrow();
    if (r.exitCode !== 0) { console.log(`✗ systemctl failed: ${r.stderr.toString().trim()}`); return false; }
  } else {
    const r = await $`schtasks /Run /TN ${SERVICE}`.quiet().nothrow();
    if (r.exitCode !== 0) { console.log(`✗ schtasks failed: ${r.stderr.toString().trim()}`); return false; }
  }
  return reportStart(await whenUp());
}

function reportStart(st: ServiceState): boolean {
  console.log(st.running ? `✓ zeno started${st.pid ? ` (pid ${st.pid})` : ""}` : `✗ zeno did not stay up; see ${st.logs ?? "the service logs"}`);
  return st.running;
}

/** `zeno stop` on Windows. There is no SIGTERM, and `schtasks /End` ends only the task's conhost.exe while the daemon keeps
 *  running and taking tasks. So ask the daemon through the flag file, as `zeno restart --force` does, and wait until it is
 *  gone. One that does not take the request within `answerMs` is hung; that one, and one still busy after `drainMs` (what
 *  launchd and systemd allow too), is ended. Time is counted in steps, so a computer that slept meanwhile does not count. */
export async function stopWinDaemons(o: {
  find: () => Promise<WinDaemon[] | undefined>; kill: (shell: number) => unknown; alive?: (pid: number) => boolean;
  flag?: string; step?: number; answerMs?: number; drainMs?: number;
}): Promise<boolean> {
  const { find, kill, alive: isAlive = alive, flag = RESTART_FLAG(), step = 1000, answerMs = 3 * 60_000, drainMs = 90 * 60_000 } = o;
  const gone = (d: WinDaemon) => ![d.shell, d.pid].some((pid) => pid && isAlive(pid));
  const unknown = () => { console.log("✗ could not read the list of running programs, so zeno may still be running. Check with: zeno status"); return false; };
  const left = (found: WinDaemon[]) => { console.log(`✗ could not stop zeno: it is still running (pid ${found.map((d) => d.pid ?? d.shell).join(", ")})`); return false; };
  let found = await find();
  if (found && !found.length) { rmSync(flag, { force: true }); console.log("✓ zeno is not running"); return true; }
  console.log("stopping zeno: running tasks finish first, this can take a while…");
  // more than one runs when an older version's stop left a daemon behind: each round ends at least one
  for (let round = 0; round < 5; round++) {
    writeFileSync(flag, `${new Date().toISOString()} force stop`);
    if (!found) return unknown();
    let heard = false, waited = 0;
    for (; !found.some(gone); waited += step) {
      heard ||= !existsSync(flag);
      if (waited >= (heard ? drainMs : answerMs)) break;
      await Bun.sleep(step);
    }
    rmSync(flag, { force: true }); // unread, it would be there for the next daemon
    if (!found.some(gone)) {
      console.log(heard ? `its tasks did not finish within ${drainMs / 60_000} minutes: ending it now` : "zeno does not answer: ending it now");
      found = await find(); // by now a pid from the first look may belong to another program
      if (!found) return unknown();
      for (const d of found) await kill(d.shell);
      for (let i = 0; i < 10 && !found.every(gone); i++) await Bun.sleep(step);
      if (!found.every(gone)) return left(found);
    }
    found = await find();
    if (found && !found.length) { console.log("✓ zeno stopped. Start it again with: zeno start"); return true; }
  }
  return found ? left(found) : unknown();
}

/** `zeno stop`: stop the service until the next `zeno start` (or login/boot). Running tasks finish first. */
export async function stopService(): Promise<boolean> {
  const st = await serviceState();
  if (!st.installed) { console.log("zeno is not installed as a service; nothing to stop"); return true; }
  if (st.manager === "schtasks") {
    // the task's one-minute repeat would start the daemon again; disabled, it stays stopped until `zeno start` or `zeno install`
    const off = await $`schtasks /Change /TN ${SERVICE} /DISABLE`.quiet().nothrow();
    if (off.exitCode !== 0) { console.log(`✗ could not stop zeno: its scheduled task '${SERVICE}' cannot be turned off and would start it again: ${off.stderr.toString().trim()}`); return false; }
    return stopWinDaemons({ find: findWinDaemons, kill: (shell) => $`taskkill /PID ${shell} /T /F`.quiet().nothrow() });
  }
  if (!st.running) { console.log("✓ zeno is not running"); return true; }
  console.log("stopping zeno: running tasks finish first, this can take a while…");
  // launchd and systemd send SIGTERM, which the daemon answers by draining (ExitTimeOut / TimeoutStopSec allow 90 min)
  const r = st.manager === "launchd" ? await $`launchctl bootout ${macTarget()}`.quiet().nothrow()
    : await $`systemctl --user stop ${SERVICE}.service`.quiet().nothrow();
  if (r.exitCode !== 0) { console.log(`✗ could not stop zeno: ${r.stderr.toString().trim()}`); return false; }
  console.log("✓ zeno stopped. Start it again with: zeno start");
  return true;
}
