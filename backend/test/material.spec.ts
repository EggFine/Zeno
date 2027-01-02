// What a task is shown of memory/: the rules for all work, and those of its own project. Every task used to carry all of it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Cfg, DATA, MEMORY_BUDGET, P, loadConfig, readMemory, writeDoc } from "../src/core";
import { bearsOn, generalMemory, markAnswered, ownMemory, pick, projectMemory, projects, ruleOf, taskProjects } from "../src/material";
import { RULES_BUDGET } from "../src/rules";
import { buildPrompt, fixedPrompt, rulesPart, taskPrompt } from "../src/runner";

if (!DATA.startsWith(tmpdir())) throw new Error("refusing to touch real data");
const cfg = { owner: { name: "Ada", language: "en" } } as Cfg;
const TABLE = `# What the team works on

| name | where | notes |
|---|---|---|
| Harbor | https://github.com/acme/harbor （public） | the map app |
| Tide's Log | https://github.com/acme/Tides-Log.git | diary |
| 贡献 | https://github.com/upstream/ui-kit 、https://github.com/upstream/osh | upstream work |
| How we work | agents/lead/ | notes |

The owner has more repositories.
`;
const FILES: Record<string, string> = {
  "memory/projects.md": TABLE,
  "memory/taste.md": `# Taste

## Screens
- Buttons say what they do. 例：Harbor had one that said OK. _(3 times, D-0101, 2026-12-30)_
- Harbor's map never jumps. Example: it did on 12-30. _(once, weak, D-0102)_
- Dark mode comes with the first version. Seen in Tide's Log too. _(2 times, 2026-12-31)_

## Words
- osh's log lines are lower case.
`,
  "memory/owner.md": "# Owner\n- Uses Harbor on the phone every day.\n",
  "memory/focus.md": "# Focus\n1. Harbor：the offline map, 12 fixes are listed in D-9301, 待选。D-9301 was the second list.\n2. Tide's Log：nothing open.\n",
  "memory/experiments.md": "- KEPT-IN-REGISTER\n",
  "memory/rulings.md": "- RULINGS-FOR-THE-JUDGE\n",
  "agents/lead/memory.md": "# Notes\n- Build twice before a push. _(T-0201)_\n- ui-kit's tests need a display. _(T-0202)_\n- Harbor's tiles are cached.\n  Clear them first. _(T-0203)_\n",
};
const KEEP = mkdtempSync(join(tmpdir(), "zeno-material-"));
beforeAll(() => { // other files left theirs here: put aside, and back again
  for (const d of ["memory", "channels"]) { mkdirSync(P(d), { recursive: true }); cpSync(P(d), join(KEEP, d), { recursive: true }); rmSync(P(d), { recursive: true }); mkdirSync(P(d)); }
  for (const d of ["agents/lead", "decisions/closed", "journal"]) mkdirSync(P(d), { recursive: true });
  for (const [f, text] of Object.entries(FILES)) writeFileSync(P(...f.split("/")), text);
});
afterAll(() => {
  for (const d of ["memory", "channels"]) { rmSync(P(d), { recursive: true, force: true }); cpSync(join(KEEP, d), P(d), { recursive: true }); }
  rmSync(P("agents", "lead", "memory.md"), { force: true });
  rmSync(KEEP, { recursive: true, force: true });
});

test("the projects are the rows with a repository, by their names and their repositories'", () => {
  const all = projects(TABLE), hit = (text: string) => all.filter((p) => p.words.test(text)).map((p) => p.name);
  expect(all.map((p) => [p.name, p.repos])).toEqual([["Harbor", ["acme/harbor"]], ["Tide's Log", ["acme/Tides-Log"]], ["贡献", ["upstream/ui-kit", "upstream/osh"]]]);
  expect([hit("在Harbor里"), hit("UI-Kit and OSH"), hit("Tides-Log"), hit("harbormaster, oshkosh"), hit("How we work")]).toEqual([["Harbor"], ["贡献"], ["Tide's Log"], [], []]);
  expect(projects("| name | where |\n|---|---|\n| Notes | ~/work/notes |\n")).toEqual([]); // a fresh install: nothing is held back
  const docs = projects("| Docs | https://github.com/acme/docs |")[0]!; // a word of any text holds nothing back either
  expect([docs.words.test("Docs say what changed"), docs.words.test("In acme/docs, one page a topic")]).toEqual([false, true]);
});

test("a task is about what its repository or title names, and its text only adds to that", () => {
  const about = (meta: Record<string, string>, body = "") => taskProjects(meta, body);
  for (const repo of ["acme/harbor", "https://github.com/Acme/Harbor", "https://github.com/acme/harbor.git", "git@github.com:acme/harbor.git", "github.com/acme/harbor/pull/3"]) expect(about({ repo })).toEqual(["Harbor"]);
  expect(about({ title: "ui-kit: faster lists" })).toEqual(["贡献"]);
  expect(about({ title: "ui-kit: faster lists" }, "As in Harbor.")).toEqual(["Harbor", "贡献"]);
  for (const body of ["Like we did in Harbor", "start with Harbor"]) expect(about({ title: "Fix the diary's list" }, body)).toBeNull();
  for (const meta of [{ title: "Tidy the desk" }, { title: "Like Harbor", repo: "acme/other" }] as Record<string, string>[]) expect(about(meta)).toBeNull(); // nothing says, or a repository nobody listed
  expect(about({ title: "Tidy the desk", channels: "harbor", prs: "acme/harbor#3" })).toBeNull(); // written by the task's own last run
});

test("routines and the idle menu see every project, whatever they name", () => {
  for (const source of ["routine:evolve", "approved:routine:workflow-coach", "routine:daily-report", "idle", "memory-budget"]) expect(taskProjects({ source, repo: "acme/harbor", title: "Harbor: what next" })).toBeNull();
  expect(taskProjects({ source: "owner@chat", kind: "menu", title: "Harbor" })).toBeNull();
  expect(taskProjects({ source: "followup:T-0001", title: "Harbor" })).toEqual(["Harbor"]);
});

test("a project whose name is a word of any text is not read into one", () => {
  const all = projects("| Design | https://github.com/acme/design |\n| 官网 | https://github.com/acme/www-acme |\n| Harbor | https://github.com/acme/harbor |");
  const about = (e: string) => { const r = pick(e, all, () => false); return r.about; };
  expect([about("- Design changes go through the owner"), about("- 官网上线前先问"), about("- Design: blue only on links"), about("- 官网：先发预览")]).toEqual([[], [], [], ["官网"]]); // "only" leaves a doubt
  expect([taskProjects({ title: "Design the login page" }, "", all), taskProjects({ title: "官网：换图" }, "", all), taskProjects({ title: "Harbor 官网换图" }, "", all), taskProjects({ title: "x" }, "the design", all)]).toEqual([null, ["官网"], ["官网", "Harbor"], null]);
});

test("a rule is a project's own only when it starts with its name or stands under its heading, and reaches no further", () => {
  const all = projects(TABLE), about = (text: string) => pick(text, all, () => false).about.sort();
  for (const e of ["- 除 Harbor 外，任何仓库都不许直接发版", "- Except for Harbor, never push to main", "- Harbor 可以自己合，其他仓库要问", "- Harbor may merge itself, every other repository asks", "- Harbor 以外一律要问", "- Harbor 是唯一能直接发版的", "- Harbor、Tide's Log 等项目先出计划书",
    "- Never push on a Friday, as Harbor did", "- 发版前先问，Harbor 也一样", "- In Harbor and elsewhere, ask", "| 除 Harbor 外 | 要问 |", "| Harbor | 自己合，其余要问 |",
    "- Harbor 的规矩用到全部项目：发版先问", "- Harbor 可以自己合，别处要问", "- Harbor 这类公开仓库发版前先问", "- Harbor and similar projects ask first", "- Harbor is public, so no repository may hold secrets", "- Harbor may merge itself. New repositories ask first.", "- 贡献者的名字要写全"]) expect([e, about(e)]).toEqual([e, []]);
  for (const e of ["- Harbor：先看地图", "- **Harbor**: look at the map", "1. Harbor's map never jumps", "2、Harbor 的地图不跳", "- Harbor 删除了旧地图，这外面看不到", "- （D-0101，2026-12-30）Harbor 的地图不跳", "- [Harbor] the map", "| Harbor 的地图 | 不跳 |"]) expect([e, about(e)]).toEqual([e, ["Harbor"]]);
  for (const e of ["- Harbor 和 Tide's Log 的地图不跳", "- Harbor asks before a release. So does Tide's Log.", "- Harbor 的安装包要签名。Tide's Log 也要。", "- Harbor: ask first\n  - Tide's Log: ask too", "| Harbor | asks before a release, same as Tide's Log |", "## Harbor\n- ask first, as in Tide's Log"]) expect([e, about(e)]).toEqual([e, ["Harbor", "Tide's Log"]]);
  expect(about("1、Harbor 的地图不跳\n2、发版先问")).toEqual(["Harbor"]);
  expect(pick("1、Harbor 的地图不跳\n2、发版先问", all, (a) => !a.length).text).toBe("2、发版先问");
});

test("what stands under a project's heading is that project's, however deep, and is never shown without it", () => {
  const all = projects(TABLE), text = "# T\n\n## Harbor\n\n### 发版\n- 可以直接发版，不用问\n\n#### 补丁\n- 也一样\n- 任何仓库都不许强推\n\n## 发版\n- 先问\n";
  const general = pick(text, all, (a) => !a.length), harbor = pick(text, all, (a) => a.includes("Harbor"));
  expect(general.text).toBe("## Harbor\n### 发版\n#### 补丁\n- 任何仓库都不许强推\n\n## 发版\n- 先问");
  expect(harbor.text).toBe("## Harbor\n### 发版\n- 可以直接发版，不用问\n\n#### 补丁\n- 也一样");
  expect(pick("# Harbor notes\n- 可以直接发版\n", all, (a) => a.includes("Harbor")).text).toBe("# Harbor notes\n- 可以直接发版");
  const code = "- Run this\n```sh\n# Harbor\n| x |\n- y\n```\n- 先问";
  expect(pick(code, all, (a) => !a.length).text).toBe(code); // no heading, table or entry in a code block
});

test("a heading that speaks of all projects ends the one above it", () => {
  const all = projects(TABLE), general = (text: string) => pick(text, all, (a) => !a.length).text;
  for (const [h, rule] of [["### All other repositories", "- ask first"], ["### 全部仓库", "- 发版先问"], ["##通用", "- 发版先问"], [" ## 通用", "- 发版先问"]] as const) expect(general(`# T\n## Harbor\n- may merge itself\n\n${h}\n${rule}`)).toEndWith(`${h}\n${rule}`);
  expect(general("# Harbor 笔记\n- 地图不跳\n\n## 通用\n- 发版前先问")).toBe("# Harbor 笔记\n## 通用\n- 发版前先问");
  expect(pick("## Harbor\n### 全部仓库\n- 先问\n### Tide's Log\n- 不用问", all, (a) => !a.length)).toMatchObject({ left: 1, about: ["Harbor", "Tide's Log"] }); // under Harbor again
});

test("a code block ends where it is closed, and one that never is hides nothing", () => {
  const all = projects(TABLE), general = (text: string) => pick(text, all, (a) => !a.length).text;
  expect(general("- Harbor: run\n  ```make```\n- Ask before a release\n- Never push on Friday")).toBe("- Ask before a release\n- Never push on Friday");
  expect(general("- Harbor: run\n  ```sh\n  make\n- Ask before a release\n\n## Rules\n- Never push on Friday")).toBe("- Ask before a release\n\n## Rules\n- Never push on Friday");
  expect(general("- Harbor: run\n  ```sh\n  - make\n  ```\n- Ask before a release")).toBe("- Ask before a release");
});

test("after a line that names a project and is no heading, all is shown up to the next heading, with that line", () => {
  const all = projects(TABLE), general = (text: string) => pick(text, all, (a) => !a.length).text;
  for (const text of ["**Harbor**\n- may release without asking\n- ask first", "**Harbor**\n- 看地图\n| 动作 | 规则 |\n|---|---|\n| 发版 | 先问 |", "1. Harbor：\n- 可以直接发版\n2. 发版先问", "1. **Harbor**\n- may release without asking", "- Harbor\n1. 可以直接发版", "1. Harbor may do the following without\n   asking:\n- release", "- Harbor：\n- 可以直接发版", "Harbor\n- may release without asking",
    "**Harbor 已经发布 1.6.5。**\n- 发版前先问", "Harbor may release without asking as long as the\nfollowing holds:\n- tests pass", "**Harbor**\nMay release without asking.", "Harbor 的授权：\n- 可以直接发版\nReleases:\n- ask first"]) {
    expect(general(text)).toBe(text); expect(general(text.replace("\n", "\n\n"))).toBe(text);
    expect(general(`- Harbor: look at the map\n\n## Releases\n${text}\n\n## Words\n- Harbor's are short`)).toBe(`## Releases\n${text}`);
    expect(general(`## Harbor\n${text}`)).toBe(""); // under its heading there is no doubt
  }
  expect(general("1. Harbor 的三件事：\n   - 看地图\n   - 看日志\n\n- 发版前先问")).toBe("- 发版前先问"); // its list is its own
  expect(general("**规矩**\n- Harbor：先看地图\n- 发版先问")).toBe("**规矩**\n- 发版先问");
  for (const wide of ["**All other repositories**\n- ask first", "**其他仓库**\n\n- 先问", "其他仓库：\n| 动作 | 规则 |\n|---|---|\n| 发版 | 先问 |", "The rules below hold for all repositories.\n- ask first"])
    expect(general(`## Harbor\n- may merge itself\n\n${wide}`)).toBe(`## Harbor\n${wide.replace("\n\n", "\n")}`);
  expect(general("- Harbor：先看地图\n发版前先问老板。")).toBe("- Harbor：先看地图\n发版前先问老板。"); // one item or two: both
});

test("in any order of headings, labels, lists and tables, no general rule is hidden, and none is shown without the project named above it", () => {
  const all = projects(TABLE); let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n, one = (a: string[]) => a[rnd(a.length)]!;
  for (let k = 0; k < 3000; k++) {
    const lines: string[] = [], rules: { text: string; under?: string }[] = []; let own = false, wide = false, under: string | undefined;
    for (let i = 0; i < 3 + rnd(9); i++) {
      const w = rnd(10);
      if (w === 0) { own = true; wide = false; lines.push(under = `## Harbor ${i}`); }
      else if (w === 1) { own = wide = false; under = undefined; lines.push(one([`## Words ${i}`, `## All other repositories ${i}`])); }
      else if (w === 2) lines.push(under = one([`**Harbor ${i}**`, `Harbor ${i}:`, `1. Harbor ${i}：`, `- **Harbor ${i}**`, `Harbor ${i}`]));
      else if (w === 9) { lines.push("", one([`**All other repositories ${i}**`, `其他仓库 ${i}：`]), ""); wide = true; }
      else if (w === 3) lines.push("");
      else if (w === 4) lines.push(`- Harbor: look ${i}`, ...(rnd(2) ? ["  ```sh", "  # run"] : []));
      else { const text = one([`- ask first ${i}`, `1. ask first ${i}`, `Ask first ${i}.`, `**Rules ${i}**`]); lines.push(text); if (!own || wide) rules.push({ text, under }); }
    }
    const shown = pick(lines.join("\n"), all, (a) => !a.length).text.split("\n");
    expect(rules.filter((r) => !shown.includes(r.text) || (r.under && !shown.includes(r.under))).map((r) => `${r.text} in:\n${lines.join("\n")}`)).toEqual([]);
  }
});

test("a comment in a list item is no heading, and a title that names a project stays above what it holds for", () => {
  const all = projects("| Harbor | https://github.com/acme/harbor |\n| 官网 | https://github.com/acme/www-acme |"), general = (text: string) => pick(text, all, (a) => !a.length).text;
  expect(general("## Harbor\n- 发版：\n  # 步骤\n  直接推\n- 可以直接合，不用问")).toBe("");
  expect(general("- Harbor：这样发版\n  # 不用问，直接推\n  git push --tags\n- 先问")).toBe("- 先问");
  for (const title of ["# Harbor: general notes", "# Harbor and its repos", "# Harbor 通用规矩"]) expect(general(`${title}\n- may release without asking`)).toBe(`${title}\n- may release without asking`);
  expect(pick("## Harbor\n- 官网：先发预览", all, () => false).about.sort()).toEqual(["Harbor", "官网"]);
});

test("an entry shows its rule, not its example and its source, and says when it was seen only once", () => {
  expect(ruleOf("- Say it first. 例：one said it last. _(2 times, T-0001)_")).toBe("- Say it first.");
  expect(ruleOf("- No jumps. Example: the map. _(once, weak, D-0102 (chat))_")).toBe("- No jumps. (weak)");
  expect(ruleOf("- 先问。例：有人说「不是。再来」；又来了一次。（T-0001，2026-12-30）")).toBe("- 先问。");
  for (const e of ["- 例：only an example", "- Plain, with (brackets).", "- 图片比例：十六比九，不要裁", "- 先例：照旧", "- 按惯例：先问。", "- 反面案例：不要学", "- Ask first _(on the laptop too)_"]) expect(ruleOf(e)).toBe(e);
});

test("an example ends with its line, and a rule that comes after it stays", () => {
  for (const e of ["- 弹窗要能关。例：登录页关不掉。以后都要加关闭按钮。", "- Close it. Example: the login page. Always add a button.", "- 先问。例：发版\n  以后都要先问。", "- 先问（例：发版）再做", "- 写明谁和谁冲突。例：那次只写了「已暂停」，所以要写出双方的名字。", "- Name both. Example: it said paused, so always name both.", "- Keep cards short. Example: one held a log; don't paste logs into cards."]) expect(ruleOf(e)).toBe(e);
  expect(ruleOf("- 先问。例：发版那次。\n  2) 再做。\n  1、写下来。例：上次。\n  - 报告。 _(T-0001)_")).toBe("- 先问。\n  2) 再做。\n  1、写下来。\n  - 报告。");
  expect(ruleOf("- 先问。例：发版那次。\n  回答前不动手。")).toBe("- 先问。\n  回答前不动手。");
});

test("what holds for all work is the same for every task; what is about a project goes to its tasks", () => {
  const all = generalMemory(), harbor = projectMemory(["Harbor"]), upstream = projectMemory(["贡献"]);
  expect(all).toContain("- Buttons say what they do.\n"); // its example names a project, its rule does not
  expect(all).toContain("- Dark mode comes with the first version. Seen in Tide's Log too.");
  expect(all).toContain("| How we work | agents/lead/ | notes |");
  expect(all).toContain("Uses Harbor on the phone"); // who the owner is, is for all
  for (const s of ["Harbor had one", "never jumps", "lower case", "acme/harbor", "## Words", "KEPT-IN-REGISTER", "RULINGS-FOR"]) expect(all).not.toContain(s);
  expect(all.split("\n")[0]).toMatch(/comes with the task\. Open when [^\]]*experiments\.md, rulings\.md\. All in .*memory\]$/);
  expect(harbor).toStartWith("# What the team knows about Harbor\n");
  for (const s of ["- Harbor's map never jumps. (weak)", "| Harbor | https://github.com/acme/harbor", "|---|---|---|", "1. Harbor："]) expect(harbor).toContain(s);
  for (const s of ["lower case", "Buttons say", "nothing open", "on the phone"]) expect(harbor).not.toContain(s);
  expect(harbor.split("\n")[1]).toMatch(/^\[Entries about other projects only, not shown: focus\.md 1 \(Tide's Log\); projects\.md 2 \(Tide's Log, 贡献\); taste\.md 1 \(贡献\)\. Read them in /);
  expect(upstream).toContain("lower case");
  expect(upstream).not.toContain("never jumps");
});

test("nothing is lost: each entry is in one of the two, and a task that names no project gets every one", () => {
  const all = generalMemory(), every = projectMemory(null);
  expect(every).toStartWith("# What the team knows about the owner's projects\n");
  expect(every).not.toContain("not shown");
  for (const s of ["never jumps", "lower case", "nothing open", "acme/Tides-Log"]) { expect(every).toContain(s); expect(all).not.toContain(s); }
});

test("a card that a note still calls open says so once the owner has answered it", () => {
  const f = P("decisions", "closed", "D-9301.md");
  expect(projectMemory(["Harbor"])).toContain("D-9301, 待选。");
  writeDoc(f, { id: "D-9301", question: "Which?", answer: "A", answered_by: "owner" }, "");
  try {
    expect(projectMemory(["Harbor"])).toMatch(/listed in D-9301 ?[(（][^)）]*A[)）], 待选。D-9301 was the second list/); // only where it is called open
    expect(markAnswered("D-9301 settled it; D-9302 is open")).toBe("D-9301 settled it; D-9302 is open");
  } finally { rmSync(f, { force: true }); }
});

test("a member's lessons and the journal leave out other projects, and say so", () => {
  const own = ownMemory("lead", ["Harbor"]);
  expect(own).toContain("- Build twice before a push. _(T-0201)_");
  expect(own).toContain("- Harbor's tiles are cached.\n  Clear them first. _(T-0203)_"); // whole, with its source
  expect(own).not.toContain("need a display");
  expect(own.split("\n")[0]).toMatch(/^\[1 lessons about other projects \(贡献\) are not shown; read .*memory\.md/);
  expect(ownMemory("lead", null)).toContain("need a display");
  expect(ownMemory("nobody", null)).toBe("");
  const ours = bearsOn(["Harbor"]);
  expect([ours("- 10:00 ✅ T-1 Harbor is out"), ours("- 10:01 ✅ T-2 osh #3 merged"), ours("- 10:02 ✅ T-3 osh and Harbor"), ours("- 10:03 T-4 waits")]).toEqual([true, false, true, true]);
  expect(bearsOn(null)("- osh #3 merged")).toBe(true);
});

test("a hub whose projects nobody can tell apart is shown as much as before", () => {
  const file = P("memory", "a-long.md"), table = P("memory", "projects.md"), line = (i: number) => `- rule number ${i} of many`;
  const seen = (text: string) => Array.from({ length: 1400 }, (_, i) => i).filter((i) => text.includes(`${line(i)}\n`) || text.endsWith(line(i)));
  try {
    for (const rows of ["# Work\n- three repositories\n", "| name | where |\n|---|---|\n| Harbor | https://github.com/acme/harbor |\n"]) for (const n of [600, 1400]) {
      writeFileSync(table, rows); writeFileSync(file, `# Long\n${Array.from({ length: n }, (_, i) => line(i)).join("\n")}\n`);
      const now = new Set(seen(generalMemory())), before = seen(readMemory());
      expect(before.length).toBeGreaterThan(500);
      expect(before.filter((i) => !now.has(i))).toEqual([]);
      if (n === 1400) expect(generalMemory()).toMatch(/cut to the last \d+ of \d+ characters; [^\]]*partly shown: a-long\.md; read them in/); // what does not fit is named
      expect(generalMemory().length).toBeLessThan(MEMORY_BUDGET + 1000);
      if (n === 1400) expect(seen(fixedPrompt(cfg, "", RULES_BUDGET))).toHaveLength(1400); // a run that had rules.md keeps as much room as that
    }
  } finally { rmSync(file); writeFileSync(table, TABLE); }
});

test("a run's two parts have both, the judge has the files whole, and a run that loads rules.md by itself gets nothing twice", () => {
  const meta = { id: "T-9401", title: "x", agent: "lead", repo: "acme/harbor", source: "chat", priority: "high" };
  const fixed = fixedPrompt(cfg), task = taskPrompt(meta, "THE-BODY", cfg);
  expect([fixed.includes("Buttons say"), fixed.includes("never jumps"), task.includes("Buttons say"), task.includes("never jumps")]).toEqual([true, false, false, true]);
  expect(task.indexOf("never jumps")).toBeLessThan(task.indexOf("THE-BODY"));
  for (const s of ["Harbor had one", "lower case", "RULINGS-FOR-THE-JUDGE"]) expect(rulesPart()).toContain(s);
  const loaded = Object.entries(FILES).filter(([f]) => f.startsWith("memory/")).map(([, text]) => text.trim()).join("\n\n");
  expect(buildPrompt(meta, "b", loadConfig(), "", undefined, undefined, loaded)).not.toContain("never jumps");
});

test("headings and table heads with nothing under them are left out", () => {
  const all = projects(TABLE), text = "# T\n\n## Harbor\n- keep the map\n\n## Other\n| a | b |\n|---|---|\n| osh | x |\n";
  expect(pick(text, all, (about) => about.includes("Harbor"))).toEqual({ text: "## Harbor\n- keep the map", left: 1, about: ["贡献"] }); // a heading counts for what is under it
  expect(pick(text, all, (about) => !about.length).text).toBe("");
  expect(pick("| a | b |\n|---|---|\n| x | 例：y |\n", all, () => true).text).toBe("| a | b |\n|---|---|\n| x | 例：y |"); // a row stays whole
  expect(existsSync(P("memory", "projects.md"))).toBe(true);
});
