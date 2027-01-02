// What a run is told from memory/, its member's own memory and the journal. Every task used to carry all of it: 44,000
// characters before a word of the task, a quarter of them about projects the task had nothing to do with (2027-01-02). Now
//   - what holds for all work is in the fixed part (runner.ts `fixedPrompt`), the same for every task, so it stays cached,
//   - what is about one project comes with the tasks of that project (`taskPrompt`), or with all while a task names none,
//   - registers, logs and archives are named, not shown, and so is whatever does not fit.
// An entry shows its rule. Its examples and sources stay in the file: whoever writes an entry puts the rule first, and names
// a project in the first sentence only when the rule is for that project (sessions.ts LEARN_PROMPT says so).
// Whatever is left out is said where it is left out, with the folder to read it in.
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { channels } from "./channels";
import { L, MEMORY_KEEP, MEMORY_LOGS, P, clipParts, isMemoryArchive, list, readDoc } from "./core";

/** Looked up when they are needed (a kill date is due, a reviewer is tried out, the judge rules on a card, who reads them
 *  all): named in a task's prompt, never shown. */
export const MEMORY_REGISTERS = new Set(["experiments.md", "review-evals.md", "rulings.md"]);
/** Who the owner is matters in every task, whichever project a line of it names. */
const FOR_ALL = new Set(["owner.md"]);
/** Caps, in characters, for what one prompt shows of memory/: what holds for all work, and what is about the task's project.
 *  Together under the 28000 that all of it had. Rules alone take 5000 and 1500 on a hub with 24,000 characters in memory/, so
 *  this only guards against a runaway file: a cap just past the size cut rules from every prompt before (core.ts MEMORY_BUDGET). */
export const GENERAL_BUDGET = 14000, PROJECT_BUDGET = 8000;

export type Project = { name: string; repos: string[]; words: RegExp };
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const cells = (row: string) => row.split("|").slice(1).map((c) => c.trim());

/** Repository names that are words of any text: such a project goes by owner/name and by what the owner calls it. */
const COMMON = /^(?:api|apps?|backend|blog|cli|client|config|core|desktop|docs?|dotfiles|frontend|infra|mobile|notes|scripts?|server|site|tests?|tools?|ui|web|website)$/i;

/** The owner's projects: the rows of memory/projects.md that link to a repository on GitHub. Each goes by its name there and by
 *  its repositories' names. A row without a link names no project, so nothing is ever held back on its account. */
export function projects(text = existsSync(P("memory", "projects.md")) ? readFileSync(P("memory", "projects.md"), "utf8") : ""): Project[] {
  return text.split("\n").filter((l) => l.startsWith("|")).flatMap((l) => {
    const [name = "", where = ""] = cells(l);
    const repos = [...where.matchAll(/github\.com\/([\w.-]+\/[\w-]+(?:\.[\w-]+)*)/g)].map((m) => m[1]!.replace(/\.git$/, ""));
    if (!name || !repos.length) return [];
    // `nsh` is also written NSH, but `zeno` is a command where Zeno is the project: only an all-lowercase name goes by any case
    const word = (w: string) => w === w.toLowerCase() ? [...w].map((c) => /[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : escaped(c)).join("") : escaped(w);
    const names = [name, ...repos.map((r) => r.split("/")[1]!)].filter((w) => !COMMON.test(w) && w.length > (/^[\x20-\x7e]+$/.test(w) ? 2 : 1));
    return [{ name, repos, words: new RegExp(`(?<!\\w)(?:${[...new Set([...names, ...repos])].map(word).join("|")})(?!\\w)`) }];
  });
}
const named = (text: string, all: Project[]) => all.filter((p) => p.words.test(text)).map((p) => p.name);

/** The projects a task is about, by its repository, pull requests, channels and title; null while none of them says. */
export function taskProjects(meta: Record<string, string | undefined>, all = projects()): string[] | null {
  const repos = [meta.repo, ...(meta.prs ?? "").split(",").map((r) => r.split("#")[0])].map((r) => r?.trim().toLowerCase()).filter(Boolean);
  const rooms = (meta.channels ?? "").split(",").filter(Boolean), names = channels().filter((c) => rooms.includes(c.slug)).map((c) => plain(c.name));
  const about = all.filter((p) => p.repos.some((r) => repos.includes(r.toLowerCase()))
    || [p.name, ...p.repos.map((r) => r.split("/")[1]!)].some((n) => names.includes(plain(n))) || p.words.test(meta.title ?? ""));
  return about.length ? about.map((p) => p.name) : null;
}

const EXAMPLE = /\s*(?:例：|例子：|例如：|\b(?:Example|Examples|For example):\s)/, SOURCE = /\s*_\((?:[^()]|\([^()]*\))*\)_\s*$/;
/** An entry without its examples and its source. One that was seen only once says so: it is a leaning, not a rule. */
export function ruleOf(entry: string): string {
  const source = entry.match(SOURCE)?.[0] ?? "", whole = entry.slice(0, entry.length - source.length), at = whole.search(EXAMPLE);
  const rule = at > 8 ? whole.slice(0, at) : whole; // one that is nothing but an example stays as it is
  return rule.trimEnd() + (/\bweak\b/.test(source) ? " (weak)" : "");
}

/** What the first sentence says decides whom an entry is for: further down, a project is an example of a rule for all. */
const opening = (entry: string) => ruleOf(entry).replace(/^(?:[-*]|\d+\.) /, "").split(/[。！？\n]|[.!?](?=\s)/)[0]!;

type Entry = { text: string; about: string[]; table?: "head" };
/** A memory file as its entries (a list item with the lines under it, a table row, a paragraph) below their headings. An entry
 *  is about the projects its first sentence names, or its heading; a table row goes by its first cell. The title of the file is
 *  left out, as its name stands above it. */
function entries(text: string, all: Project[]): { heads: string[]; list: Entry[] }[] {
  const out: { heads: string[]; about: string[]; list: Entry[] }[] = [{ heads: [], about: [], list: [] }];
  let open = false; // whether a further line belongs to the entry above
  const lines = text.trim().replace(/^# .*\n?/, "").split("\n");
  for (const [i, line] of lines.entries()) {
    const here = out.at(-1)!;
    if (/^#+ /.test(line)) { open = false; if (here.list.length || !here.heads.length) out.push({ heads: [line], about: named(line, all), list: [] }); else { here.heads.push(line); here.about = named(line, all); } continue; }
    if (!line.trim()) { open = false; continue; }
    if (line.startsWith("|")) {
      const head = /^\|[\s:|-]+\|?\s*$/.test(line) || /^\|[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "");
      here.list.push({ text: line, about: [], ...(head ? { table: "head" as const } : {}) }); open = false; continue;
    }
    if (open && !/^(?:[-*]|\d+\.) /.test(line)) here.list.at(-1)!.text += `\n${line}`;
    else { here.list.push({ text: line, about: [] }); open = true; }
  }
  for (const s of out) for (const e of s.list) if (!e.table) e.about = [...new Set([...s.about, ...named(e.text.startsWith("|") ? cells(e.text)[0]! : opening(e.text), all)])];
  return out;
}

/** The entries of a file that `show` takes, under their headings, and how many it left out for which project. */
export function pick(text: string, all: Project[], show: (about: string[]) => boolean, short = ruleOf): { text: string; left: number; about: string[] } {
  let left = 0;
  const about = new Set<string>(), out: string[] = [];
  for (const s of entries(text, all)) {
    const kept = s.list.filter((e) => { const yes = !!e.table || show(e.about); if (!yes) { left++; for (const p of e.about) about.add(p); } return yes; });
    if (!kept.some((e) => !e.table)) continue; // a heading or a table's head with nothing under it says nothing
    out.push([...s.heads, ...kept.map((e) => e.text.startsWith("|") ? e.text : short(e.text))].join("\n"));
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

/** What memory/ holds for all work. Nothing here depends on the task. */
export function generalMemory(): string {
  const all = projects(), { shown, only } = memoryFiles(), dir = P("memory");
  const files = shown.map((f) => ({ name: f.name, ...pick(f.text, all, (about) => !about.length || FOR_ALL.has(f.name)) }));
  if (!shown.length && !only.length) return "";
  const note = `[Rules only: their examples and sources are in the files${files.some((f) => f.left) ? ", and what is about one project comes with the task" : ""}.${only.length ? ` Open when the work is about them: ${only.join(", ")}.` : ""} All in ${dir}]`;
  return `${note}\n${clipParts(parts(files), GENERAL_BUDGET, MEMORY_KEEP, dir)}`;
}

/** What memory/ holds about the projects of this task, "" when there is nothing of the kind. A task that names none gets what there is on all. */
export function projectMemory(meta: Record<string, string | undefined>): string {
  const all = projects(), mine = taskProjects(meta, all), dir = P("memory"), others: string[] = [];
  const files = memoryFiles().shown.filter((f) => !FOR_ALL.has(f.name)).map((f) => {
    const got = pick(f.text, all, (about) => about.length > 0 && (!mine || about.some((p) => mine.includes(p))));
    const away = mine ? pick(f.text, all, (about) => !about.length || about.some((p) => mine.includes(p))) : null; // what is general is in the fixed part
    if (away?.left) others.push(`${f.name} ${away.left} (${away.about.filter((p) => !mine!.includes(p)).join(", ")})`);
    return { name: f.name, text: got.text };
  }).filter((f) => f.text);
  if (!files.length && !others.length) return "";
  return `# What the team knows about ${mine ? mine.join(", ") : "the owner's projects"}
${others.length ? `[Entries about other projects only, not shown: ${others.join("; ")}. Read them in ${dir} before you work on one of those]\n` : ""}${clipParts(parts(files), PROJECT_BUDGET, MEMORY_KEEP, dir)}`;
}

/** Whether a note from elsewhere (a lesson, a journal line) is of use to the task: it names its project, or none. */
export function bearsOn(meta: Record<string, string | undefined>, all = projects()): (text: string) => boolean {
  const mine = taskProjects(meta, all);
  return (text) => { if (!mine) return true; const about = named(text, all); return !about.length || about.some((p) => mine.includes(p)); };
}

/** The member's own memory for this task: whole entries, without those about other projects only. */
export function ownMemory(agent: string, meta: Record<string, string | undefined>, tail = 8000): string {
  const f = P("agents", agent, "memory.md"), all = projects(), mine = taskProjects(meta, all);
  if (!existsSync(f)) return "";
  const got = pick(readFileSync(f, "utf8"), all, (about) => !mine || !about.length || about.some((p) => mine.includes(p)), (e) => e);
  const cut = got.text.length > tail ? `[… the first ${got.text.length - tail} of ${got.text.length} characters are cut; read ${f} for them]\n` : "";
  return `${got.left ? `[${got.left} lessons about other projects (${got.about.filter((p) => !mine!.includes(p)).join(", ")}) are not shown; read ${f} before you work on one of those]\n` : ""}${cut}${got.text.slice(-tail)}`;
}
