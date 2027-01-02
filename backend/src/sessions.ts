// Learn the CEO: extract the owner's own words from local Claude Code / Codex session history
// (instructions, corrections, vetoes, trade-offs, taste) into a redacted digest that an agent distills
// into memory/taste.md + principles. Raw transcripts never leave this machine; only the distilled
// principles are synced to the shared data.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { type Cfg, L, P, list, readDoc, HOME_DIR } from "./core";
import { feed } from "./server";

/** Owner's interactions inside zeno since `since`: chat instructions + decisions (incl. overrides of the judge). */
function hubInteractions(since: string): string {
  const out: string[] = [];
  for (const e of feed(since, 2000)) if (e.kind === "owner") out.push(`- [${e.ts.slice(0, 16)} hub-chat${e.ref ? " ↳" + e.ref : ""}] ${redact(e.text)}`);
  for (const p of list(P("decisions", "closed"))) {
    const m = readDoc(p).meta;
    if (!m.answered || m.answered < since || !/^owner/.test(m.answered_by ?? "")) continue;
    const shadow = m.shadow_verdict ? ` · judge would have: ${m.shadow_verdict} "${m.shadow_answer ?? ""}"` : "";
    const over = m.overridden_judge ? ` · OVERRODE judge's "${m.overridden_judge}"` : "";
    out.push(`- [${m.answered.slice(0, 16)} hub-decision ${m.id} · ${m.agent ?? m.kind}] Q: ${redact(m.question ?? "")} · options: ${redact(m.options ?? m.items ?? "")} · recommended: ${m.recommendation ?? "-"} → owner: **${redact(m.answer ?? "")}**${shadow}${over}`);
  }
  for (const p of list(P("tasks", "rejected"), /^T-.*\.md$/)) {
    const { meta: m, body } = readDoc(p);
    if ((m.created ?? "") < since) continue;
    // the folder also holds what the system put aside (`superseded:…`) and the sub-tasks that went with a cancelled one: no answer of the owner
    if (/^rejected:P-/.test(m.approval ?? "")) out.push(`- [hub-rejected] owner declined proposed task: ${redact(m.title ?? "")} (${m.agent})`);
    else if (m.cancelled && !/^Parent \S+ was cancelled\.$/m.test(body.split("\n## Cancelled ").pop()!)) out.push(`- [hub-cancelled] owner cancelled task: ${redact(m.title ?? "")} (${m.agent})`);
  }
  return out.join("\n");
}

const STATE = join(HOME_DIR, "learn", "state.json");
const OUT = join(HOME_DIR, "learn");

type Turn = { ts: string; project: string; tool: "claude" | "codex"; text: string; prev?: string };

// ---------------------------------------------------------------- redaction
const SECRET = [
  /\b(sk-(?:ant|proj|live|test)?-?[\w-]{16,})/g, /\b(gh[pousr]_[A-Za-z0-9]{20,})/g, /\b(xox[abpr]-[\w-]{10,})/g,
  /\b(github_pat_\w{20,})/g, /\b(glpat-[\w-]{15,})/g, /\b(npm_[A-Za-z0-9]{30,})/g, /\b(hf_[A-Za-z0-9]{25,})/g, /\b([rs]k_(?:live|test)_\w{10,})/g,
  /\b(AIza[\w-]{30,})/g, /\b(AQ\.[\w.-]{20,})/g, /\b(ya29\.[\w.-]{20,})/g, /\b(GOCSPX-[\w-]{15,})/g, // Google: API keys (old and new format), OAuth
  /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g, /\b(eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bBearer\s+[\w.~+\/-]{16,}=*/g, /\b[a-z][a-z0-9+.-]*:\/\/[^\s:\/@]+:[^\s\/@]+@/gi,
  /((?:password|passwd|secret|token|api[_-]?key|access[_-]?key)["']?\s*[:=：]\s*)(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\S+)/gi, /\b[0-9a-f]{32,}\b/gi,
];
// Secrets called by their name. English names with a colon are in SECRET already; one that is part of a longer word or file name
// ("password-reset", "password.spec.ts", "tokens") is no name.
const NAME = /密码|密碼|口令|暗号|暗號|[密秘私][钥鑰]|令牌|验证码|驗證碼|(?:passwords?|passwd|secret|token|(?:api|access|private)[ _-]?key)(?![\w-]|\.\w)/gi;
/** Made up or typed by people, so a plain word or a few digits are one too. A token or key has to look random: "token 是 12000" is
 *  a count, "密钥：GitHub Actions 里的" a place. */
const PASSWORD = /[码碼]|口令|暗[号號]|passw/i;
/** What links a name to its value: a colon ("密码：", "密码（家里）：", "密码给你："), a word ("密码现在是", "password is"), or nothing. */
const LINK = /^(?:(?:[（(][^（()）\n]{1,12}[）)]|发?给你|发你|在这里?|如下)?[ \t\u3000]*(?<colon>[:=：])|(?<by>(?:现在|現在|已经|一直|应该|應該|[还還都就改换換设設])*[是为為成])[ \t\u3000]*(?<then>[:：])?|(?<use>用)|(?<en>is)(?=\s)|(?<open>[（(]))?/iu;
const QUOTES: Record<string, string> = { '"': '"', "'": "'", "`": "`", "“": "”", "‘": "’", "「": "」", "『": "』" };
/** Not the secret itself: where it is kept, an empty value, how it is encoded, the tool or standard that is meant. */
const NOT_SECRET = /^(?:https?:\/\/|[~.]{0,2}\/\w|\$|\[REDACTED|(?:null|none|nil|undefined|true|false|empty|string|required|optional|here|not|[bs]crypt|passkey|1password|oauth\d?|sso|t?otp|rfc[- ]?\d+)\b|(?:hmac|id)[-_]|v?\d+\.\d+\.\d+|(?:base|sha|md|aes|rsa|ed|hs|rs|es|utf|argon|pbkdf|v)-?\d+(?:id|[-_][\w-]+)?$)/i;
/** After digits: a count or a year, not a code. */
const UNIT = /^\s*(?:[位个個年天次条條字秒人元块塊遍件种種倍页頁行万萬%％]|月(?![底初末内內])|日(?![前内內])|分钟|分鐘|小时|小時|bits?\b|bytes?\b)/i;
/** What goes on after a plain word: then it is part of a sentence ("密码是 GitHub 的"), unless it only ends it ("letmein 了"). */
const GOES_ON = /^[ \t\u3000]*(?![了哦喔啊呀啦哈])[\p{L}\p{N}]/u;

const isMixed = (v: string) => /\d/.test(v) && /[a-z]/i.test(v);
/** Letters and digits mixed in a run of `n` characters, or in two groups of four: "Zx9kQw7L", "X7K9-2MQ4", not "claude-opus-5". */
const looksRandom = (v: string, n: number) => {
  const runs = v.split(/[-._/:,+~]/).filter(isMixed);
  return runs.some((r) => r.length >= n) || runs.filter((r) => r.length >= 4).length > 1;
};

/** Whether `v`, found after the name of a secret, is that secret and not the rest of a sentence ("密码是什么"). */
function isSecret(name: string, link: Record<string, string | undefined>, v: string, quoted: boolean, rest: string): boolean {
  if (v.length < 4 || NOT_SECRET.test(v)) return false;
  const password = PASSWORD.test(name), colon = !!(link.colon || link.then), said = colon || !!link.by;
  if (/\p{Script=Han}/u.test(v)) { // a pass phrase; after the other names it says what the key is for or where it is made
    if (v.length > 12 || /[怎哪什没沒不]|至少/.test(v)) return false;
    return quoted ? /[密口暗][码碼令号號]/.test(name) && (colon || /^[^改换換设設]*[是为為]$/.test(link.by ?? "")) : colon && /口令|暗/.test(name) && /^\s*(?:$|[，。！；,.!;\n])/.test(rest);
  }
  if (link.use) return v.split(/[-._/:,+~]/).some((r) => r.length >= 6 && isMixed(r)); // "密码用 1Password 管理" names a tool
  if (/^[\d.,:/~-]+$/.test(v)) {
    const digits = v.replace(/\D/g, "").length, count = UNIT.test(rest) || v.includes(",");
    if (digits < 4 || (!(password && said) && /^\d{4}([-/.])\d\d?\1\d\d?$/.test(v))) return false; // a date
    return password ? (said && digits >= 6) || (!count && (said || digits === v.length)) : colon && digits >= 6 && !count;
  }
  if (!password) return looksRandom(v, colon || (said && quoted) ? 6 : 8) || (colon && /^[a-z]{16,}$/i.test(v) && !/^[A-Z]?[a-z]{2,}([A-Z][a-z]{2,})+$/.test(v));
  if (colon) return true;
  if (isMixed(v)) return said ? v.length >= 6 : looksRandom(v, link.en || link.open ? 6 : 8) || /[a-z]{3}[-_.@#]?\d{4}/i.test(v);
  return said && (quoted || !GOES_ON.test(rest));
}

/** Drop the value of every secret that is called by its name, and keep the name. It is judged by its first 200 characters, so a
 *  long text full of names stays fast; one that is longer goes whole. */
function redactNamed(s: string): string {
  const skip = (i: number, what: RegExp) => { while (i < s.length && what.test(s[i])) i++; return i; };
  let out = "", at = 0;
  NAME.lastIndex = 0;
  for (let m; (m = NAME.exec(s));) {
    const from = m.index + m[0].length, after = skip(skip(from, /["'`”’」』*]/), /[ \t\u3000]/);
    const found = s.slice(after, after + 40).match(LINK)!, link = found.groups ?? {};
    let to = skip(after + found[0].length, link.colon || link.by ? /\s/ : /[ \t\u3000]/);
    const close = QUOTES[s[to]], near = s.slice(to + 1, to + 201), line = near.split("\n", 1)[0];
    let quoted = false, v = "", end = to;
    if (close && (line.includes(close) || line.length === 200)) { // closed, or too long to tell
      quoted = true;
      v = line.split(close, 1)[0];
      end = to + 1 + v.length + (line.includes(close) ? 1 : 0);
    } else {
      if (close) to++; // its other half is missing
      v = s.slice(to, to + 200).match(/^(?:[!-~]+|\p{Script=Han}{4,12})/u)?.[0] ?? "";
      end = to + v.length;
    }
    const whole = quoted ? line.includes(close) : v.length < 200;
    if (!quoted) { let n = v.length; while (n && `.,;!?)]}"'\``.includes(v[n - 1])) n--; v = v.slice(0, n); }
    // names of two things on a screen: "把「口令」改成「访问密码」"
    if (quoted && !link.colon && !isMixed(v) && /["'`“‘「『]/.test(s[m.index - 1] ?? "") && /["'`”’」』]/.test(s[from] ?? "")) continue;
    if (!isSecret(m[0], link, v, quoted, s.slice(end, end + 20))) continue;
    if (!whole) {
      while (end < s.length && (quoted ? s[end] !== close && s[end] !== "\n" : /[!-~]/.test(s[end]))) end++;
      if (quoted && s[end] === close) end++;
    }
    out += `${s.slice(at, to)}[REDACTED]`;
    NAME.lastIndex = at = end;
  }
  return out + s.slice(at);
}

export function redact(s: string): string {
  let out = s.replace(/[\w.+-]{2000,}/g, "[REDACTED]"); // not prose, and the email and URL patterns go quadratic on it
  out = out.replace(/(\bhttps?:\/\/(?:[\w.-]+|\[[\da-f:.]+\])(?::\d+)?\/login\?)([^\s"'`<>()[\]#*]+)/gi,
    (_url, endpoint, query) => endpoint + query.replace(/(^|&)(cli=)[^&]+?(?=&|[.,;:!?]{0,3}$)/gi, "$1$2[REDACTED]"));
  for (const re of SECRET) out = out.replace(re, (_m, g1) => (typeof g1 === "string" && /[:=：]\s*$/.test(g1) ? `${g1}[REDACTED]` : "[REDACTED]"));
  return redactNamed(out).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]");
}

// ---------------------------------------------------------------- filters
const FLEET_PROMPT = /^You are (?:\*\*[^*]+\*\*, )?a permanent member|You are the owner's JUDGE|^\[SYSTEM NOTIFICATION|^You place tasks for an AI agent fleet|^You are the Zeno MEDIC/;
const INJECTED = /^(<environment_context>|<user_instructions>|# AGENTS\.md|<permissions instructions>|<local-command|<command-name>|<command-message>|<task-notification>|<bash-|<agent-message|Caveat:|\[Request interrupted|This session is being continued|<artifact-content-authored-by-others|<turn_aborted>|<external_codex_apps_open_page|The following is the Codex agent history)/;

function clean(text: string): string {
  return text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .replace(/<in-app-browser-context[\s\S]*?<\/in-app-browser-context>/g, "")
    .replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, "[pasted]")
    .replace(/^\s*# Files mentioned by the user:[\s\S]*?^## My request[^\n]*\n/m, "") // Codex attachment header: local paths, not the owner's words
    .replace(/```[\s\S]{600,}?```/g, "[long code block]")
    .trim();
}

export function ownerText(raw: string): string | null {
  if (!raw || FLEET_PROMPT.test(raw) || INJECTED.test(raw.trim())) return null;
  const t = redact(clean(raw)); // before truncating: a cut secret no longer matches its pattern
  if (t.length < 4 || /^\[pasted\]$/.test(t) || /^\[Image #\d+\]$/.test(t)) return null;
  return t.length > 1500 ? t.slice(0, 1500) + " …" : t;
}

// ---------------------------------------------------------------- readers
export function readClaude(file: string, project: string): Turn[] {
  const out: Turn[] = [];
  let lastAssistant = "";
  let fleet = false;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    let l: any; try { l = JSON.parse(line); } catch { continue; }
    if (l.type === "assistant") {
      const c = l.message?.content;
      const txt = Array.isArray(c) ? c.filter((x: any) => x.type === "text").map((x: any) => x.text).join(" ") : String(c ?? "");
      if (txt) lastAssistant = txt;
      continue;
    }
    if (l.type !== "user" || l.isMeta || l.isSidechain) continue;
    const c = l.message?.content;
    const raw = typeof c === "string" ? c : Array.isArray(c) ? c.filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n") : "";
    if (FLEET_PROMPT.test(raw)) { fleet = true; break; } // whole session is a fleet agent run
    const t = ownerText(raw);
    if (t) out.push({ ts: l.timestamp ?? "", project, tool: "claude", text: t, prev: redact(lastAssistant).slice(-400) });
  }
  return fleet ? [] : out;
}

export function readCodex(file: string): Turn[] {
  const out: Turn[] = [];
  let project = "codex", lastAssistant = "";
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    let l: any; try { l = JSON.parse(line); } catch { continue; }
    const p = l.payload ?? {};
    if (l.type === "session_meta" && p.cwd) project = basename(p.cwd);
    if (l.type === "turn_context" && p.cwd) project = basename(p.cwd);
    if (l.type !== "response_item" || p.type !== "message") continue;
    const txt = (p.content ?? []).map((x: any) => x.text ?? "").join("\n");
    if (p.role === "assistant") { lastAssistant = txt; continue; }
    if (p.role !== "user") continue;
    if (FLEET_PROMPT.test(txt)) return [];
    const t = ownerText(txt);
    if (t) out.push({ ts: l.timestamp ?? "", project, tool: "codex", text: t, prev: redact(lastAssistant).slice(-400) });
  }
  return out;
}

function walk(dir: string, re: RegExp, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, re, acc); else if (re.test(e.name)) acc.push(p);
  }
  return acc;
}

/** Incrementally collect owner turns since the last run; writes a redacted digest file and returns its path. */
export function collect(cfg: Cfg, opts: { full?: boolean; maxChars?: number } = {}): { file: string | null; turns: number; sessions: number } {
  mkdirSync(OUT, { recursive: true });
  const state: Record<string, any> = !opts.full && existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
  const roots = cfg.learn ?? {};
  const claudeDir = (roots.claude_dir ?? join(homedir(), ".claude", "projects")).replace(/^~/, homedir());
  const codexDir = (roots.codex_dir ?? join(homedir(), ".codex", "sessions")).replace(/^~/, homedir());
  const files = [...walk(claudeDir, /\.jsonl$/).map((f) => ["claude", f] as const), ...walk(codexDir, /\.jsonl$/).map((f) => ["codex", f] as const)];
  const turns: Turn[] = [];
  let sessions = 0;
  for (const [tool, f] of files) {
    const m = statSync(f).mtimeMs;
    const seen = typeof state[f] === "number" ? state[f] : 0;
    if (seen >= m) continue;
    if (Date.now() - m < 10 * 60_000) continue; // skip live sessions
    const project = tool === "claude" ? basename(join(f, "..")).replace(/^-(home|Users)-[^-]+-/, "").replace(/^work-/, "").replace(/--claude-worktrees-.*$/, "") : "";
    // Anything appended (compaction, attachments) bumps mtime; only turns written after the last read are new.
    const t = (tool === "claude" ? readClaude(f, project) : readCodex(f)).filter((x) => !seen || Date.parse(x.ts) > seen);
    state[f] = m;
    if (t.length) { sessions++; turns.push(...t); }
  }
  const hubSince = opts.full ? "" : (state.__hub_since as unknown as string) ?? "";
  const hub = existsSync(P("decisions")) ? hubInteractions(hubSince) : "";
  (state as any).__hub_since = new Date().toISOString();
  writeFileSync(STATE, JSON.stringify(state));
  if (!turns.length && !hub) return { file: null, turns: 0, sessions };
  turns.sort((a, b) => a.ts.localeCompare(b.ts));
  const max = opts.maxChars ?? cfg.learn?.max_digest_chars ?? 400_000;
  const byProject = new Map<string, Turn[]>();
  for (const t of turns) byProject.set(t.project, [...(byProject.get(t.project) ?? []), t]);
  let body = "";
  for (const [proj, ts] of byProject) {
    body += `\n\n## ${proj}\n`;
    for (const t of ts) {
      const ctx = t.prev ? `  ↳ (after AI said: ${t.prev.replace(/\s+/g, " ").slice(0, 220)})\n` : "";
      body += `\n- [${t.ts.slice(0, 16)} ${t.tool}] ${t.text.replace(/\n/g, "\n  ")}\n${ctx}`;
    }
  }
  if (body.length > max) body = body.slice(-max); // keep the most recent
  const file = join(OUT, `digest-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.md`);
  const hubPart = hub ? `\n\n## Zeno (decisions & chat — how the owner judges the fleet's questions)\n${hub}\n` : "";
  writeFileSync(file, `# Owner's own words from ${sessions} sessions (${turns.length} turns, redacted)\n${hubPart}${body}\n`, { mode: 0o600 });
  return { file, turns: turns.length, sessions };
}

export const LEARN_PROMPT = (digest: string) => `Learn the CEO. Read the redacted digest of the owner's own messages to AI coding agents at:
${digest}
(local to this machine; never copy raw text or the file into the hub repo, never quote anything that looks like a secret or a private person's data).

Distill durable, actionable knowledge — how the owner works, judges and decides — and update the hub's memory:
1. memory/taste.md — the owner's taste as concrete rules with an example each: UI/UX/visual ("too slow, not delightful"), code
   ("delete this path", naming, API shape), product calls, quality bar, what they reject and why, phrases they use when unhappy.
2. memory/principles.md — decision principles (what they approve/decline, trade-offs they repeatedly pick, risk appetite, when they
   want to be asked vs. not). Each entry: the rule, evidence count, latest date, source "session:<project>/<date>".
   In both files: one line that starts with "- " and the whole rule, then "${L("Example:", "例：")}" and the example, then _(count, source, date)_ at
   the end. Tasks are shown the rule alone, so the example is one sentence and nothing that must be followed stands after it. A rule
   for one project starts with its name ("Name: …") and goes to that project's tasks only; a rule for all work starts otherwise.
3. memory/focus.md — only if the digest clearly shows a shift in what they work on now (dated).
4. memory/projects.md / memory/release-cadence.md / memory/owner.md — correct facts (repos, cadences, tools, people roles) the digest reveals.
5. agents/<id>/memory.md — role-specific lessons (e.g. reviewer: what the owner checks in PRs; maintainer: build/test habits).

6. From the Zeno section: for each agent/decision category, how often did the owner pick the recommendation, override the
   judge, or reject proposals? Record the counts and per-category rules in memory/rulings.md so the judge can decide them next time, and note in
   your summary which agents look ready for more autonomy (the architect proposes graduation; you never change config).

Rules: merge with existing entries (strengthen counts/dates) instead of appending duplicates; keep each file < 200 lines; date everything;
prefer patterns seen ≥ 2 times; mark single-observation items "(weak)". Owner's corrections of AI ("不对", "不要", "revert", "太慢") are the
most valuable signal — capture what was wrong and what they wanted instead. Summary: top 5 new or strengthened insights.`;
