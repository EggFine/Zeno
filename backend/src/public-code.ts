// Code of public GitHub projects for a discussion (discuss.ts): one that the owner names in full is copied, shallow and
// without its history, to <home>/public-code, where the model may read it. Only the owner's own words decide what is fetched,
// never a model, a task or a page. The git that fetches it knows nobody: none of the owner's logins, keys or settings go along,
// so nothing but a public project can be had. A copy is text to read: nothing in it is ever run.
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, utimesSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { HOME_DIR } from "./core";

/** `sure`: written as an address or with a number ("owner/name#12"). Any other "a/b" may just as well be a path or two words. */
export type Named = { name: string; sure: boolean; /** Two short words (cli/cli): too often just words to look up, so the model asks. */ short?: boolean };
export type Copy = { name: string; sha: string; dir: string };
export type Missing = { name: string; why: "none" | "short" | "own" | "large" | "long" | "slow" | "maybe" | "failed" };
export type PublicCode = { copies: Copy[]; missing: Missing[] };

const OWNER = "[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}", NAME = "[\\w.][\\w.-]{0,99}"; // as GitHub allows them; neither starts with "-"
const URL_ = /\b[a-z][a-z\d+.-]{0,20}:\/\/(?:(?!,https?:\/\/)[^\s\u3000-\u9fff\uff00-\uffef<>"'`])+/gi;
const ADDRESS = new RegExp(`^(?:https?|ssh|git)://(?:git@|www\\.)?github\\.com/(${OWNER})/(${NAME})(?![\\w.-])`, "i");
const SHORT = new RegExp(`(?<![\\w./:=&?%-])(?:git@|www\\.)?github\\.com[/:](${OWNER})/(${NAME})(?![\\w.-])`, "gi");
const BARE = new RegExp(`(?<![\\w./~@+\\\\#$%&=-])(${OWNER})/(${NAME})(?![\\w./\\\\-])(#\\d+\\b)?`, "g");
/** GitHub's own pages, which are no accounts. */
const PAGES = new Set("about account apps blog codespaces collections contact copilot customer-stories dashboard enterprise events explore features issues join login logout marketplace new notifications organizations orgs pricing pulls readme resources search security settings signup site solutions sponsors stars team topics trending users watching".split(" "));
/** What starts a branch, a remote, a folder or a media type far more often than a project. Its address still names such a project. */
const PREFIX = new Set(("origin upstream fork remote remotes refs heads tags main master develop dev release releases feat feature features fix bugfix hotfix chore docs doc refactor test tests perf style build ci revert wip agent claude codex dependabot renovate "
  + "application audio font image message model multipart text video src lib bin app apps packages scripts dist node_modules").split(" "));
/** Two words with a stroke between them. */
const PAIRS = new Set(("tcp/ip ip/tcp and/or ci/cd ui/ux ux/ui on/off yes/no he/she she/he his/her km/h zh/en en/zh cn/en en/cn js/ts ts/js css/js up/down in/out old/new new/old get/set get/put put/get add/del ssl/tls tls/ssl src/app npm/bun bun/npm mac/pc pc/mac ios/pc am/pm pr/mr pm/qa dev/ops arm/x86 x86/arm pdf/doc png/jpg jpg/png "
  + "async/await input/output client/server read/write read/only true/false either/or ios/android android/ios mac/windows macos/windows windows/linux linux/macos macos/linux linux/windows iphone/ipad linux/amd64 linux/arm64 pass/fail start/stop left/right before/after push/pull front/back frontend/backend backend/frontend light/dark dark/light debug/release http/https user/password username/password success/failure success/error open/close add/remove show/hide enable/disable request/response key/value name/value https/ssh json/yaml yaml/json").split(" "));
const MOST = 2, TRIES = 5, LONGEST = 10_000;

/** The owner's message without what came with it: files, a long pasted text, code blocks, lines they quote (also in a list). */
export const ownWords = (text: string) => text.split(/\n\n--- pasted text \(|\n*Attached files from the owner /)[0]!
  .replace(/^[ \t]*(`{3,}(?=[^`\n]*\n)|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[^\n]*$|(?![\s\S]))/gm, "").replace(/^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*>.*$/gm, "");

/** The projects a message names in full, the certain ones first. `here`: the code it is about; "src/app" is a folder there. */
export function namedProjects(text: string, here?: string): Named[] {
  const words = ownWords(text.slice(0, LONGEST)), found = new Map<string, Named>();
  const add = (owner: string, rest: string, sure: boolean) => {
    const name = rest.replace(/\.+$/, "").replace(/\.git$/i, "");
    const full = `${owner}/${name}`.toLowerCase(); // in one spelling, or there would be a copy for each
    if (!/\w/.test(name) || sure && PAGES.has(owner.toLowerCase())) return; // "a/.."
    if (!sure && (!/[a-z]/i.test(owner) || !/[a-z]/i.test(name) || owner.length < 2 || name.length < 2 || PAIRS.has(full) || PREFIX.has(owner.toLowerCase()))) return;
    if (!found.get(full)?.sure) found.set(full, { name: full, sure, ...(!sure && owner.length < 4 && name.length < 4 ? { short: true } : {}) });
  };
  const rest = words.replace(URL_, (url) => { const m = url.match(ADDRESS); if (m) add(m[1]!, m[2]!, true); return " "; }); // an address inside another one is not theirs to us
  for (const [, owner, name] of rest.matchAll(SHORT)) add(owner!, name!, true);
  for (const [, owner, name, number] of rest.matchAll(BARE)) if (number || !here || !existsSync(join(here, owner!))) add(owner!, name!, !!number);
  return [...found.values()].sort((a, b) => Number(b.sure) - Number(a.sure)).slice(0, TRIES);
}

const AGAIN_MS = 2 * 60_000, LONG_MS = 3600_000, IN_USE_MS = 15 * 60_000, UNUSED_MS = 7 * 86_400_000;
const LIMITS = {
  /** How long an answer waits for a copy, and for one that may be no project at all; fetching goes on, for the next question. */
  waitMs: 15_000, maybeWaitMs: 5000, /** The same for asking GitHub whether there is one. */ lookMs: 6000, maybeLookMs: 2000,
  fetchMs: 120_000, packed: 150e6, bytes: 400e6, files: 60_000, kept: 6,
};
const COPY = /^([a-z\d-]+)\+([\w.-]+)\+([0-9a-f]{40,64})$/;
const remove = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch((e) => console.error(`public code: ${e}`));
/** `work`, or `late` when it takes longer; it goes on. */
function within<T, L>(work: Promise<T>, ms: number, late: L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<L>((ok) => { timer = setTimeout(() => ok(late), ms); })]).finally(() => clearTimeout(timer));
}

/** Whether everybody may read a project, asked with this machine's GitHub login: an anonymous look would tell of a private one. */
async function ghPublic(name: string): Promise<boolean> {
  try {
    const p = Bun.spawn(["gh", "repo", "view", name, "--json", "visibility", "--jq", ".visibility"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 10_000, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
    return (await new Response(p.stdout).text()).trim() === "PUBLIC";
  } catch { return false; }
}

/** `remote`: where a project is fetched from, `isPublic`: whether one of the owner's may be looked up. Both for tests. */
export function publicCode(o: { root?: string; remote?: (name: string) => string; isPublic?: (name: string) => Promise<boolean> } & Partial<typeof LIMITS> = {}) {
  const root = o.root ?? join(HOME_DIR, "public-code"), max = { ...LIMITS, ...o };
  const url = (name: string) => (o.remote ? pathToFileURL(o.remote(name)).href : `https://github.com/${name}.git`);
  /** What is known not to work, for a while: nobody waits for it, or downloads it, once more. */
  const not = new Map<string, { until: number; why: Missing["why"] }>(), working = new Map<string, Promise<Copy | Missing>>();
  const refusal = (name: string) => { const n = not.get(name); return n && n.until > Date.now() ? n.why : undefined; };
  const refuse = (name: string, why: Missing["why"], ms: number): Missing => { not.set(name, { until: Date.now() + ms, why }); return { name, why }; };
  const open = new Map<string, { until: number; yes: Promise<boolean> }>();
  const mayLook = (name: string) => {
    const was = open.get(name);
    if (was && was.until > Date.now()) return was.yes;
    const yes = (o.isPublic ?? ghPublic)(name).catch(() => false);
    open.set(name, { until: Date.now() + AGAIN_MS, yes });
    return yes;
  };

  let proxy: Promise<string> | undefined;
  /** Of the owner's git settings only the proxy is kept: without it some networks do not reach GitHub at all. */
  const way = () => proxy ??= (async () => {
    try { const p = Bun.spawn(["git", "config", "--get-urlmatch", "http.proxy", "https://github.com/"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 5000, env: { ...process.env } }); return (await new Response(p.stdout).text()).trim(); } catch { return ""; }
  })();
  /** Starts from nothing but the way out to the network: with the owner's environment or home, a token, an SSH key, a `.netrc` or
   *  a rewritten address would sign in as them. The proxy goes here, as its address may hold a password others could read in `ps`. */
  const env = (via: string): Record<string, string | undefined> => ({
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|PATHEXT|SystemRoot|SystemDrive|windir|ComSpec|TE?MP|TMPDIR|SSL_CERT_(FILE|DIR)|(https?|all|no)_proxy)$/i.test(k))),
    ...(via ? { http_proxy: via, https_proxy: via } : {}),
    HOME: join(root, ".nobody"), USERPROFILE: join(root, ".nobody"), XDG_CONFIG_HOME: join(root, ".nobody"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: dirname(root), GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "", GCM_INTERACTIVE: "never", GIT_LFS_SKIP_SMUDGE: "1", LC_ALL: "C" });
  const SAFE = ["protocol.allow=never", `protocol.${o.remote ? "file" : "https"}.allow=always`, "credential.helper=", "core.hooksPath=/dev/null", "core.symlinks=false", "core.fsmonitor=false",
    "core.longpaths=true", "core.autocrlf=false", "submodule.recurse=false", "gc.auto=0", "maintenance.auto=false"].flatMap((c) => ["-c", c]);

  /** One git command: what it printed, or null when it failed, took longer than `ms` (`late`) or was `enough`. Once it is stopped
   *  nobody waits for it: a child that the kill missed would hold its pipes. */
  async function git(args: string[], cwd: string, ms: number, enough?: (out: string) => boolean): Promise<{ out: string | null; err: string; late?: boolean }> {
    const p = Bun.spawn(["git", ...SAFE, ...args], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: env(await way()), detached: process.platform !== "win32", windowsHide: true });
    const readers = [p.stdout.getReader(), p.stderr.getReader()], said = ["", ""];
    let end = (_late: boolean) => {};
    const stopped = new Promise<{ out: null; err: string; late: boolean }>((ok) => { end = (late) => {
      try {
        if (process.platform !== "win32") process.kill(-p.pid, "SIGKILL"); // with the helper that downloads
        else if (p.exitCode === null) Bun.spawn(["taskkill", "/PID", String(p.pid), "/T", "/F"], { stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true });
      } catch {}
      setTimeout(() => { try { p.kill("SIGKILL"); } catch {} for (const r of readers) void r.cancel().catch(() => {}); }, process.platform === "win32" ? 2000 : 0);
      ok({ out: null, err: "", late });
    }; });
    const late = setTimeout(() => end(true), ms), look = enough && setInterval(() => { if (enough(said[0]!)) end(false); }, 250);
    const read = async (i: number) => { const dec = new TextDecoder(); for (;;) { const { value, done } = await readers[i]!.read(); if (done) return; said[i] += dec.decode(value, { stream: true }); if (!i && enough?.(said[0]!)) return end(false); } };
    const whole = Promise.all([read(0), read(1)]).then(() => p.exited).then((code) => ({ out: code ? null : said[0]!, err: said[1]!.trim().slice(-300) }));
    whole.catch(() => {});
    try { return await Promise.race([stopped, whole]); } finally { clearTimeout(late); clearInterval(look); }
  }

  /** The commit its default branch is at, in some tenths of a second: many words with a "/" are no project at all. */
  async function head(name: string, own: boolean): Promise<{ sha?: string; why?: Missing["why"] }> {
    const was = refusal(name);
    if (was) return { why: was };
    if (own && !await mayLook(name)) return { why: "own" };
    const { out, err } = await git(["ls-remote", "--quiet", "--exit-code", "--", url(name), "HEAD"], root, max.lookMs);
    const sha = out?.match(/^([0-9a-f]{40,64})\s/)?.[1];
    return sha ? { sha } : refuse(name, /could not read Username|not found|does not (?:exist|appear)|terminal prompts disabled/i.test(err) ? "none" : "failed", AGAIN_MS);
  }

  const size = (dir: string) => { let n = 0; try { for (const f of readdirSync(dir)) n += statSync(join(dir, f)).size; } catch {} return n; };
  const folder = (name: string, sha: string) => join(root, `${name.replace("/", "+")}+${sha}`);
  /** Its size is known before a file of it is written: a small download can unpack into any size. It gets its name when it is whole. */
  async function fetchCopy(name: string): Promise<Copy | Missing> {
    const tmp = join(root, `.new-${crypto.randomUUID()}`), end = Date.now() + max.fetchMs, left = () => Math.max(1, end - Date.now());
    const failed = (r: { err: string; late?: boolean }) => { console.error(`public code: no copy of ${name}: ${r.err || "too slow"}`); return r.late ? refuse(name, "long", LONG_MS) : refuse(name, "failed", AGAIN_MS); };
    try {
      let large = false;
      const pack = join(tmp, ".git", "objects", "pack");
      const got = await git(["clone", "--quiet", "--no-checkout", "--depth", "1", "--single-branch", "--no-tags", "--no-recurse-submodules", "--template=", "--", url(name), tmp], root, left(), () => (large ||= size(pack) > max.packed));
      if (got.out === null) return large ? refuse(name, "large", LONG_MS) : failed(got);
      let files = 0, bytes = 0, read = 0;
      const tree = await git(["ls-tree", "-r", "-l", "--full-tree", "HEAD"], tmp, left(), (out) => {
        for (let nl = out.indexOf("\n", read); nl >= 0; nl = out.indexOf("\n", read)) { files++; bytes += Number(out.slice(read, nl).match(/^\d+ blob \S+ +(\d+)/)?.[1]) || 0; read = nl + 1; }
        return (large ||= files > max.files || bytes > max.bytes);
      });
      if (tree.out === null) return large ? refuse(name, "large", LONG_MS) : failed(tree);
      const at = await git(["rev-parse", "HEAD"], tmp, left()), sha = at.out?.trim() ?? ""; // it may have moved on since it was looked up
      if (!/^[0-9a-f]{40,64}$/.test(sha)) return failed(at);
      const files_ = await git(["reset", "--hard", "--quiet"], tmp, left());
      if (files_.out === null) return failed(files_);
      await remove(join(tmp, ".git"));
      if (!existsSync(folder(name, sha))) renameSync(tmp, folder(name, sha));
      return { name, sha, dir: folder(name, sha) };
    } catch (e) { return failed({ err: String(e) }); }
    finally { await remove(tmp); }
  }

  const copies = () => { try { return readdirSync(root).flatMap((f) => { const m = f.match(COPY); return m ? [{ name: `${m[1]}/${m[2]}`, sha: m[3]!, dir: join(root, f), used: statSync(join(root, f)).mtimeMs }] : []; }).sort((a, b) => b.used - a.used); } catch { return []; } };
  /** Marked as asked for in the same breath as it is found: `tidy` looks at that again right before it takes one away. */
  const handOut = (c: Copy): Copy => { const at = new Date(); try { utimesSync(c.dir, at, at); } catch {} return c; };
  async function one(name: string, sha: string, ms: number): Promise<Copy | Missing> {
    const dir = folder(name, sha);
    if (existsSync(dir)) return handOut({ name, sha, dir });
    const work = working.get(name) ?? fetchCopy(name).finally(() => working.delete(name)); // two questions never fetch the same one side by side
    working.set(name, work);
    const got = await within(work, ms, { name, why: "slow" as const });
    return "dir" in got ? handOut(got) : got;
  }

  /** The copies for what a message names, two at most, as the projects are now. What only looked like a project is left out. `known`:
   *  the owner's repositories; nothing of their accounts is looked up unless it is public. `busy`: nobody may wait for a "maybe". */
  async function get(named: Named[], { known = [], busy = false }: { known?: string[]; busy?: boolean } = {}): Promise<PublicCode> {
    const found: PublicCode = { copies: [], missing: [] };
    for (const p of named) if (p.short) found.missing.push({ name: p.name, why: "short" });
    named = named.filter((p) => !p.short);
    if (!named.length) return found;
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const maybe = busy ? named.filter((p) => !p.sure) : [], here = copies(), theirs = new Set(known.map((r) => r.toLowerCase().split("/")[0]));
    if (maybe.length) {
      void get(maybe, { known }).catch((e) => console.error(`public code: ${e}`)); // for the next question
      for (const p of maybe) if (!refusal(p.name)) found.missing.push({ name: p.name, why: "maybe" });
    }
    const seen = await Promise.all(named.filter((p) => !maybe.includes(p)).map(async (p) => {
      const h: { sha?: string; why?: Missing["why"] } = await within(head(p.name, theirs.has(p.name.split("/")[0]!)), p.sure ? max.lookMs : max.maybeLookMs, { why: "failed" as const });
      return { ...p, ...h, sha: h.sha ?? (h.why === "failed" ? here.find((c) => c.name === p.name && existsSync(c.dir))?.sha : undefined) }; // no network: the copy from before
    }));
    for (const r of await Promise.all(seen.filter((p) => p.sha).slice(0, MOST).map((p) => one(p.name, p.sha!, p.sure ? max.waitMs : max.maybeWaitMs)))) if ("dir" in r) found.copies.push(r); else found.missing.push(r);
    for (const p of seen) if (!p.sha && (p.sure || p.why !== "none" && p.why !== "failed")) found.missing.push({ name: p.name, why: p.why! });
    return found;
  }

  return {
    get,
    /** Copies nobody asked for in a week go, and all but the last used few. One that an answer may be reading stays. Each loses its
     *  name first: what is half deleted is never taken for a copy. */
    async tidy() {
      const all = copies(), newest = new Set<string>(), gone: string[] = [];
      for (const [i, c] of all.entries()) {
        const old = newest.has(c.name); newest.add(c.name);
        try {
          const idle = Date.now() - statSync(c.dir).mtimeMs; // as of now, not of the list
          if (idle <= IN_USE_MS || !(old || i >= max.kept || idle > UNUSED_MS)) continue;
          const away = join(root, `.old-${crypto.randomUUID()}`);
          renameSync(c.dir, away); gone.push(away);
        } catch {} // in use (Windows), or gone already
      }
      try { for (const f of readdirSync(root)) if (f.startsWith(".old-") || f.startsWith(".new-") && Date.now() - statSync(join(root, f)).mtimeMs > 3600_000) gone.push(join(root, f)); } catch {}
      for (const dir of new Set(gone)) await remove(dir);
    },
  };
}

const WHY: Record<Missing["why"], string> = {
  none: "no copy, GitHub has no public project of that name", short: "not looked up, as two short words are mostly just words. If they seem to mean the project on GitHub, ask for its address", own: "no copy, as it is not public or that could not be told; it was not looked up", large: "no copy, it is too large to be copied here",
  long: "no copy, it takes too long to download here", failed: "no copy, it could not be fetched just now", slow: "still being fetched: say that it can be read in a minute or two, when they ask again",
  maybe: "perhaps a public project, perhaps just words. If they mean the project: it is being fetched, and can be read in a minute or two, when they ask again",
};
/** What the model is told about them; "" when there is nothing to say. */
export function publicNote({ copies, missing }: PublicCode): string {
  return [
    ...copies.map((c) => `- ${c.name}: ${c.dir} (its default branch at ${c.sha.slice(0, 12)}, without history; a line of it is https://github.com/${c.name}/blob/${c.sha}/<path>#L<line>)`),
    ...missing.map((m) => `- ${m.name}: ${WHY[m.why]}`),
  ].join("\n");
}
