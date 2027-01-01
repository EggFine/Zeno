// Code of public GitHub projects for a discussion (discuss.ts): one that the owner names in full is copied, shallow and
// without its history, to <home>/public-code, where the model may read it. Only the owner's own words decide what is fetched,
// never a model, a task or a page. The git that fetches it knows nobody: none of the owner's logins, keys or settings go along,
// so nothing but a public project can be had. A copy is text to read: nothing in it is ever run.
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, utimesSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { HOME_DIR } from "./core";

/** `sure`: written as an address or with a number ("owner/name#12"). Any other "a/b" may just as well be a path or "and/or". */
export type Named = { name: string; sure: boolean };
export type Copy = { name: string; sha: string; dir: string };
export type Missing = { name: string; why: "none" | "large" | "slow" | "failed" };
export type PublicCode = { copies: Copy[]; missing: Missing[] };

const OWNER = "[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}", NAME = "[\\w.][\\w.-]{0,99}"; // as GitHub allows them; neither starts with "-"
const ADDRESS = new RegExp(`(?<![\\w.-])(?:www\\.)?github\\.com[/:](${OWNER})/(${NAME})(?![\\w.-])`, "gi");
const BARE = new RegExp(`(?<![\\w./~@+\\\\#$%&=-])(${OWNER})/(${NAME})(?![\\w./\\\\-])(#\\d+\\b)?`, "g");
const MOST = 2, TRIES = 5;

/** The owner's message without what came with it: files, a long pasted text, lines they quote. */
export const ownWords = (text: string) => text.split(/\n\n--- pasted text \(|\n*Attached files from the owner /)[0]!.replace(/^[ \t]*>.*$/gm, "");

/** The projects a message names in full, the certain ones first. `here`: the code it is about; "src/app" is a folder there. */
export function namedProjects(text: string, here?: string): Named[] {
  const words = ownWords(text), found = new Map<string, Named>();
  const add = (owner: string, rest: string, sure: boolean) => {
    const name = rest.replace(/\.+$/, "").replace(/\.git$/i, "");
    if (!/\w/.test(name) || !sure && !(/[a-z]/i.test(owner) && /[a-z]/i.test(name))) return; // "24/7", "a/.."
    const full = `${owner}/${name}`.toLowerCase(); // in one spelling, or there would be a copy for each
    if (!found.get(full)?.sure) found.set(full, { name: full, sure });
  };
  for (const [, owner, name] of words.matchAll(ADDRESS)) add(owner!, name!, true);
  const rest = words.replace(/\b[a-z][\w+.-]*:\/\/[^\s\u3000-\u9fff\uff00-\uffef]+/gi, " ");
  for (const [, owner, name, number] of rest.matchAll(BARE)) if (number || !here || !existsSync(join(here, owner!))) add(owner!, name!, !!number);
  return [...found.values()].sort((a, b) => Number(b.sure) - Number(a.sure)).slice(0, TRIES);
}

const AGAIN_MS = 2 * 60_000, IN_USE_MS = 15 * 60_000, UNUSED_MS = 7 * 86_400_000;
const LIMITS = { /** How long an answer waits for a copy; fetching goes on, for the next question. */ waitMs: 15_000, fetchMs: 120_000, packed: 150e6, bytes: 400e6, files: 60_000, kept: 6 };
const COPY = /^([a-z\d-]+)\+([\w.-]+)\+([0-9a-f]{40,64})$/;
const remove = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch((e) => console.error(`public code: ${e}`));
const shared = new Map<string, Promise<Missing["why"] | "">>(); // by folder: two questions never fetch the same copy side by side

/** `remote`: where a project is fetched from, for tests (a folder). */
export function publicCode(o: { root?: string; remote?: (name: string) => string } & Partial<typeof LIMITS> = {}) {
  const root = o.root ?? join(HOME_DIR, "public-code"), max = { ...LIMITS, ...o };
  const url = (name: string) => (o.remote ? pathToFileURL(o.remote(name)).href : `https://github.com/${name}.git`);
  const gone = new Map<string, { at: number; why: "none" | "failed" }>(), refused = new Set<string>();

  /** Starts from nothing but the way out to the network: with the owner's environment or home, a token, an SSH key, a `.netrc` or
   *  a rewritten address would sign in as them. */
  const env = (): Record<string, string | undefined> => ({
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|PATHEXT|SystemRoot|SystemDrive|windir|ComSpec|TE?MP|TMPDIR|SSL_CERT_(FILE|DIR)|(https?|all|no)_proxy)$/i.test(k))),
    HOME: join(root, ".nobody"), USERPROFILE: join(root, ".nobody"), XDG_CONFIG_HOME: join(root, ".nobody"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "", GCM_INTERACTIVE: "never", GIT_LFS_SKIP_SMUDGE: "1", LC_ALL: "C" });
  const SAFE = ["protocol.allow=never", `protocol.${o.remote ? "file" : "https"}.allow=always`, "credential.helper=", "core.hooksPath=/dev/null", "core.symlinks=false", "core.fsmonitor=false",
    "core.longpaths=true", "core.autocrlf=false", "submodule.recurse=false", "gc.auto=0", "maintenance.auto=false"];
  let proxy: Promise<string[]> | undefined;
  /** Of the owner's git settings only the proxy is kept: without it some networks do not reach GitHub at all. */
  const way = () => proxy ??= (async () => {
    try { const p = Bun.spawn(["git", "config", "--get-urlmatch", "http.proxy", "https://github.com/"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 5000 }); const v = (await new Response(p.stdout).text()).trim(); return v ? [`http.proxy=${v}`] : []; } catch { return []; }
  })();

  /** One git command: what it printed, or null when it failed, took longer than `ms` or was `enough`. */
  async function git(args: string[], cwd: string, ms: number, enough?: (out: string) => boolean): Promise<{ out: string | null; err: string }> {
    const p = Bun.spawn(["git", ...[...SAFE, ...await way()].flatMap((c) => ["-c", c]), ...args], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: env(), detached: process.platform !== "win32" });
    let stopped = false, out = "";
    const stop = () => { stopped = true; try { if (process.platform === "win32") p.kill("SIGKILL"); else process.kill(-p.pid, "SIGKILL"); } catch {} }; // with the helper that downloads
    const late = setTimeout(stop, ms), look = enough && setInterval(() => { if (enough(out)) stop(); }, 250);
    const err = new Response(p.stderr).text();
    try {
      const dec = new TextDecoder();
      for await (const c of p.stdout as unknown as AsyncIterable<Uint8Array>) { out += dec.decode(c, { stream: true }); if (enough?.(out)) { stop(); break; } }
      const code = await p.exited;
      return { out: stopped || code ? null : out, err: (await err).trim().slice(-300) };
    } finally { clearTimeout(late); clearInterval(look); }
  }

  /** The commit its default branch is at, in some tenths of a second: most words with a "/" are no project at all. */
  async function head(name: string): Promise<{ sha?: string; why?: "none" | "failed" }> {
    const was = gone.get(name);
    if (was && Date.now() - was.at < AGAIN_MS) return { why: was.why };
    const { out, err } = await git(["ls-remote", "--quiet", "--exit-code", "--", url(name), "HEAD"], root, 6000);
    const sha = out?.match(/^([0-9a-f]{40,64})\s/)?.[1];
    if (sha) return { sha };
    const why = /could not read Username|not found|does not (?:exist|appear)|terminal prompts disabled/i.test(err) ? "none" : "failed";
    gone.set(name, { at: Date.now(), why });
    return { why };
  }

  const size = (dir: string) => { let n = 0; try { for (const f of readdirSync(dir)) n += statSync(join(dir, f)).size; } catch {} return n; };
  /** "" when the copy is there. Its size is known before a file of it is written: a small download can unpack into any size. */
  async function fetchCopy(name: string, dir: string): Promise<Missing["why"] | ""> {
    const tmp = join(root, `.new-${crypto.randomUUID()}`), end = Date.now() + max.fetchMs, left = () => Math.max(1, end - Date.now());
    try {
      let large = false;
      const pack = join(tmp, ".git", "objects", "pack");
      const got = await git(["clone", "--quiet", "--no-checkout", "--depth", "1", "--single-branch", "--no-tags", "--no-recurse-submodules", "--template=", "--", url(name), tmp], root, left(), () => (large ||= size(pack) > max.packed));
      if (got.out === null) { if (!large) console.error(`public code: no copy of ${name}: ${got.err || "too slow"}`); return large ? "large" : "failed"; }
      let files = 0, bytes = 0, read = 0;
      const tree = await git(["ls-tree", "-r", "-l", "--full-tree", "HEAD"], tmp, left(), (out) => {
        for (let nl = out.indexOf("\n", read); nl >= 0; nl = out.indexOf("\n", read)) { files++; bytes += Number(out.slice(read, nl).match(/^\d+ blob \S+ +(\d+)/)?.[1]) || 0; read = nl + 1; }
        return (large ||= files > max.files || bytes > max.bytes);
      });
      if (tree.out === null) return large ? "large" : "failed";
      if ((await git(["reset", "--hard", "--quiet"], tmp, left())).out === null) return "failed";
      await remove(join(tmp, ".git"));
      renameSync(tmp, dir);
      return "";
    } catch (e) { console.error(`public code: no copy of ${name}: ${e}`); return "failed"; }
    finally { await remove(tmp); }
  }

  const copies = () => { try { return readdirSync(root).flatMap((f) => { const m = f.match(COPY); return m ? [{ name: `${m[1]}/${m[2]}`, sha: m[3]!, dir: join(root, f), used: statSync(join(root, f)).mtimeMs }] : []; }).sort((a, b) => b.used - a.used); } catch { return []; } };
  async function one(name: string, sha: string): Promise<Copy | Missing> {
    const dir = join(root, `${name.replace("/", "+")}+${sha}`);
    if (!existsSync(dir)) {
      if (refused.has(dir)) return { name, why: "large" };
      const work = shared.get(dir) ?? fetchCopy(name, dir).finally(() => shared.delete(dir));
      shared.set(dir, work);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const why = await Promise.race([work, new Promise<"slow">((ok) => { timer = setTimeout(() => ok("slow"), max.waitMs); })]).finally(() => clearTimeout(timer));
      if (why === "large") refused.add(dir);
      if (why) return { name, why };
    }
    const at = new Date();
    try { utimesSync(dir, at, at); } catch {} // when it was last asked for
    return { name, sha, dir };
  }

  return {
    /** The copies for what a message names, two at most, as the projects are now. What only looked like a project is left out. */
    async get(named: Named[]): Promise<PublicCode> {
      const found: PublicCode = { copies: [], missing: [] };
      if (!named.length) return found;
      mkdirSync(root, { recursive: true, mode: 0o700 });
      const here = copies();
      const seen = await Promise.all(named.map(async (p) => {
        const h = await head(p.name);
        return { ...p, ...h, sha: h.sha ?? (h.why === "failed" ? here.find((c) => c.name === p.name)?.sha : undefined) }; // no network: the copy from before
      }));
      for (const r of await Promise.all(seen.filter((p) => p.sha).slice(0, MOST).map((p) => one(p.name, p.sha!)))) if ("dir" in r) found.copies.push(r); else found.missing.push(r);
      for (const p of seen) if (!p.sha && p.sure) found.missing.push({ name: p.name, why: p.why! });
      return found;
    },
    /** Copies nobody asked for in a week go, and all but the last used few. One that an answer may be reading stays. */
    async tidy() {
      const now = Date.now(), all = copies(), newest = new Set<string>();
      for (const [i, c] of all.entries()) {
        const old = newest.has(c.name); newest.add(c.name);
        if (now - c.used > IN_USE_MS && (old || i >= max.kept || now - c.used > UNUSED_MS)) await remove(c.dir);
      }
      try { for (const f of readdirSync(root)) if (f.startsWith(".new-") && now - statSync(join(root, f)).mtimeMs > 3600_000) await remove(join(root, f)); } catch {}
    },
  };
}

const WHY: Record<Missing["why"], string> = {
  none: "GitHub has no public project of that name", large: "too large to be copied here", failed: "could not be fetched just now",
  slow: "still being fetched: say that it can be read in a minute or two, when they ask again",
};
/** What the model is told about them; "" when there is nothing to say. */
export function publicNote({ copies, missing }: PublicCode): string {
  return [
    ...copies.map((c) => `- ${c.name}: ${c.dir} (its default branch at ${c.sha.slice(0, 12)}, without history; a line of it is https://github.com/${c.name}/blob/${c.sha}/<path>#L<line>)`),
    ...missing.map((m) => `- ${m.name}: no copy, ${WHY[m.why]}`),
  ].join("\n");
}
