#!/usr/bin/env bun
/**
 * Moves this machine from Noop to Zeno: copies ~/.noop to ~/.zeno (and ~/.noop-guest to ~/.zeno-guest) and turns off
 * Noop's autostart. Zeno itself reads nothing of Noop's, so run this once per machine, before installing Zeno.
 *
 *   bun migrate-from-noop.ts            shows what it would do and changes nothing
 *   bun migrate-from-noop.ts --apply    does it
 *
 * It only copies: ~/.noop stays as it was, to go back to or to delete by hand. It imports nothing from this
 * repository, so it also runs as a single downloaded file.
 */
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

/** Left behind: Noop's own code, the tasks' worktrees (git records their absolute paths), scratch and install leftovers. */
const SKIP = new Set(["app", "work", "tmp", "install.log", "noop-task.xml"]);
/** Files of a home that may name paths inside it. Shared fleet files are not touched: other machines read them too. */
const PATHS = ["zeno.toml", join("data", "config.local.toml"), join("accounts", "state.json")];

export interface Services {
  /** Noop's services running now, by name. */
  running(): string[];
  /** Keeps them from starting again, and says what was turned off. */
  disable(): string[];
}
export interface Options { home: string; env: Record<string, string | undefined>; apply: boolean; services: Services; log: (line: string) => void }

const expand = (p: string, home: string) => resolve(p.replace(/^~(?=$|[\\/])/, home));

function copyTree(from: string, to: string, root: string, target: string, skip: Set<string>) {
  const stat = lstatSync(from);
  if (stat.isSymbolicLink()) {
    const link = readlinkSync(from); // a link into the old home follows it to the new one
    symlinkSync(link === root || link.startsWith(root + sep) ? target + link.slice(root.length) : link, to);
    return;
  }
  if (stat.isDirectory()) {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) if (!skip.has(name)) copyTree(join(from, name), join(to, name), root, target, new Set());
  } else if (stat.isFile()) copyFileSync(from, to);
  else return; // sockets and pipes belong to the daemon that made them
  chmodSync(to, stat.mode & 0o777); // tokens stay readable by their owner only
  utimesSync(to, stat.atime, stat.mtime);
}

const table = (toml: string, name: string) => toml.match(new RegExp(`^\\[${name}\\][^\\n]*\\n(?:(?!\\[)[^\\n]*(?:\\n|$))*`, "m"))?.[0] ?? "";

/**
 * Noop deployed its Worker as "noop" unless [cloud] named it, and Zeno's default is "zeno": without the name written
 * down, the next `zeno cloud deploy` would make a second, empty Worker instead of updating the one with the data.
 */
export function keepWorkerName(local: string, shared: string): string {
  const mine = table(local, "cloud"), theirs = table(shared, "cloud");
  if (/^\s*name\s*=/m.test(mine + theirs) || !/^\s*url\s*=/m.test(mine + theirs)) return local;
  return mine ? local.replace(/^\[cloud\][^\n]*\n/m, (head) => `${head}name = "noop"\n`) : `${local.trimEnd()}\n\n[cloud]\nname = "noop"\n`.trimStart();
}

/** Copies one home through a sibling folder, so an interrupted copy never looks like a finished one. */
function copyHome(from: string, to: string) {
  const staging = `${to}.migrating`;
  rmSync(staging, { recursive: true, force: true });
  copyTree(from, staging, from, to, SKIP);
  if (existsSync(join(staging, "noop.toml"))) renameSync(join(staging, "noop.toml"), join(staging, "zeno.toml"));
  const read = (f: string) => (existsSync(join(staging, f)) ? readFileSync(join(staging, f), "utf8") : "");
  const write = (f: string, text: string) => {
    const mode = lstatSync(join(staging, f)).mode & 0o777;
    writeFileSync(join(staging, f), text);
    chmodSync(join(staging, f), mode);
  };
  if (read("zeno.toml")) write("zeno.toml", keepWorkerName(read("zeno.toml"), read(join("data", "config.toml"))));
  for (const f of PATHS) {
    const text = read(f);
    // as written by hand (~/.noop), by the daemon (absolute), and escaped in JSON or TOML on Windows
    const next = [[from, to], [from.replaceAll("\\", "\\\\"), to.replaceAll("\\", "\\\\")], [from.replaceAll("\\", "/"), to.replaceAll("\\", "/")], ["~/.noop", "~/.zeno"]]
      .reduce((t, [a, b]) => t.replace(new RegExp(`${a!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "g"), () => b!), text);
    if (next !== text) write(f, next);
  }
  mkdirSync(dirname(to), { recursive: true });
  if (!existsSync(to)) return renameSync(staging, to);
  for (const name of readdirSync(staging)) renameSync(join(staging, name), join(to, name)); // the installer ran first
  rmSync(staging, { recursive: true });
}

/** Returns the exit code. */
export function migrate({ home, env, apply, services, log }: Options): number {
  const homes = [
    { what: "data", from: expand(env.NOOP_HOME ?? "~/.noop", home), to: expand(env.ZENO_HOME ?? "~/.zeno", home), holds: ["zeno.toml", "data"] },
    { what: "guest worker", from: expand(env.NOOP_GUEST_HOME ?? "~/.noop-guest", home), to: expand(env.ZENO_GUEST_HOME ?? "~/.zeno-guest", home), holds: null },
  ].filter((h) => existsSync(h.from));
  if (!homes.length) { log("No Noop data on this machine: nothing to do."); return 0; }

  for (const h of homes) {
    const has = existsSync(h.to) ? readdirSync(h.to).filter((n) => (h.holds ? h.holds.includes(n) : true)) : [];
    if (has.length) { log(`✗ ${h.to} already holds Zeno's own ${h.what} (${has.join(", ")}). Move it away first; nothing was changed.`); return 1; }
  }
  const running = services.running();
  if (running.length && apply) { log(`✗ Noop is still running (${running.join(", ")}). Stop it with \`noop stop\`, wait for its agents to finish, then run this again; nothing was changed.`); return 1; }

  for (const h of homes) {
    log(`${apply ? "Copying" : "Would copy"} ${h.what}: ${h.from} → ${h.to}`);
    const left = readdirSync(h.from).filter((n) => SKIP.has(n));
    if (left.length) log(`  left behind: ${left.join(", ")}`);
    const work = join(h.from, "work");
    const open = existsSync(work) ? readdirSync(work).length : 0;
    if (open) log(`  ${open} task folder(s) stay in ${work}: push or copy any unfinished work you still need`);
    if (apply) copyHome(h.from, h.to);
  }
  if (apply) for (const line of services.disable()) log(line);
  else if (running.length) log(`Noop is running (${running.join(", ")}): stop it with \`noop stop\` before --apply`);
  const old = Object.keys(env).filter((k) => k.startsWith("NOOP_"));
  if (old.length) log(`Rename these environment variables where you set them (NOOP_ → ZENO_): ${old.join(", ")}`);
  log(apply
    ? "\n✔ Done. Next: install Zeno (its installer finds this data), then run `zeno cloud deploy` on the primary to update your Worker.\n  Noop's own folders are untouched; delete them once Zeno runs well. The Zeno app asks you to sign in once."
    : "\nNothing was changed. Run it again with --apply to do this.");
  return 0;
}

/** Noop's autostart entries on this machine. */
export function systemServices(platform = process.platform, home = homedir()): Services {
  const run = (...cmd: string[]) => { try { const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" }); return { ok: r.exitCode === 0, out: r.stdout.toString() }; } catch { return { ok: false, out: "" }; } };
  const names = ["daemon", "guest"] as const;
  if (platform === "linux") {
    const unit = { daemon: "noop.service", guest: "noop-guest.service" };
    const there = () => names.map((n) => unit[n]).filter((u) => existsSync(join(home, ".config/systemd/user", u)));
    return {
      running: () => there().filter((u) => run("systemctl", "--user", "is-active", u).ok),
      disable: () => there().map((u) => `${run("systemctl", "--user", "disable", u).ok ? "Turned off" : "! Could not turn off"} ${u}`),
    };
  }
  if (platform === "darwin") {
    const uid = process.getuid?.() ?? 0, plist = (n: string) => join(home, "Library/LaunchAgents", `dev.noop.${n}.plist`);
    const there = () => names.filter((n) => existsSync(plist(n)));
    return {
      running: () => there().filter((n) => /^\tstate = running$/m.test(run("launchctl", "print", `gui/${uid}/dev.noop.${n}`).out)).map((n) => `dev.noop.${n}`),
      disable: () => there().map((n) => {
        run("launchctl", "bootout", `gui/${uid}/dev.noop.${n}`);
        renameSync(plist(n), `${plist(n)}.disabled`); // launchd loads only .plist files at login
        return `Turned off dev.noop.${n} (kept as ${plist(n)}.disabled)`;
      }),
    };
  }
  if (platform === "win32") {
    const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const task = () => run("powershell", "-NoProfile", "-Command", "(Get-ScheduledTask -TaskName noop -ErrorAction Stop).State.ToString()"); // schtasks' own words are localized
    return {
      running: () => (task().out.trim() === "Running" ? ["the scheduled task noop"] : []),
      disable: () => [
        ...(task().ok ? [run("schtasks", "/Change", "/TN", "noop", "/DISABLE").ok ? "Turned off the scheduled task noop" : "! Could not turn off the scheduled task noop"] : []),
        ...(run("reg", "query", key, "/v", "NoopGuest").ok ? [run("reg", "delete", key, "/v", "NoopGuest", "/f").ok ? "Removed NoopGuest from this account's startup" : "! Could not remove NoopGuest from this account's startup"] : []),
      ],
    };
  }
  return { running: () => [], disable: () => [] };
}

if (import.meta.main) {
  const unknown = process.argv.slice(2).filter((a) => a !== "--apply");
  if (unknown.length) { console.log("usage: bun migrate-from-noop.ts [--apply]"); process.exit(unknown.every((a) => a === "--help" || a === "-h") ? 0 : 2); }
  process.exit(migrate({ home: homedir(), env: process.env, apply: process.argv.includes("--apply"), services: systemServices(), log: console.log }));
}
