// What a run is told from memory/, its member's own memory and the journal. Every task used to carry all of it: 44,000
// characters before a word of the task, a quarter of them about projects the task had nothing to do with (2027-01-02). Now
//   - what holds for all work is in the fixed part (runner.ts `fixedPrompt`), the same for every task, so it stays cached,
//   - what is about one project comes with the tasks of that project (`taskPrompt`), or with all while a task names none,
//   - registers, logs and archives are named, not shown.
// A rule hidden from a task that needed it costs more than a few lines too many, so every doubt is settled by showing: an entry
// is about a project only when it starts with its name or stands under its heading, and says nothing of anything else; an
// example is left out only when nothing but its source comes after it. Whatever is left out is said, with the folder to read it in.
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { L, MEMORY_BUDGET, MEMORY_KEEP, MEMORY_LOGS, P, clipParts, isMemoryArchive, list, readDoc } from "./core";

/** Looked up when they are needed (a kill date is due, a reviewer is tried out, the judge rules on a card, who reads them
 *  all): named in a task's prompt, never shown. */
export const MEMORY_REGISTERS = new Set(["experiments.md", "review-evals.md", "rulings.md"]);
/** Who the owner is matters in every task, whichever project a line of it names. */
const FOR_ALL = new Set(["owner.md"]);

/** `words`: the text names the project. `starts`: it opens with the name. `loose`: its name is a word of any text, so a title that has it may mean something else. */
export type Project = { name: string; repos: string[]; words: RegExp; starts: RegExp; loose?: RegExp };
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cells = (row: string) => row.split("|").slice(1).map((c) => c.trim());

/** Names that are words of any text. Such a project goes by owner/name, by `name:` where a text opens, and in a task's title. */
const COMMON = new RegExp(`^(?:${["admin", "android", "api", "apps?", "assets", "backend", "blog", "bot", "build", "chat", "cli", "client", "common", "config", "core", "dashboard", "data", "demo", "deploy",
  "design", "desktop", "docs?", "documentation", "dotfiles", "editor", "engine", "examples?", "frontend", "home", "homepage", "infra", "infrastructure", "ios", "kit", "landing", "lib", "library", "linux", "macos", "main",
  "marketing", "media", "mobile", "monitor", "notes", "ops", "platform", "playground", "plugins?", "portal", "release", "research", "sandbox", "scripts?", "sdk", "search", "security", "server", "shared", "site", "studio",
  "support", "templates?", "terminal", "tests?", "themes?", "tools?", "ui", "utils", "web", "website", "windows", "worker",
  "主页", "首页", "官网", "网站", "网页", "博客", "文档", "设计", "工具", "脚本", "配置", "测试", "前端", "后端", "后台", "客户端", "服务端", "服务器", "应用", "手机端", "桌面端", "笔记", "插件", "主题", "运维", "发布", "市场", "数据"].join("|")})$`, "i");

/** The owner's projects: the rows of memory/projects.md that link to a repository on GitHub. Each goes by its name there and by
 *  its repositories' names. A row without a link names no project, so nothing is ever held back on its account. */
export function projects(text = existsSync(P("memory", "projects.md")) ? readFileSync(P("memory", "projects.md"), "utf8") : ""): Project[] {
  return text.split("\n").filter((l) => l.startsWith("|")).flatMap((l) => {
    const [name = "", where = ""] = cells(l);
    const repos = [...where.matchAll(/github\.com\/([\w.-]+\/[\w-]+(?:\.[\w-]+)*)/g)].map((m) => m[1]!.replace(/\.git$/, ""));
    if (!name || !repos.length) return [];
    // `nsh` is also written NSH, but `zeno` is a command where Zeno is the project: only an all-lowercase name goes by any case
    const word = (w: string) => w === w.toLowerCase() ? [...w].map((c) => /[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : escaped(c)).join("") : escaped(w);
    const any = (names: string[]) => `(?:${[...new Set(names)].map(word).join("|")})(?![\\w者人员家])`; // 贡献者 is a person, not 贡献
    const all = [name, ...repos.map((r) => r.split("/")[1]!)], common = all.filter((w) => COMMON.test(w) || w.length < (/^[\x20-\x7e]+$/.test(w) ? 3 : 2));
    const sure = any([...all.filter((w) => !common.includes(w)), ...repos]);
    return [{ name, repos, words: new RegExp(`(?<!\\w)${sure}`), starts: new RegExp(`^(?:${sure}${common.length ? `|${any(common)}\\s*[:：]` : ""})`),
      ...(common.length ? { loose: new RegExp(`(?<!\\w)${any(common)}`) } : {}) }];
  });
}
const named = (text: string, all: Project[]) => all.filter((p) => p.words.test(text)).map((p) => p.name);

/** Words of a rule that reaches past the project it names: "Harbor may merge by itself, all others ask". */
const WIDE = new RegExp(["(?<![排删移清去消解拆扣免开剔废])除(?:[^。；;\\n]*外|了|非)", "[之以]外", "全[体都]", "全部[^，。；;,\\n]{0,8}(?:项目|仓库|任务|情况)", "别处", "[这那此]类", "类似的?(?:项目|仓库|情况)", "公开仓库", "私有仓库", "新的?(?:项目|仓库)", "(?:项目|仓库)(?:里|中)?[都也均]", "任何", "任意", "所有", "每个", "每次", "每一", "各(?:个|项目|仓)", "其[他它余]", "等(?:项目|仓库)", "别的", "另外的", "不论", "无论", "凡是", "一律", "通用", "大家", "整个团队", "全队", "全员", "唯一", "只有",
  "\\b(?:all|any|anyone|anything|anywhere|apart|aside|both|but|each|else|elsewhere|every|everyone|everything|everywhere|except|excluding|only|others?|outside|rest|unless|whole team|unlike|whatever|whichever|general|common|similar|such|projects(?!\\.md)|repositories|repos|no (?:one|project|repo(?:sitory)?))\\b"].join("|"), "i");
/** What stands before the first word: list marks, emphasis, quotes, and a source or a date in brackets. */
const LEAD = /^(?:\s+|#+\s|[-*+•]\s|\(?\d+[.)]\s|[（(]?\d+[)）、．]|\*\*|__|[`「『“"'《【[]|[（(][^（）()\n]*(?:\d{4}-\d\d-\d\d|[A-Z]-\d+)[^（）()\n]*[)）]|[（(](?=[^（）()\n]*[)）]))/;
/** The projects a heading, a row or an entry is about, [] when it holds for all work or leaves a doubt: the one it starts with,
 *  and every other it names, wherever that is ("Harbor asks first. So does Tide's Log."). */
function owners(text: string, all: Project[]): string[] {
  let t = text;
  for (let m = t.match(LEAD); m?.[0]; m = t.match(LEAD)) t = t.slice(m[0].length);
  const first = all.filter((p) => p.starts.test(t));
  return !first.length || WIDE.test(t) ? [] : [...new Set([...first.map((p) => p.name), ...named(t, all)])];
}

/** owner/name, lowercase, of what a task has as its `repo`: that, a link to it, or a clone address. */
const repoName = (s: string) => s.trim().toLowerCase().replace(/^(?:[a-z+]+:\/\/)?(?:[\w-]+@)?(?:www\.)?github\.com[/:]/, "").replace(/[?#].*$/, "").split("/").slice(0, 2).join("/").replace(/\.git$/, "");

/** The projects a task is about, by its repository and its title; null, which shows everything, while neither says. Its text only
 *  adds to them: "as we did in Harbor" makes no task Harbor's. Everything is also for a repository that is not on the list, and a routine or the idle menu, which look at all the work there is. Its
 *  channels and pull requests do not count: the task's own last run wrote them, and may have touched one project out of many. */
export function taskProjects(meta: Record<string, string | undefined>, body = "", all = projects()): string[] | null {
  if (/^(?:approved:)?(?:idle|routine:|memory-budget|unservable)/.test(meta.source ?? "") || meta.kind === "menu") return null;
  const repos = (meta.repo ?? "").split(/[,\s]+/).filter(Boolean).map(repoName), title = meta.title ?? "";
  const mine = (p: Project) => p.repos.some((r) => repos.includes(r.toLowerCase()));
  if (repos.length && !all.some(mine)) return null;
  const sure = all.filter((p) => mine(p) || p.words.test(title) || p.starts.test(title));
  return sure.length ? all.filter((p) => sure.includes(p) || p.loose?.test(title) || p.words.test(body)).map((p) => p.name) : null;
}

const MARK = /^\s*(?:[-*+•]\s|\d+[.)]\s|\d+[、．）]|[（(]\d+[)）])/;
/** Where an example begins: the words open a sentence or a clause. 比例：, 先例： and 惯例： are words of a rule. */
const EXAMPLE = /(?<=[。！？；，、.!?;,:：\s]|^)(?:例|例子|例如)[:：]|(?<=[.!?;:]\s+|^\s*)(?:Examples?|For example):\s/;
const IDS = /[A-Z]{1,2}-[A-Z]?\d+|\d{4}-\d\d-\d\d|\d\d-\d\d|\bsession:[^\s,，、)）]+/g;
/** The source an entry ends with, `_(3 times, D-0101, 2026-12-30)_`. Brackets without a card, a date or a count may hold a condition. */
const SOURCE = /\s*_\((?=[^\n]*(?:[A-Z]-\d|\d{4}-\d\d-\d\d|\bweak\b|\btimes?\b|\bonce\b|次))(?:[^()\n]|\([^()\n]*\))*\)_\s*$/;
/** The same in plain brackets, when there is nothing in them but cards and dates. */
const PLAIN_SOURCE = /\s*[（(]([^（）()\n]*)[)）]\s*$/;
const onlySource = (s: string) => !s.replace(PLAIN_SOURCE, (m, inner: string) => /\d/.test(inner) && !inner.replace(IDS, "").replace(/[\s,，、;；至到和]|#\d+/g, "") ? "" : m).replace(/[\s」』”"'）)*_]/g, "");

/** An example that goes on to say what follows from it: "例：it hid the names, 所以 both are written out". */
const CONCLUDES = /所以|因此|[以今]后(?:都|要|不|必|先|一律)|必须|务必|不许|不准|不得|不要|应[该当]|禁止|\b(?:so|therefore|always|never|must|should|do not|don't|from now on)\b/i;
/** One line of an entry without its example, if that is its last sentence. What comes after the example, or follows from it,
 *  may be the rule itself: then all of it stays. */
function lineRule(line: string, more: boolean): string {
  const mark = line.match(MARK)?.[0] ?? "", source = line.match(SOURCE)?.[0] ?? "", text = line.slice(mark.length, line.length - source.length), at = text.search(EXAMPLE);
  const weak = /\bweak\b/.test(source) ? " (weak)" : "", whole = mark + text.trimEnd() + weak;
  if (at < 0 || !text.slice(0, at).trim()) return whole; // one that is nothing but an example stays as it is
  let rest = text.slice(at);
  if (CONCLUDES.test(rest)) return whole;
  while (EXAMPLE.exec(rest)?.index === 0) { // to the end of its sentence; a full stop in quotes or brackets ends none
    const plain = rest.replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"|（[^（）]*）|\([^()]*\)/g, (q) => "x".repeat(q.length)), end = plain.search(/[。！？]|[.!?](?=\s|$)/);
    if (end < 0 && more) return whole; // the sentence may go on in the next line
    rest = end < 0 ? "" : rest.slice(end + 1).trimStart();
  }
  return onlySource(rest) ? mark + text.slice(0, at).trimEnd() + weak : whole;
}
/** An entry without its examples and its source. One that was seen only once says so: it is a leaning, not a rule. */
export function ruleOf(entry: string): string {
  const lines = entry.split("\n");
  let code = false;
  return lines.map((l, i) => {
    if (code) { code = !CLOSES.test(l); return l; }
    if (opensCode(lines, i)) { code = true; return l; }
    const next = lines[i + 1];
    return l.startsWith("|") ? l : lineRule(l, !!next?.trim() && !MARK.test(next) && !opensCode(lines, i + 1) && !/^\s*_\(.*\)_\s*$/.test(next));
  }).filter((l) => l.trim()).join("\n");
}

const CLOSES = /^\s*(?:`{3,}|~{3,})\s*$/;
/** Whether a code block starts here: ```make``` on one line is none, nor is a fence that nobody closed. */
const opensCode = (lines: string[], i: number) => /^\s*(?:`{3,}[^`]*|~{3,}.*)$/.test(lines[i] ?? "") && lines.slice(i + 1).some((l) => CLOSES.test(l));
const HEADING = /^ {0,3}(?:#{1,6}\s|#{2,6}(?=[^#\s]))/;
/** Whether an item only says what comes below it is about: "1. Harbor：", "- **Harbor**", "1. Harbor". */
const isLabel = (item: string, all: Project[]) => {
  const t = item.replace(MARK, "").trim();
  return /^(?:\*\*[^*]+\*\*|__[^_]+__)$|[:：](?:\*\*|__)?$/.test(t) || !all.reduce((rest, p) => rest.replace(p.words, ""), t).replace(/[\s\p{P}]/gu, "");
};
/** `unsure`: it comes after a line that opens with a project's name and is no heading, or runs on in a way that may be another
 *  rule. `free`: it comes after such a line that speaks of all projects, so even a project's heading above does not hold it back. */
type Entry = { text: string; about: string[]; mark?: boolean; unsure?: boolean; free?: boolean; table?: "head" };
type Part = { heads: { level: number; text: string }[]; about: string[]; list: Entry[] };
/** A memory file as its entries (a list item with the lines under it, a table row, a paragraph, with the list it introduces)
 *  below their headings. An entry is about the projects it starts with, or those of a heading it stands under, however far up,
 *  until a heading in between speaks of all of them ("### All other repositories"). Only a heading is sure to hold for what is
 *  below it: after a paragraph such as "**Harbor**" or "Harbor may:" nobody can tell where that ends, so from there to the next heading all is shown,
 *  the name with it, and no rule is hidden nor a permission read without its project. The same after "**All other repositories**".
 *  The title of the file is left out, as the file's name stands above it, unless it names a project. */
function entries(text: string, all: Project[]): Part[] {
  const lines = text.trim().split("\n"), out: Part[] = [{ heads: [], about: [], list: [] }];
  const whose = (heads: Part["heads"]) => heads.reduce<string[]>((about, h) => (WIDE.test(h.text) ? [] : [...new Set([...about, ...owners(h.text, all)])]), []);
  if (/^# /.test(lines[0]!)) {
    const heads = [{ level: 1, text: lines.shift()! }];
    if (all.some((p) => p.words.test(heads[0]!.text)) || whose(heads).length) out[0] = { heads, about: whose(heads), list: [] };
  }
  // the entry that goes on; it introduces a list; an empty line came since; inside ```; after a line that names a project, or all of them, and is no heading
  let open: Entry | undefined, intro = false, blank = false, code = false, unsure = false, free = false;
  const start = (e: Entry) => { out.at(-1)!.list.push({ ...e, unsure, free }); return out.at(-1)!.list.at(-1)!; };
  for (const [i, line] of lines.entries()) {
    if (code || opensCode(lines, i)) { // a # or a | in here is no heading and no table
      if (!code && !open) open = start({ text: line, about: [] }); else open!.text += `\n${line}`;
      code = !code || !CLOSES.test(line); continue;
    }
    if (HEADING.test(line) && (line.startsWith("#") || !open || blank)) {
      const level = line.trimStart().match(/^#+/)![0].length, heads = [...out.at(-1)!.heads.filter((h) => h.level < level), { level, text: line }];
      out.push({ heads, about: whose(heads), list: [] }); open = undefined; intro = blank = unsure = free = false; continue;
    }
    if (!line.trim()) { blank = true; continue; }
    const row = line.startsWith("|"), mark = MARK.test(line), plain = !row && !mark;
    if (open && /^\s/.test(line)) { open.text += `\n${line}`; blank = false; continue; }
    // a paragraph, or an item that only names the project, and something after it
    if (open && (!open.mark || isLabel(open.text, all))) { if (WIDE.test(open.text)) free ||= !!out.at(-1)!.about.length; else if (owners(open.text, all).length) unsure = open.unsure = true; }
    if (open && plain && !blank) { // one paragraph; below a list item, it may as well be a rule of its own
      open.text += `\n${line}`; if (open.mark) open.unsure = true; else intro = /[:：]\**\s*$/.test(line); continue;
    }
    blank = false;
    if (row) {
      const head = /^\|[\s:|-]+\|?\s*$/.test(line) || /^\|[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "");
      start({ text: line, about: [], ...(head ? { table: "head" as const } : {}) }); open = undefined; intro = false; continue;
    }
    if (open && mark && intro) { open.text += `\n${line}`; continue; }
    open = start({ text: line, about: [], mark }); intro = plain && /[:：]\**\s*$/.test(line);
  }
  for (const s of out) for (const e of s.list) if (!e.table) {
    const rule = e.text.startsWith("|") ? cells(e.text).join("\n") : ruleOf(e.text);
    e.about = e.free || WIDE.test(rule) ? [] : [...new Set([...s.about, ...(e.unsure ? [] : owners(rule, all)), ...(s.about.length ? named(rule, all) : [])])];
  }
  return out;
}

/** The entries of a file that `show` takes, under their headings, and how many it left out for which project. */
export function pick(text: string, all: Project[], show: (about: string[]) => boolean, short = ruleOf): { text: string; left: number; about: string[] } {
  let left = 0, above: Part["heads"] = [];
  const about = new Set<string>(), out: string[] = [];
  for (const s of entries(text, all)) {
    const kept = s.list.filter((e) => { const yes = !!e.table || show(e.about); if (!yes) { left++; for (const p of e.about) about.add(p); } return yes; });
    if (!kept.some((e) => !e.table)) continue; // a heading or a table's head with nothing under it says nothing
    // with every heading it stands under: "may go out without asking" means something else without the project above it
    out.push([...s.heads.filter((h) => !above.includes(h)).map((h) => h.text), ...kept.map((e) => e.text.startsWith("|") ? e.text : short(e.text))].join("\n"));
    above = s.heads;
  }
  return { text: out.join("\n\n"), left, about: [...about] };
}

const OPEN_CARD = /待选|待定|待答|等老板|等你|\b(?:waiting|waits|open|pending|undecided)\b/i;
/** A note that still lists a card as open after the owner answered it sent agents to ask again. The card's file knows better. */
export function markAnswered(text: string): string {
  const answer = (id: string) => { const f = P("decisions", "closed", `${id}.md`); return existsSync(f) ? readDoc(f).meta.answer : undefined; };
  return text.replace(/[^。；;\n]+/g, (part) => !OPEN_CARD.test(part) ? part : part.replace(/\b[DP]-[A-Z]?\d{4,}\b/g, (id) => {
    const said = answer(id);
    return said ? `${id}${L(` (answered since: ${said.slice(0, 60)})`, `（已经答过：${said.slice(0, 60)}）`)}` : id;
  }));
}

/** memory/ as prompts take it: the files that are read, and those only named. */
function memoryFiles(): { shown: { name: string; text: string }[]; only: string[] } {
  const all = list(P("memory")).map((p) => ({ name: basename(p), path: p })), only = (n: string) => MEMORY_LOGS.has(n) || MEMORY_REGISTERS.has(n) || isMemoryArchive(n);
  return { shown: all.filter((f) => !only(f.name)).map((f) => ({ name: f.name, text: readFileSync(f.path, "utf8") })), only: all.filter((f) => only(f.name)).map((f) => f.name) };
}
const last = (name: string) => MEMORY_KEEP.indexOf(name); // what goes last is cut last (core.ts MEMORY_KEEP)
const parts = (files: { name: string; text: string }[]) => files.filter((f) => f.text).map((f) => ({ name: f.name, text: `### ${f.name}\n${markAnswered(f.text)}` })).sort((a, b) => last(a.name) - last(b.name));

/** What memory/ holds for all work. Nothing here depends on the task. `budget` is what all of memory/ had before, here and in
 *  `projectMemory`: each shows a part of the same files in the same order, so neither cuts what that window showed. */
export function generalMemory(budget = MEMORY_BUDGET): string {
  const all = projects(), { shown, only } = memoryFiles(), dir = P("memory");
  const files = shown.map((f) => ({ name: f.name, ...pick(f.text, all, (about) => !about.length || FOR_ALL.has(f.name)) }));
  if (!shown.length && !only.length) return "";
  const note = `[Rules only: their examples and sources are in the files${files.some((f) => f.left) ? ", and what is about one project comes with the task" : ""}.${only.length ? ` Open when the work is about them: ${only.join(", ")}.` : ""} All in ${dir}]`;
  return `${note}\n${clipParts(parts(files), budget, MEMORY_KEEP, dir)}`;
}

/** What memory/ holds about the projects of this task (`taskProjects`), "" when there is nothing of the kind; null gets what there is on all. */
export function projectMemory(mine: string[] | null, budget = MEMORY_BUDGET): string {
  const all = projects(), dir = P("memory"), others: string[] = [];
  const files = memoryFiles().shown.filter((f) => !FOR_ALL.has(f.name)).map((f) => {
    const got = pick(f.text, all, (about) => about.length > 0 && (!mine || about.some((p) => mine.includes(p))));
    const away = mine ? pick(f.text, all, (about) => !about.length || about.some((p) => mine.includes(p))) : null; // what is general is in the fixed part
    if (away?.left) others.push(`${f.name} ${away.left} (${away.about.filter((p) => !mine!.includes(p)).join(", ")})`);
    return { name: f.name, text: got.text };
  }).filter((f) => f.text);
  if (!files.length && !others.length) return "";
  return `# What the team knows about ${mine ? mine.join(", ") : "the owner's projects"}
${others.length ? `[Entries about other projects only, not shown: ${others.join("; ")}. Read them in ${dir} before you work on one of those]\n` : ""}${clipParts(parts(files), budget, MEMORY_KEEP, dir)}`;
}

/** Whether a line of the journal is of use to a task about `mine`: it names one of them, or no project. */
export function bearsOn(mine: string[] | null, all = projects()): (text: string) => boolean {
  return (text) => { if (!mine) return true; const about = named(text, all); return !about.length || about.some((p) => mine.includes(p)); };
}

/** The member's own memory for a task about `mine`: whole entries, without those about other projects only. */
export function ownMemory(agent: string, mine: string[] | null, tail = 8000): string {
  const f = P("agents", agent, "memory.md");
  if (!existsSync(f)) return "";
  const got = pick(readFileSync(f, "utf8"), projects(), (about) => !mine || !about.length || about.some((p) => mine.includes(p)), (e) => e);
  const cut = got.text.length > tail ? `[… the first ${got.text.length - tail} of ${got.text.length} characters are cut; read ${f} for them]\n` : "";
  return `${got.left ? `[${got.left} lessons about other projects (${got.about.filter((p) => !mine!.includes(p)).join(", ")}) are not shown; read ${f} before you work on one of those]\n` : ""}${cut}${got.text.slice(-tail)}`;
}
