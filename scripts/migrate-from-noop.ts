#!/usr/bin/env bun
/**
 * Moves this machine from Noop to Zeno. Zeno itself reads nothing of Noop's, so run this once per machine, before
 * installing Zeno, the primary first.
 *
 *   bun migrate-from-noop.ts            shows what it would do and changes nothing
 *   bun migrate-from-noop.ts --apply    does it; run it again if it was interrupted, and it goes on where it stopped
 *
 * It moves instead of copying: ~/.noop becomes ~/.zeno, with the tasks' unfinished work and the tools the team built
 * there, which can be tens of gigabytes. For a way back, copy ~/.noop first, with Noop stopped.
 *
 * What the first real move taught (2027-01-01, 79 GB of work, 25,000 files that named the old folder):
 *   - scripts, build folders, links and notes name the folder by its full path, so a new name alone breaks them. Both names
 *     are equally long, so each place is changed where it stands, in binaries too. Signed or compressed files stay as they are
 *   - a changed file of data/ must get a new date, or the sync, which goes by size and date, never sends it; a changed file
 *     of work/ must keep its date, or every build starts over and idle folders look used
 *   - sync-base/ and sync.json say what the cloud has, and must not change at all
 *   - the team's rules and notes tell the agents to run `noop …`, which is gone
 *
 * It imports nothing from this repository, so it also runs as a single downloaded file.
 */
import { chmodSync, closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

/** Written into the folder before anything else and removed at the very end: a run that finds it goes on. */
const MARK = "moving-to-zeno";
/** What the sync compares with the cloud, and Git's packed objects. */
const KEEP = new Set(["sync-base", "sync.json", MARK]);
/** Of no use under Zeno: notes of Noop's installer, and the Finder's. */
const DROP = ["install.log", "noop-task.xml", ".DS_Store"];
/** Folders of Noop's own that can be too big for its disk: a link in their place is looked into. Other links lead to anybody's files. */
const LINKED = ["data", "work", "accounts"];
/** Settings of other programs that may name the folder. Nobody's own projects are searched or changed. */
const SETTINGS = [".claude.json", ".claude/CLAUDE.md", ".claude/settings.json", ".claude/settings.local.json", ".codex/AGENTS.md", ".codex/config.toml", ".gitconfig", ".cargo/config.toml", ".config/git/config"];
/** Read by shells: they are only named, as a line there may be anything. */
const SHELLS = [".profile", ".bashrc", ".bash_profile", ".zshrc", ".zprofile", ".zshenv", ".config/fish/config.fish"];
/** Files with a checksum, a signature or an order of their own: APK, ZIP, JAR, DEX, SQLite with its two kinds of log (the newest rows),
 *  gzip, zstd, xz, Git's, pictures, programs of a Mac (every page is signed). */
const SEALED = ["PK\x03\x04", "dex\n", "SQLite format 3", "\x1f\x8b", "\x28\xb5\x2f\xfd", "\xfd7zXZ", "PACK", "\xfftOc", "DIRC", "\x89PNG", "RIFF", "\xff\xd8\xff",
  "\x37\x7f\x06\x82", "\x37\x7f\x06\x83", "\xd9\xd5\x05\xf9\x20\xa1\x63\xd7", "\xcf\xfa\xed\xfe", "\xce\xfa\xed\xfe"].map((s) => Buffer.from(s, "latin1"));
/** A Mac's program for several processors, told from a Java class by the small number of them; and tar, whose headers have a checksum. */
const sealedToo = (head: Buffer) => /^\xca\xfe\xba[\xbe\xbf]\0\0\0[\x01-\x2c]/.test(head.toString("latin1", 0, 8)) || head.toString("latin1", 257, 262) === "ustar";
/** The commit of Noop that Zeno started from. */
const FORK = "d6a7b0022aed678caf3d05bb565e1a80906b0526";

export interface Services {
  /** Noop's services running now, by name. */
  running(): string[];
  /** Takes its autostart and commands off this machine, and says what went. */
  remove(): string[];
}
export interface Options { home: string; env: Record<string, string | undefined>; apply: boolean; services: Services; log: (line: string) => void; host?: string }

const expand = (p: string, home: string) => resolve(p.replace(/^~(?=$|[\\/])/, home));
const posix = (p: string) => p.replaceAll("\\", "/");
const readIf = (p: string) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const exists = (p: string) => !!lstatSync(p, { throwIfNoEntry: false });
const isDir = (p: string) => !!statSync(p, { throwIfNoEntry: false })?.isDirectory(); // also through a link
const ls = (p: string) => { try { return readdirSync(p, { withFileTypes: true }); } catch { return []; } };

// ---------------------------------------------------------------- the old name, wherever a file says it

/** One spelling of the old name. `before` and `after` are the bytes that must or must not stand beside it. */
export interface Swap { old: Buffer; now: Buffer; before?: RegExp; after: RegExp }
interface Hit { at: number; swap: Swap }
const END = /^(?:$|[^\w-])/; // ~/.noop and ~/.noop/x are the folder, ~/.noop-archive is another one

/** How files write `from`: ~/.noop and /home/me/.noop, with either slash, escaped in JSON, and Claude Code's folder names
 *  (/home/me/.noop/data → -home-me--noop-data). A folder of another name counts only by its full path. */
export function swaps(from: string, to: string): Swap[] {
  const enc = (p: string) => p.replace(/[^A-Za-z0-9]/g, "-");
  const all: [string, string, RegExp, RegExp?][] = [[enc(from), enc(to), /^-/, undefined]];
  const a = basename(from), b = basename(to);
  if (/^\.noop(-guest)?$/.test(a)) all.push([a, b, END, /[\\/]$/]);
  else for (const form of [(p: string) => p, posix, (p: string) => p.replaceAll("\\", "\\\\")]) all.push([form(from), form(to), END]);
  const seen = new Set<string>();
  return all.filter(([o]) => !seen.has(o) && seen.add(o)).map(([o, n, after, before]) => ({ old: Buffer.from(o), now: Buffer.from(n), after, before }));
}

function find(buf: Buffer, list: Swap[], base = 0, start = 0, until = buf.length): Hit[] {
  const hits: Hit[] = [];
  for (const swap of list)
    for (let i = buf.indexOf(swap.old, start); i >= 0 && i < until; i = buf.indexOf(swap.old, i + 1)) {
      const end = i + swap.old.length;
      if (swap.after.test(buf.toString("latin1", end, end + 1)) && (!swap.before || swap.before.test(buf.toString("latin1", Math.max(0, i - 1), i)))) hits.push({ at: base + i, swap });
    }
  return hits.sort((x, y) => x.at - y.at);
}
export function renameIn(text: string, list: Swap[]): string {
  const buf = Buffer.from(text), parts: Buffer[] = [];
  let at = 0;
  for (const h of find(buf, list)) { parts.push(buf.subarray(at, h.at), h.swap.now); at = h.at + h.swap.old.length; }
  return at ? Buffer.concat([...parts, buf.subarray(at)]).toString() : text;
}

const BLOCK = 8 << 20, LAP = 4096; // blocks overlap, so a name across their edge is found, with the byte before it
const block = Buffer.allocUnsafe(BLOCK + LAP);

/** Changes one file where it stands: same owner, rights and hard links. `date`: whether it keeps its date. */
function changeFile(path: string, list: Swap[], apply: boolean, date: "keep" | "new"): { places: number; sealed: boolean } {
  let fd = openSync(path, "r");
  const st = fstatSync(fd), hits: Hit[] = [];
  let sealed = false;
  try {
    for (let pos = 0; pos < st.size; pos += BLOCK) {
      const n = readSync(fd, block, 0, block.length, pos), buf = block.subarray(0, n);
      if (!pos) sealed = SEALED.some((m) => buf.subarray(0, m.length).equals(m)) || sealedToo(buf);
      hits.push(...find(buf, list, pos, pos ? 1 : 0, pos + BLOCK < st.size ? BLOCK + 1 : n));
      if (sealed && hits.length) return { places: hits.length, sealed };
    }
  } finally { closeSync(fd); }
  if (!hits.length || !apply) return { places: hits.length, sealed };
  const locked = !(st.mode & 0o200);
  if (locked) chmodSync(path, st.mode | 0o200);
  try {
    if (hits.every((h) => h.swap.old.length === h.swap.now.length)) {
      fd = openSync(path, "r+");
      try { for (const h of hits) writeSync(fd, h.swap.now, 0, h.swap.now.length, h.at); } finally { closeSync(fd); }
    } else { // a folder of another length: text can grow, a binary cannot
      const text = readFileSync(path);
      if (text.includes(0)) return { places: hits.length, sealed: true };
      writeFileSync(path, renameIn(text.toString(), list));
    }
    if (date === "keep") utimesSync(path, st.atimeMs / 1000, st.mtimeMs / 1000);
  } finally { if (locked) chmodSync(path, st.mode & 0o7777); }
  return { places: hits.length, sealed };
}

function changeLink(path: string, list: Swap[], apply: boolean): boolean {
  const old = readlinkSync(path), now = renameIn(old, list);
  if (now === old) return false;
  if (apply) {
    unlinkSync(path);
    symlinkSync(now, path, process.platform === "win32" && statSync(now, { throwIfNoEntry: false })?.isDirectory() ? "junction" : undefined);
  }
  return true;
}

/** Every file of `root` that may name the folder, also where LINKED lead. `skip` gets the path below `root`, with forward slashes. */
function* walk(root: string, skip: (rel: string) => boolean): Generator<{ path: string; rel: string; link: boolean }> {
  const todo = [""];
  while (todo.length) {
    const dir = todo.pop()!, git = exists(join(root, dir, "HEAD")) && exists(join(root, dir, "objects"));
    for (const e of ls(join(root, dir))) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (skip(rel) || (git && e.name === "objects")) continue;
      if (e.isSymbolicLink()) { yield { path: join(root, rel), rel, link: true }; if (LINKED.includes(rel) && isDir(join(root, rel))) todo.push(rel); }
      else if (e.isDirectory()) todo.push(rel);
      else if (e.isFile()) yield { path: join(root, rel), rel, link: false };
    }
  }
}

// ---------------------------------------------------------------- settings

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

const COMMANDS = "add|bench|channels?|cloud|decide|discord|doctor|fix|guest|learn|metrics|notify|pair|pr|push|restart|review|slack|start|status|stop|tasks?|update|visual|withdraw";
/** Noop's commands and name in a text that tells the team what to do. Paths, addresses and the Worker's name stay. */
export const inZenosWords = (text: string) => text
  .replace(new RegExp(`(?<![\\w/:.-])noop(?= (?:${COMMANDS})\\b)`, "g"), "zeno")
  .replace(/(?<![\w/.:-])Noop(?![\w/])/g, "Zeno");

/** Noop sent repairs of its own code to its repository unless told otherwise. Zeno's is another one, and public: the owner
 *  decides that anew. */
export const ownRepairs = (config: string) => config.replace(/^\[medic\][^\n]*\n(?:(?!\[)[^\n]*(?:\n|$))*/m, (t) => t.replace(/^(\s*push\s*=\s*)true\b([^\n]*)/m, (_, k: string) =>
  `${k}false                          # true: a fix to Zeno's own code is also pushed as a branch with a PR on the Zeno repo`));

/** What is in force or still open. What happened (finished tasks, closed decisions, the journal, reports) keeps its words. */
function textsInForce(data: string): string[] {
  const md = (dir: string) => ls(join(data, dir)).filter((e) => e.isFile()).map((e) => join(data, dir, e.name));
  const notes = ["policies", "memory", "channels", ...ls(join(data, "agents")).filter((e) => e.isDirectory()).map((e) => `agents/${e.name}`)].flatMap(md)
    .filter((f) => !/archive|^lessons\.md$|^judge-feedback\.md$/.test(basename(f)));
  return [join(data, "config.toml"), ...notes, ...["inbox", "proposed", "active", "waiting", "blocked"].flatMap((s) => md(`tasks/${s}`)), ...md("decisions/open")].filter((f) => existsSync(f));
}

const note = (day: string, zh: boolean) => (zh
  ? `- 这个团队在 ${day} 从 Noop 搬到了 Zeno。框架代码在 ~/.zeno/app，仓库是 EggFine/Zeno；旧记录里的 noop 命令就是现在的 zeno 命令。\n`
  : `- This team moved from Noop to Zeno on ${day}. The framework's code is in ~/.zeno/app, its repository is EggFine/Zeno; a \`noop\` command in an older note is the \`zeno\` command now.\n`);

// ---------------------------------------------------------------- the move

const git = (cwd: string, ...args: string[]) => {
  try { const r = Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe" }); return { ok: r.exitCode === 0, out: r.stdout.toString().trim() }; } catch { return { ok: false, out: "" }; }
};

/** Whether Noop's checkout holds work that is nowhere else: edits, also stashed ones, commits of its own, or worktrees of tasks. */
function unpublished(app: string): boolean {
  if (!existsSync(join(app, ".git"))) return false;
  const edits = git(app, "status", "--porcelain", "--untracked-files=no"), own = git(app, "log", "--branches", "HEAD", "--not", "--remotes", "--format=%h");
  const stashed = git(app, "stash", "list"); // where the installer puts edits before it updates
  return [edits, own, stashed].some((r) => !r.ok || !!r.out) || ls(join(app, ".git", "worktrees")).length > 0;
}

/** This machine's name as Noop and Zeno take it (backend/src/machine.ts): on a Mac hostname() is what the network calls it today. */
function machineName(): string {
  let mac = "";
  if (process.platform === "darwin") try { mac = Bun.spawnSync(["/usr/sbin/scutil", "--get", "LocalHostName"], { stderr: "ignore" }).stdout.toString().trim(); } catch {}
  return mac || hostname().split(".")[0]!;
}

/** Returns the exit code. */
export function migrate({ home, env, apply, services, log, host = machineName() }: Options): number {
  const homes = [
    { what: "data", from: expand(env.NOOP_HOME ?? "~/.noop", home), to: expand(env.ZENO_HOME ?? "~/.zeno", home), holds: ["zeno.toml", "data"] },
    { what: "guest worker", from: expand(env.NOOP_GUEST_HOME ?? "~/.noop-guest", home), to: expand(env.ZENO_GUEST_HOME ?? "~/.zeno-guest", home), holds: null },
  ].map((h) => ({ ...h, begun: existsSync(join(h.to, MARK)) })).filter((h) => existsSync(h.from) || h.begun);
  if (!homes.length) { log("No Noop data on this machine: nothing to do."); return 0; }

  for (const h of homes) { // also what both folders have, as two cannot become one: all of it now, not at the second try or half way
    const both = (n: string) => (n !== "app" && n !== MARK && exists(join(h.from, n))) || (n === "zeno.toml" && [h.from, h.to].some((d) => exists(join(d, "noop.toml")))); // which becomes zeno.toml
    const has = ls(h.to).map((e) => e.name).filter((n) => !DROP.includes(n) && (both(n) || (!h.begun && (h.holds ? h.holds.includes(n) : true))));
    if (!has.length) continue;
    log(h.begun ? `✗ The move of ${h.from} to ${h.to} stands half way, and both have ${has.join(", ")}${has.includes("zeno.toml") ? " (Noop's is noop.toml)" : ""}. Move the one you do not need away, then run this again; nothing was changed now.`
      : `✗ ${h.to} already holds Zeno's own ${h.what} (${has.join(", ")}). Move it away first; nothing was changed.`);
    return 1;
  }
  const running = services.running();
  if (running.length && apply) { log(`✗ Noop is still running (${running.join(", ")}). Stop it with \`noop stop\`, wait for its agents to finish, then run this again; nothing was changed.`); return 1; }

  for (const h of homes) {
    log(h.begun ? `Going on with ${h.what}: ${h.to}` : `${apply ? "Moving" : "Would move"} ${h.what}: ${h.from} → ${h.to}`);
    if (apply && existsSync(h.from)) {
      try { moveFolder(h.from, h.to); } catch (e) {
        const half = homes.some((x) => existsSync(join(x.to, MARK)));
        log(`✗ The folder could not be moved: ${(e as Error).message}. Close what still uses it (a terminal, an editor), then run this again; ${half ? "it goes on where it stopped" : "nothing was changed"}.`);
        return 1;
      }
    }
  }
  if (apply) for (const line of services.remove()) log(`  ${line}`);
  for (const h of homes) settle(h.from, h.to, apply, home, host, log);

  if (running.length) log(`Noop is running (${running.join(", ")}): stop it with \`noop stop\` before --apply`);
  const names = Object.keys(env).filter((k) => k.startsWith("NOOP_"));
  if (names.length) log(`Rename these environment variables where you set them (NOOP_ → ZENO_): ${names.join(", ")}`);
  const shells = SHELLS.filter((f) => /\.noop\b|NOOP_/.test(readIf(join(home, f))));
  if (shells.length) log(`These still name Noop, look at them yourself: ${shells.map((f) => `~/${f}`).join(", ")}`);
  log(apply
    ? "\n✔ Done. Next:\n  1. Install Zeno: its installer finds this data.\n  2. On the primary, bring your Worker up to date: `zeno cloud deploy`, or, if you made it with the Deploy to Cloudflare button, as\n     https://github.com/EggFine/Zeno/tree/main/deploy/cloudflare#coming-from-noop says. It keeps its data either way.\n  3. Sign in once in the Zeno app."
    : "\nNothing was changed. Run it again with --apply to do this.");
  return 0;
}

/** Renames the folder, or goes on with it. When Zeno's installer ran first, its code stays and everything else joins it. */
function moveFolder(from: string, to: string) {
  const mark = join(from, MARK);
  if (!existsSync(join(to, MARK))) {
    writeFileSync(mark, `${from}\n`);
    try {
      mkdirSync(dirname(to), { recursive: true });
      if (!existsSync(to)) return renameSync(from, to);
      renameSync(mark, join(to, MARK)); // the mark goes first: from then on a second run goes on here
    } catch (e) { rmSync(mark, { force: true }); throw e; }
  }
  for (const name of readdirSync(from)) renameSync(join(from, name), join(to, name === "app" && existsSync(join(to, "app")) ? "noop-app" : name));
  if (lstatSync(from).isSymbolicLink()) unlinkSync(from); else rmdirSync(from);
}

/** Everything after the folder has its new name. Each step can be done twice, so an interrupted run goes on. */
function settle(from: string, to: string, apply: boolean, home: string, host: string, log: (line: string) => void) {
  const at = apply ? to : from, data = join(at, "data"), list = swaps(from, to);

  // Noop's own code goes, unless it holds work of yours
  const app = [join(at, "noop-app"), join(at, "app")].find((p) => existsSync(p) && (existsSync(join(p, "bin", "noop")) || basename(p) === "noop-app"));
  if (app) {
    const newer = git(app, "rev-list", "--count", `${FORK}..HEAD`), keep = unpublished(app);
    let kept = join(at, "work", "noop-code");
    if (Number(newer.out) > 0) log(`  this Noop is ${newer.out} commits newer than the one Zeno started from: what Zeno does not know (starred tasks, the map of machines) stays in the data unused`);
    if (apply && keep) try { mkdirSync(dirname(kept), { recursive: true }); renameSync(app, kept); } catch { // work/ may be a link to another disk
      renameSync(app, kept = join(at, "noop-code"));
    }
    log(keep ? `  Noop's code holds unpublished work: ${apply ? "kept" : "would be kept"} as ${kept}` : `  ${apply ? "removed" : "would remove"} Noop's code`);
    if (apply && !keep) rmSync(app, { recursive: true, force: true, maxRetries: 3 });
  }
  if (apply) {
    for (const name of DROP) rmSync(join(at, name), { force: true });
    if (existsSync(join(at, "noop.toml"))) renameSync(join(at, "noop.toml"), join(at, "zeno.toml"));
  }

  // the team's shared files belong to the primary: the other machines get them from it
  const toml = (f: string) => { try { return Bun.TOML.parse(readFileSync(join(data, f), "utf8")) as any; } catch { return {}; } };
  const primary = toml("config.toml").fleet?.primary, me = toml("config.local.toml").host?.name ?? host, mine = !primary || primary === me;
  const count = { files: 0, places: 0, links: 0, sealed: 0, failed: [] as string[] };
  const change = (path: string, link: boolean, date: "keep" | "new", put = apply) => {
    try {
      if (link) { if (changeLink(path, list, put)) count.links++; return; }
      const r = changeFile(path, list, put, date);
      if (r.sealed && r.places) count.sealed++; else if (r.places) { count.files++; count.places += r.places; }
    } catch (e) { if (exists(path)) count.failed.push(`${path}: ${(e as Error).message}`); }
  };
  const shared = (rel: string) => rel.startsWith("data/") && !/^data\/logs(\/|$)/.test(rel) && rel !== "data/config.local.toml";
  for (const e of ls(at)) if (e.isSymbolicLink() && isDir(join(at, e.name))) {
    const real = realpathSync(join(at, e.name));
    if (!real.startsWith(realpathSync(at) + sep)) log(`  ${LINKED.includes(e.name) ? `${apply ? "changed" : "would be changed"} in its own place` : "a linked folder, not looked into"}: ${e.name} → ${real}`);
  }
  let looked = 0, told = Date.now();
  for (const f of walk(at, (rel) => KEEP.has(rel) || rel === "app" || (!mine && shared(rel)))) {
    change(f.path, f.link, f.rel.startsWith("data/") ? "new" : "keep");
    if (apply && basename(f.rel) === ".git" && !f.link) worktree(f.path, list);
    looked++;
    if (Date.now() - told > 10_000) { told = Date.now(); log(`  … ${looked.toLocaleString("en-US")} files looked at`); }
  }
  for (const f of SETTINGS) if (existsSync(join(home, f))) change(join(home, f), false, "new");
  const n = (x: number) => x.toLocaleString("en-US");
  log(`  ${n(count.files)} files and ${n(count.links)} links ${apply ? "now name" : "would name"} the new folder (${n(count.places)} places, of ${n(looked)} files)`);
  if (count.sealed) log(`  ${n(count.sealed)} signed or compressed files still name the old one, inside: changing them would break them`);
  for (const f of count.failed.slice(0, 10)) log(`  ! not changed: ${f}`);
  if (count.failed.length > 10) log(`  ! and ${count.failed.length - 10} more`);

  if (apply) for (const kept of [join(at, "work", "noop-code"), join(at, "noop-code")]) if (existsSync(join(kept, ".git", "worktrees"))) git(kept, "worktree", "repair");
  // Claude Code files a folder's conversations under its path: without this a task could not go on in its own
  const projects = join(home, ".claude", "projects"), old = from.replace(/[^A-Za-z0-9]/g, "-");
  let talks = 0;
  for (const e of ls(projects)) if (e.name.startsWith(`${old}-`)) {
    const next = join(projects, to.replace(/[^A-Za-z0-9]/g, "-") + e.name.slice(old.length));
    talks++;
    if (apply && !existsSync(next)) renameSync(join(projects, e.name), next);
  }
  if (talks) log(`  Claude Code's conversations of ${talks} folder(s) ${apply ? "follow" : "would follow"}`);

  for (const name of ["noop", "hub"]) { // the installer makes Zeno's
    const bin = join(home, ".local", "bin", name);
    if (lstatSync(bin, { throwIfNoEntry: false })?.isSymbolicLink() && /[\\/]app[\\/]bin[\\/]noop$/.test(readlinkSync(bin))) { if (apply) unlinkSync(bin); log(`  ${apply ? "removed" : "would remove"} the command ~/.local/bin/${name}`); }
  }

  if (existsSync(join(data, "config.toml"))) {
    if (!mine) log(`  the team's rules and notes are changed on the primary, ${primary}, and come from there`);
    else words(data, apply, log);
    const local = join(at, existsSync(join(at, "zeno.toml")) ? "zeno.toml" : "noop.toml"), text = readIf(local), next = inZenosWords(keepWorkerName(text, readIf(join(data, "config.toml"))));
    if (apply && text && next !== text) { const mode = statSync(local).mode; writeFileSync(local, next); chmodSync(local, mode & 0o777); } // it holds this machine's token
  }
  if (apply) rmSync(join(at, MARK), { force: true });
}

/** A task's Git worktree and its repository name each other. The repository is often the owner's own, elsewhere. */
function worktree(file: string, list: Swap[]) {
  const dir = readIf(file).match(/^gitdir: (.+?)\r?\n?$/)?.[1];
  const back = dir && join(resolve(dirname(file), dir), "gitdir"), text = back ? readIf(back) : "", next = renameIn(text, list);
  if (back && next !== text) writeFileSync(back, next);
}

/** Zeno's commands and name in what the team works by. */
function words(data: string, apply: boolean, log: (line: string) => void) {
  const changed: string[] = [], put = (f: string, next: string) => {
    if (next === readFileSync(f, "utf8")) return;
    changed.push(posix(relative(data, f)));
    if (apply) writeFileSync(f, next);
  };
  for (const f of textsInForce(data)) {
    const text = readFileSync(f, "utf8"), config = basename(f) === "config.toml";
    const next = config ? ownRepairs(inZenosWords(text)) : inZenosWords(text).replaceAll("~/.agent-hub/app", "~/.zeno/app");
    if (config && ownRepairs(text) !== text) log(`  repairs of the framework ${apply ? "are no longer" : "would no longer be"} sent to its repository: that is Zeno's now, and public. Turn it on again in Settings → Version`);
    put(f, next);
  }
  const memory = join(data, "agents", "architect", "memory.md");
  if (existsSync(memory) && !readFileSync(memory, "utf8").includes("EggFine/Zeno")) {
    const zh = /^language\s*=\s*"zh"/m.test(readIf(join(data, "config.toml"))) || /\p{Script=Han}/u.test(readFileSync(memory, "utf8"));
    if (apply) writeFileSync(memory, `${readFileSync(memory, "utf8").trimEnd()}\n${note(new Date().toISOString().slice(0, 10), zh)}`);
    if (!changed.includes("agents/architect/memory.md")) changed.push("agents/architect/memory.md");
  }
  if (changed.length) log(`  ${apply ? "in Zeno's words now" : "would be put in Zeno's words"}: ${changed.join(", ")}`);
}

/** Noop's autostart entries on this machine. */
export function systemServices(platform = process.platform, home = homedir()): Services {
  const run = (...cmd: string[]) => { try { const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" }); return { ok: r.exitCode === 0, out: r.stdout.toString() }; } catch { return { ok: false, out: "" }; } };
  const names = ["daemon", "guest"] as const;
  if (platform === "linux") {
    const unit = { daemon: "noop.service", guest: "noop-guest.service" }, file = (u: string) => join(home, ".config/systemd/user", u);
    const there = () => names.map((n) => unit[n]).filter((u) => existsSync(file(u)));
    return {
      // one that is stopping still lets its agents finish, and is-active fails for it
      running: () => there().filter((u) => { const r = run("systemctl", "--user", "is-active", u); return r.ok || /^(activating|deactivating|reloading)/.test(r.out); }),
      remove: () => there().map((u) => {
        const off = run("systemctl", "--user", "disable", u).ok;
        rmSync(file(u), { force: true });
        rmSync(join(home, ".config/systemd/user/default.target.wants", u), { force: true });
        run("systemctl", "--user", "daemon-reload");
        return `${off ? "removed" : "! removed, but systemd did not answer:"} the service ${u}`;
      }),
    };
  }
  if (platform === "darwin") {
    const uid = process.getuid?.() ?? 0, plist = (n: string) => join(home, "Library/LaunchAgents", `dev.noop.${n}.plist`);
    const there = () => names.filter((n) => existsSync(plist(n)));
    return {
      running: () => there().filter((n) => /^\t(state = running|pid = \d+)$/m.test(run("launchctl", "print", `gui/${uid}/dev.noop.${n}`).out)).map((n) => `dev.noop.${n}`),
      remove: () => there().map((n) => {
        run("launchctl", "bootout", `gui/${uid}/dev.noop.${n}`);
        rmSync(plist(n), { force: true });
        return `removed the service dev.noop.${n}`;
      }),
    };
  }
  if (platform === "win32") {
    const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", ps = (command: string) => run("powershell", "-NoProfile", "-Command", command);
    const task = () => ps("(Get-ScheduledTask -TaskName noop -ErrorAction Stop).State.ToString()"); // schtasks' own words are localized
    // `noop stop` ends the task here but not the daemon under it, which goes on working in the folder
    const daemons = () => ps("Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'bun.exe' -and $_.CommandLine -match '[\\\\/]\\.noop(-guest)?[\\\\/]app[\\\\/]' } | ForEach-Object { $_.ProcessId }").out.split(/\s+/).filter(Boolean);
    return {
      running: () => (task().out.trim() === "Running" ? ["the scheduled task noop"] : daemons().map((id) => `its process ${id}, which \`noop stop\` leaves on Windows: end it with \`taskkill /T /F /PID ${id}\``)),
      remove: () => [
        ...(task().ok ? [run("schtasks", "/Delete", "/TN", "noop", "/F").ok ? "removed the scheduled task noop" : "! could not remove the scheduled task noop"] : []),
        ...(run("reg", "query", key, "/v", "NoopGuest").ok ? [run("reg", "delete", key, "/v", "NoopGuest", "/f").ok ? "removed NoopGuest from this account's startup" : "! could not remove NoopGuest from this account's startup"] : []),
        // the `noop` command: its folder on the account's PATH
        ...(ps(`$p = [Environment]::GetEnvironmentVariable('Path', 'User'); $n = ($p -split ';' | Where-Object { $_ -notmatch '\\\\\\.noop\\\\app\\\\bin\\\\?$' }) -join ';'; if ($n -ne $p) { [Environment]::SetEnvironmentVariable('Path', $n, 'User'); 'changed' }`).out.trim() === "changed" ? ["removed Noop's command from this account's PATH"] : []),
      ],
    };
  }
  return { running: () => [], remove: () => [] };
}

if (import.meta.main) {
  const unknown = process.argv.slice(2).filter((a) => a !== "--apply");
  if (unknown.length) { console.log("usage: bun migrate-from-noop.ts [--apply]"); process.exit(unknown.every((a) => a === "--help" || a === "-h") ? 0 : 2); }
  process.exit(migrate({ home: homedir(), env: process.env, apply: process.argv.includes("--apply"), services: systemServices(), log: console.log }));
}
