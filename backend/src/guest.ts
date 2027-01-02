// Guest worker client: a low-trust machine (a shared Windows test box, a public device) that runs one task at a time.
// It stores only its own guest token (no HUB_TOKEN, no DATA mirror, no memory, no GitHub credentials of ours) in
// ZENO_GUEST_HOME (default ~/.zeno-guest). Each OS account / person on a shared machine uses its own home, so several
// people's guests on one device never see each other. Tasks run in a fresh scratch folder with this machine's own
// claude/codex login; the answer (text + a patch of all it changed) goes back as an untrusted result the primary reviews.
//   zeno guest join <url> <code>   ·   zeno guest run [--cli claude|codex] [--once]   ·   zeno guest install | uninstall
// Primary (machine key): zeno guest invite <label> · zeno guest list · zeno guest assign <G-id> <T-id> [title] [-b body] [--repo url] · zeno guest results · zeno guest revoke <G-id>
import { $ } from "bun";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { GUEST_IDLE_MS } from "../cloud/src/budget";
import { MAX_RESULT } from "../cloud/src/guests";

const HOME = () => process.env.ZENO_GUEST_HOME || join(homedir(), ".zeno-guest");
type GuestCfg = { url: string; id: string; token: string };

export function readGuestCfg(): GuestCfg | null {
  const f = join(HOME(), "guest.json");
  try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { return null; }
}

async function call(c: GuestCfg, path: string, init: RequestInit = {}) {
  const r = await fetch(c.url + path, { ...init, headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
  return r;
}

/** A guest task's prompt: the task as the primary wrote it, plus the guest's limits. Nothing else is sent or added. */
export function guestPrompt(t: { id: string; title: string; body: string; repo?: string }) {
  return [`You are running on a shared test machine as a low-trust guest worker. Task ${t.id}: ${t.title}`, "", t.body, "",
    "Rules: work only inside the current folder. Do not push, open PRs, post comments or use any credentials you find.",
    "Finish with a short plain-text report of what you did and what you observed; code changes stay in the working tree."].join("\n");
}

/** The agent command for a guest task. The cloned repo is untrusted: its project settings, hooks and MCP servers must
 *  never load (they run shell commands), and the agent gets no shell or network so it can't reach other machines. */
export function guestCommand(cli: string): string[] {
  if (cli === "codex") return ["codex", "exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "-c", "sandbox_workspace_write.network_access=false", "-"];
  return ["claude", "-p", "--output-format", "text", "--permission-mode", "acceptEdits", "--setting-sources", "user", "--strict-mcp-config",
    "--disallowedTools", "Bash", "WebFetch", "WebSearch", "--"];
}

class Revoked extends Error {}

/** Everything that differs from `base` in a clone, new files and pictures too, whether the agent staged or committed it or not.
 *  Plumbing, as the settings of this account (colours, prefixes) would make a patch nobody can apply. `failed`: what git said
 *  when it could not take in everything. */
function changes(cwd: string, base: string): { patch: string; failed: string } {
  let failed = "";
  const index = join(cwd, "../index"); // a copy: the clone's own stays locked when a git of the agent was cut off
  if (existsSync(join(cwd, ".git/index"))) copyFileSync(join(cwd, ".git/index"), index);
  const git = (...a: string[]) => { // never the repository around it: some keep their home folder in one
    const r = Bun.spawnSync(["git", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", ...a], { cwd, env: { ...process.env, GIT_INDEX_FILE: index, GIT_CEILING_DIRECTORIES: join(cwd, "..") }, stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) failed += `git ${a[0]}: ${r.stderr.toString().trim().slice(-500) || r.exitCode}\n`;
    return r.stdout.toString();
  };
  git("add", "-u"); // by itself: the next one gives up altogether on some things an agent can leave behind (an empty repository)
  git("add", "-A", "--ignore-errors");
  return { patch: git("diff-index", "--cached", "-p", "--binary", "--no-ext-diff", "--no-textconv", base), failed };
}
const byFile = (patch: string) => patch.split(/^(?=diff --git )/m).filter(Boolean);
const fileName = (diff: string) => diff.match(/^diff --git "?a\/.* "?b\/(.*?)"?$/m)?.[1] ?? "?";
/** A repository inside the clone: git puts only the number of its commit in a patch, not what is in it. */
const isRepo = (diff: string) => /^(new file mode|index \S+) 160000$/m.test(diff);
/** A new file with the name of settings that have keys in them (a sample has none) or of a private key. */
const isSecret = (diff: string) => /^new file mode /m.test(diff)
  && /^(\.env(\.(?!(.*\.)?(example|sample|template)$).*)?|.*\.pem|id_(rsa|dsa|ecdsa|ed25519)(_sk)?)$/i.test(fileName(diff).split("/").at(-1)!);
const names = (files: string[]) => files.slice(0, 20).map((f) => f.slice(0, 100)).join(", ") + (files.length > 20 ? ` and ${files.length - 20} more` : "");

/** Its length as the Worker counts it: inside the request. */
const size = (s: string) => JSON.stringify(s).length;
/** What of an answer fits into one result. The patch goes first, by whole files, so what arrives can be applied; `left`: the
 *  files that did not fit. Of the text its end stays, where the report is. */
export function fitResult(text: string, patch: string, max = MAX_RESULT - 4_000): { text: string; patch: string; left: string[] } {
  const tail = (s: string, n: number) => { for (let j = size(s); j > n; j = size(s)) s = s.slice(-Math.floor((s.length * n * 0.99) / j)); return s; };
  text = tail(text, Math.max(max - size(patch), Math.floor(max / 4)));
  let room = max - size(text), fits = "";
  const left: string[] = [];
  for (const file of byFile(patch)) {
    if (size(file) <= room) { fits += file; room -= size(file); } else left.push(fileName(file));
  }
  return { text, patch: fits, left };
}

/** Finished work that is not handed in yet. It stays here until the Worker has it, also over a restart. */
const RESULT = () => join(HOME(), "result.json");
/** Hands it in. False when that has to be tried again: no network, or the Worker is not taking it right now. */
async function handIn(c: GuestCfg): Promise<boolean> {
  const body = readFileSync(RESULT(), "utf8"), { id, ok } = (() => { try { return JSON.parse(body); } catch { return {}; } })();
  const res = id ? await call(c, "/api/guest/result", { method: "POST", body }) : null;
  const again = !!id && (!res || res.status >= 500 || res.status === 408 || res.status === 429);
  if (!again) rmSync(RESULT(), { force: true }); // taken, or refused for good (the first try had arrived, the task is gone)
  if (id) console.log(`${ok ? "✓" : "✗"} ${id} ${again ? "is done and will be handed in later" : "reported"} (${res?.status ?? "network error"})`);
  return !again;
}

/** How long work that could not be handed in whole stays here: the folders of its tasks (`zeno-work-…`) and the long
 *  patches. ZENO_GUEST_HOME may be a folder with other things in it, so nothing else is taken for one of them. */
const KEEP_DAYS = 30;
async function runOne(c: GuestCfg, cli: string): Promise<boolean> {
  for (const f of readdirSync(HOME()).filter((f) => /^zeno-work-\w{6}$|^T-[\w-]+\.patch$/.test(f)).map((f) => join(HOME(), f)))
    try { if (Date.now() - statSync(f).mtimeMs > KEEP_DAYS * 86_400_000) rmSync(f, { recursive: true, force: true }); } catch { /* next time */ }
  if (existsSync(RESULT()) && !(await handIn(c))) return false; // no new work before the last is off our hands
  const r = await call(c, "/api/guest/next"); // also the heartbeat: the Worker refreshes last_seen on every guest request
  if (r?.status === 401) throw new Revoked("this guest was revoked or its token is invalid: run `zeno guest join` again");
  const t = r?.ok ? ((await r.json()) as any).task : null;
  if (!t) return false;
  console.log(`▶ ${t.id} ${t.title}`);
  const dir = mkdtempSync(join(HOME(), "zeno-work-"));
  let ok = false, text = "", patch = "", failed = "";
  try {
    let cwd = dir, base = "";
    if (t.repo) {
      if (!/^https:\/\/[^\s]+$/.test(String(t.repo))) throw new Error("only https:// repositories are allowed");
      // `--` keeps a hostile URL from being read as a git option; no hooks/templates from outside the clone
      const clone = Bun.spawnSync(["git", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "clone", "--depth", "50", "--no-recurse-submodules", "--", t.repo, "repo"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      if (clone.exitCode !== 0) throw new Error(`git clone failed: ${clone.stderr.toString().slice(-500)}`);
      cwd = join(dir, "repo");
      const git = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd, stdin: "ignore" }).stdout.toString().trim();
      base = git("rev-parse", "--verify", "-q", "HEAD") || git("hash-object", "-t", "tree", "--stdin"); // no commit yet: the empty tree
    }
    const cmd = guestCommand(cli);
    const p = Bun.spawn(cmd, { cwd, stdin: new Blob([guestPrompt(t)]), stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    ok = (await p.exited) === 0;
    text = out || err;
    if (t.repo) ({ patch, failed } = changes(cwd, base));
  } catch (e) { const m = String((e as Error).message ?? e); if (ok || text) failed = m; else text = m; }
  const files = byFile(patch), repos = files.filter(isRepo).map(fileName), secrets = files.filter(isSecret).map(fileName);
  patch = files.filter((f) => !isRepo(f) && !isSecret(f)).join("");
  let note = "";
  if (failed) note += `\n\n[Git could not take in all the changes, so some may not be in the patch. It said: ${failed.slice(0, 1500).trim()}]`;
  if (repos.length) note += `\n\n[Not in the patch, as they are repositories of their own: ${names(repos)}.]`;
  if (secrets.length) note += `\n\n[Left out, as they look like secrets: ${names(secrets)}.]`;
  if (note) note += `\n\n[The whole folder is still at ${dir} on this machine for ${KEEP_DAYS} days.]`;
  const fit = fitResult(text, patch, MAX_RESULT - 4_000 - size(note));
  fit.text += note;
  if (fit.left.length) { // the rest stays here, whole
    const kept = join(HOME(), `${t.id}.patch`);
    writeFileSync(kept, patch, { mode: 0o600 });
    fit.text += `\n\n[The changes are too long for one result. Not in the patch: ${names(fit.left)}. All of them are in ${kept} on this machine for ${KEEP_DAYS} days.]`;
  }
  writeFileSync(`${RESULT()}.new`, JSON.stringify({ id: t.id, ok, text: fit.text, ...(fit.patch ? { patch: fit.patch } : {}) }), { mode: 0o600 });
  renameSync(`${RESULT()}.new`, RESULT()); // never half a result, should this be cut off here
  if (!note) rmSync(dir, { recursive: true, force: true });
  return handIn(c);
}

/** Untrusted text for a terminal: drop C0/C1 controls and DEL (escape sequences could rewrite the screen or the clipboard). */
export const safe = (s: unknown) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");

async function admin(cfg: any, path: string, init: RequestInit = {}) {
  const url = String(cfg.cloud?.url ?? "").replace(/\/$/, "");
  if (!url || !cfg.server?.token) throw new Error("this machine isn't connected to a Zeno cloud");
  const r = await fetch(url + path, { ...init, headers: { Authorization: `Bearer ${cfg.server.token}`, "Content-Type": "application/json" } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${r.status} ${(b as any).error ?? ""}`);
  return b as any;
}

const SITE = "https://zeno.eggfine.com";

/** What `zeno guest invite` prints: one line per OS that installs Zeno and joins as this guest, no login. */
export function guestInvite(url: string, code: string): string {
  return [
    "", "  on the guest machine, in the account that runs it (valid 10 minutes, once):", "",
    "  Windows (PowerShell):",
    `  $env:ZENO_GUEST = "${url} ${code}"; irm ${SITE}/install.ps1 | iex`, "",
    "  macOS / Linux:",
    `  curl -fsSL ${SITE}/install.sh | bash -s -- --guest ${url} ${code}`, "",
    `  already has Zeno:  zeno guest join ${url} ${code}`, "",
  ].join("\n");
}

export async function guestCmd(rest: string[], loadCfg: () => any) {
  const [sub, ...a] = rest;
  const flag = (n: string) => { const i = a.indexOf(n); return i >= 0 ? a.splice(i, 2)[1] : undefined; };
  switch (sub) {
    case "join": {
      const url = a[0];
      // the code is read from stdin when omitted, so it never shows up in `ps` or shell history for other accounts
      const code = a[1] ?? (process.stdin.isTTY ? prompt("join code:") : (await Bun.stdin.text()).trim());
      if (!url || !code) { process.exitCode = 1; return void console.log("usage: zeno guest join <url> [code]   (code from stdin when omitted)"); }
      const base = url.replace(/\/$/, "");
      const r = await fetch(`${base}/api/guest/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }).catch((e) => e as Error);
      if (r instanceof Error) { process.exitCode = 1; return void console.log(`join failed: ${r.message}`); }
      const b = (await r.json().catch(() => ({}))) as any;
      if (!r.ok) { process.exitCode = r.status < 500 ? 2 : 1; return void console.log(`join failed: ${b.error ?? r.status}`); } // 2: refused, a new code helps (the installers)
      mkdirSync(HOME(), { recursive: true });
      const f = join(HOME(), "guest.json");
      writeFileSync(f, JSON.stringify({ url: base, id: b.id, token: b.token }, null, 2));
      try { chmodSync(f, 0o600); } catch { /* Windows */ }
      return void console.log(`joined as guest ${b.id}; run \`zeno guest run\` to start taking tasks`);
    }
    case "run": {
      const c = readGuestCfg();
      if (!c) return void console.log("not joined: zeno guest join <url> <code>");
      const cli = flag("--cli") ?? defaultCli(), once = a.includes("--once");
      console.log(`guest ${c.id} on ${c.url}, running tasks with ${cli}`);
      for (;;) {
        let did = false;
        try { did = await runOne(c, cli); } catch (e) {
          if (e instanceof Revoked) {
            // Park the token so a service restarting this command does not keep asking the Worker.
            renameSync(join(HOME(), "guest.json"), join(HOME(), "guest.revoked.json"));
            return void console.log(e.message);
          }
          console.log(`guest: ${(e as Error).message ?? e}`);
        }
        if (once) return;
        if (!did) await Bun.sleep(GUEST_IDLE_MS);
      }
    }
    case "install": return installGuestService(flag("--cli"));
    case "uninstall": return uninstallGuestService();
    case "invite": {
      const label = a.join(" ").trim();
      if (!label) return void console.log("usage: zeno guest invite <label>");
      const cfg = loadCfg(), { code } = await admin(cfg, "/api/guests/code", { method: "POST", body: JSON.stringify({ label }) });
      return void console.log(guestInvite(String(cfg.cloud.url).replace(/\/$/, ""), code));
    }
    case "list": {
      const { guests } = await admin(loadCfg(), "/api/guests");
      for (const g of guests) console.log(`${g.id}  ${g.label}  ${g.revoked ? "revoked" : `last seen ${new Date(g.last_seen).toISOString()}`}`);
      return;
    }
    case "assign": {
      const body = flag("-b") ?? "", repo = flag("--repo");
      const [guest, id, ...title] = a;
      if (!guest || !id) return void console.log("usage: zeno guest assign <G-id> <T-id> [title] [-b body] [--repo url]");
      await admin(loadCfg(), "/api/guests/assign", { method: "POST", body: JSON.stringify({ guest, task: { id, title: title.join(" ") || id, body, ...(repo ? { repo } : {}) } }) });
      return void console.log(`queued ${id} for ${guest}`);
    }
    case "results": {
      const cfg = loadCfg(), { results } = await admin(cfg, "/api/guests/results");
      for (const r of results) console.log(`--- ${safe(r.id)} from guest ${safe(r.label)} (${safe(r.guest)}), ${r.ok ? "ok" : "failed"}, UNTRUSTED\n${safe(r.text)}${r.patch ? `\n--- patch\n${safe(r.patch)}` : ""}`);
      if (results.length && a.includes("--ack")) await admin(cfg, "/api/guests/ack", { method: "POST", body: JSON.stringify({ ids: results.map((r: any) => r.id) }) });
      return;
    }
    case "revoke": {
      if (!a[0]) return void console.log("usage: zeno guest revoke <G-id>");
      await admin(loadCfg(), "/api/guests/revoke", { method: "POST", body: JSON.stringify({ id: a[0] }) });
      return void console.log(`revoked ${a[0]}`);
    }
    default: console.log("usage: zeno guest join|run|install|uninstall|invite|list|assign|results|revoke");
  }
}

/** The guest runs tasks with this machine's own model login: claude when it is installed, else codex. */
function defaultCli() { return Bun.which("claude") || !Bun.which("codex") ? "claude" : "codex"; }

// ------------------------------------------------------------------ guest service
// Per OS account, like the guest home: each person's guest starts at their own login and never needs admin rights.
const GUEST_LABEL = "com.eggfine.zeno.guest";

/** Run `zeno guest run` in the background from now on and at every login of this account. */
export async function installGuestService(cliFlag?: string) {
  if (!readGuestCfg()) { process.exitCode = 1; return void console.log("not joined: zeno guest join <url> <code>"); }
  const cli = cliFlag ?? defaultCli();
  if (!Bun.which(cli)) console.log(`! ${cli} is not installed: install it and log in, or the guest cannot run tasks`);
  const bun = process.execPath, entry = join(import.meta.dir, "cli.ts"), home = HOME(), log = join(home, "guest.log");
  const args = [bun, entry, "guest", "run", "--cli", cli];
  const path = [join(homedir(), ".bun/bin"), join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].join(":");
  mkdirSync(home, { recursive: true });
  if (process.platform === "linux") {
    const unit = join(homedir(), ".config/systemd/user/zeno-guest.service");
    mkdirSync(join(unit, ".."), { recursive: true });
    // on-failure: a revoked guest exits 0 and stays stopped instead of asking the Worker again every few seconds
    writeFileSync(unit, `[Unit]\nDescription=Zeno guest worker\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nExecStart=${args.join(" ")}\nRestart=on-failure\nRestartSec=60\nEnvironment=PATH=${path}\nEnvironment=ZENO_GUEST_HOME=${home}\nNice=5\n\n[Install]\nWantedBy=default.target\n`);
    await $`systemctl --user daemon-reload`.nothrow();
    await $`systemctl --user enable --now zeno-guest.service`.nothrow();
    await $`systemctl --user restart zeno-guest.service`.nothrow();
    console.log(`✔ guest service installed: ${unit}\n  logs: journalctl --user -u zeno-guest -f`);
  } else if (process.platform === "darwin") {
    const plist = join(homedir(), `Library/LaunchAgents/${GUEST_LABEL}.plist`);
    const x = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${GUEST_LABEL}</string>
  <key>ProgramArguments</key><array>${args.map((v) => `<string>${x(v)}</string>`).join("")}</array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${path}</string><key>ZENO_GUEST_HOME</key><string>${x(home)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${x(log)}</string>
  <key>StandardErrorPath</key><string>${x(log)}</string>
</dict></plist>
`);
    await $`launchctl bootout gui/${process.getuid!()} ${plist}`.quiet().nothrow();
    await $`launchctl bootstrap gui/${process.getuid!()} ${plist}`.nothrow();
    console.log(`✔ guest service installed: ${plist}\n  logs: ${log}`);
  } else if (process.platform === "win32") {
    // A hidden window started from the account's Run key: no admin rights, no task name shared with other accounts.
    const vbs = join(home, "guest.vbs"), vb = (v: string) => `"${v.replace(/"/g, '""')}"`;
    // cmd /c strips one outer pair of quotes, so the whole command line gets its own pair
    const cmd = `cmd /c ""${bun}" "${entry}" guest run --cli ${cli} >> "${log}" 2>&1"`;
    writeFileSync(vbs, `Set sh = CreateObject("WScript.Shell")\r\nsh.Environment("Process")("ZENO_GUEST_HOME") = ${vb(home)}\r\nsh.Run ${vb(cmd)}, 0, False\r\n`);
    await $`reg add HKCU\Software\Microsoft\Windows\CurrentVersion\Run /v ZenoGuest /t REG_SZ /d ${`wscript.exe "${vbs}"`} /f`.quiet().nothrow();
    await stopWindowsGuest();
    await $`wscript.exe ${vbs}`.nothrow();
    console.log(`✔ guest service installed: starts at every login of ${userInfo().username}\n  logs: ${log}`);
  }
}

export async function uninstallGuestService() {
  if (process.platform === "linux") {
    await $`systemctl --user disable --now zeno-guest.service`.nothrow();
    rmSync(join(homedir(), ".config/systemd/user/zeno-guest.service"), { force: true });
  } else if (process.platform === "darwin") {
    const plist = join(homedir(), `Library/LaunchAgents/${GUEST_LABEL}.plist`);
    await $`launchctl bootout gui/${process.getuid!()} ${plist}`.quiet().nothrow();
    rmSync(plist, { force: true });
  } else if (process.platform === "win32") {
    await $`reg delete HKCU\Software\Microsoft\Windows\CurrentVersion\Run /v ZenoGuest /f`.quiet().nothrow();
    await stopWindowsGuest();
  }
  console.log("✔ guest service removed");
}

/** This account's running `guest run` processes (other accounts' guests are left alone). */
async function stopWindowsGuest() {
  const ps = `Get-CimInstance Win32_Process -Filter "Name='bun.exe'" | Where-Object { $_.CommandLine -like '*guest run*' -and (Invoke-CimMethod -InputObject $_ -MethodName GetOwner).User -eq $env:USERNAME } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
  await $`powershell -NoProfile -Command ${ps}`.quiet().nothrow();
}
