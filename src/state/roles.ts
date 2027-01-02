// The team's members: what each built-in one is called, and a member's profile file (agents/<id>/profile.md) as the app
// edits it. Pure, like notify.ts: the app, the Worker and the daemon share it.

/** The built-in members: their name in English and Chinese, and in Chinese what they do (profiles are written in English). */
export const ROLES: Record<string, { en: string; zh: string; about?: string }> = {
  lead: { en: "Lead", zh: "负责人", about: "任务的默认负责人，决定一件事需要走多少流程" },
  reviewer: { en: "Reviewer", zh: "评审", about: "仔细评审并实际验证你项目上的 PR，尤其是别人提的" },
  "rust-maintainer": { en: "Maintainer", zh: "项目维护", about: "开发和维护你的核心项目" },
  "release-manager": { en: "Releases", zh: "发布", about: "版本号、CHANGELOG、Homebrew 和软件包发布" },
  "ops-watcher": { en: "Monitoring", zh: "线上值守", about: "盯线上告警和 CI 健康" },
  "chief-of-staff": { en: "Next steps", zh: "参谋", about: "列出可以直接开干的下一步，帮你把团队配起来" },
  dispatcher: { en: "Dispatcher", zh: "分诊", about: "扫描所有进来的信号，拆成任务交给对应成员" },
  architect: { en: "Team architect", zh: "团队架构师", about: "持续调整这个团队的规则、提示词、记忆和角色，贴合你真实的工作" },
  reporter: { en: "Reports", zh: "写报告", about: "根据日志、提交和 GitHub 动态写日报、周报和 OKR 进展" },
  apprentice: { en: "Apprentice", zh: "学徒", about: "从你自己的 AI 会话里学习你怎么做事、怎么判断、偏好什么" },
  "oss-triage": { en: "Open source", zh: "开源社区", about: "处理你的开源项目里的 issue" },
  planner: { en: "Planner", zh: "规划", about: "按团队 OKR 主动找事、派探索任务，带着验证过的方案来找你" },
  whitehat: { en: "Security review", zh: "安全评审" },
  // no members of the team, but senders all the same
  hub: { en: "Assistant", zh: "助手" },
  medic: { en: "Self-repair", zh: "自动修复" },
};

/** Names these members had before (Greek ones, then the cast of Journey to the West): old messages and profiles carry them. */
const FORMER: Record<string, string> = {
  kai: "lead", tripitaka: "lead", argus: "reviewer", monkey: "reviewer", ferris: "rust-maintainer", pigsy: "rust-maintainer", atlas: "release-manager", sandy: "release-manager",
  sentinel: "ops-watcher", erlang: "ops-watcher", iris: "chief-of-staff", guanyin: "chief-of-staff", tudi: "chief-of-staff", hermes: "dispatcher", nezha: "dispatcher",
  daedalus: "architect", laozi: "architect", scribe: "reporter", venus: "reporter", mimir: "apprentice", redboy: "apprentice", bridge: "oss-triage", dragon: "oss-triage",
  zhenyuan: "planner", baize: "whitehat", "bai ze": "whitehat", echo: "hub", shunfeng: "hub", qianli: "medic",
};

/** Whose message it is: "Tripitaka@studio" and "lead@studio" are both "lead"; an unknown sender stays as it is. */
export function memberId(from: string): string {
  const raw = from.replace(/@.*/, "").trim();
  return FORMER[raw.toLowerCase()] ?? raw;
}

/** A sender's name on screen: the one the owner gave (`names`), else what the member does, else its id. */
export function memberLabel(from: string, zh: boolean, names: Record<string, string> = {}): string {
  const id = memberId(from), own = names[from.replace(/@.*/, "").trim()]; // a member of the owner's own may have an id the built-in ones had before
  return own || names[id] || (zh ? ROLES[id]?.zh : ROLES[id]?.en) || id;
}

/** A member's file in parts: "# Title (标题) — what it does", an optional "Name: …" line, then its instructions. */
export type Profile = { title: string; alt?: string; about: string; name: string; body: string };
const HEAD = /^#\s+(.+?)\s*(?:\(([^)]+)\))?\s*(?:[—–-]+\s+(.+))?$/;
export function parseProfile(text: string): Profile {
  const lines = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith("# ")), m = lines[at]?.match(HEAD);
  const rest = at < 0 ? lines : lines.slice(at + 1), n = rest.slice(0, 3).findIndex((l) => /^Name:\s*\S/.test(l));
  const name = n < 0 ? "" : rest[n]!.replace(/^Name:\s*/, "").trim();
  if (n >= 0) rest.splice(n, 1);
  // a name from the old cast was never the owner's choice
  return { title: m?.[1]?.trim() ?? "", ...(m?.[2] ? { alt: m[2].trim() } : {}), about: m?.[3]?.trim() ?? "", name: FORMER[name.toLowerCase()] ? "" : name, body: rest.join("\n").trim() };
}

const line = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
/** The file again. The title of a member with none is its name. */
export function formatProfile(p: Profile): string {
  const name = line(p.name, 40), title = line(p.title, 60) || name || "Member", about = line(p.about, 300);
  return `# ${title}${p.alt ? ` (${line(p.alt, 60)})` : ""}${about ? ` — ${about}` : ""}\n${name ? `Name: ${name}\n` : ""}\n${p.body.trim()}\n`;
}

const han = (s?: string) => !!s && /[㐀-鿿]/.test(s);
/** What the app shows of a member, from its file: its name and what it does, in the team's language. */
export function describeMember(id: string, text: string, zh: boolean): { name: string; custom?: string; about?: string } {
  const p = parseProfile(text), role = ROLES[id];
  const name = p.name || (zh ? role?.zh : role?.en) || (zh && p.alt) || p.title || id;
  const about = zh && role?.about && !han(p.about) ? role.about : p.about;
  return { name, ...(p.name ? { custom: p.name } : {}), ...(about ? { about } : {}) };
}

/** A new member's id from its name: "Data analyst" → "data-analyst"; a name without Latin letters gets "member-2". */
export function memberSlug(name: string, taken: string[]): string {
  const base = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "member";
  for (let n = base === "member" ? 2 : 1; ; n++) { const id = n === 1 ? base : `${base}-${n}`; if (!taken.includes(id) && !ROLES[id] && !FORMER[id]) return id; }
}

const PROFILE_PATH = /^agents\/([\w-]{1,40})\/profile\.md$/;
/** The settings a client sees once a member's file was written (or removed: null), before the primary reports back. */
export function withMemberFile(view: any, path: string, content: string | null): any {
  const id = path.match(PROFILE_PATH)?.[1], agents: any[] | undefined = view?.effective?.agents;
  if (!id || !agents) return view;
  const shown = content === null ? null : describeMember(id, content, view.effective.language !== "en");
  const next = agents.filter((a) => a.id !== id || shown).map((a) => (a.id === id ? { ...a, name: shown!.name, custom: shown!.custom, title: shown!.name, about: shown!.about } : a));
  if (shown && !agents.some((a) => a.id === id)) next.push({ id, ...shown, title: shown.name, clis: ["claude", "codex"], autonomy: view.effective.autonomy ?? "onboarding", use: { claude: {}, codex: {}, agy: {} } });
  return { ...view, effective: { ...view.effective, agents: next } };
}
