// What a task is shown of memory/: the rules for all work, and those of its own project. Every task used to carry all of it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Cfg, DATA, P, loadConfig, writeDoc } from "../src/core";
import { GENERAL_BUDGET, bearsOn, generalMemory, markAnswered, ownMemory, pick, projectMemory, projects, ruleOf, taskProjects } from "../src/material";
import { buildPrompt, fixedPrompt, rulesPart, taskPrompt } from "../src/runner";

if (!DATA.startsWith(tmpdir())) throw new Error("refusing to touch real data");
const cfg = { owner: { name: "Ada", language: "en" } } as Cfg;
const TABLE = `# What the team works on

| name | where | notes |
|---|---|---|
| Harbor | https://github.com/acme/harbor （public） | the map app |
| Tide's Log | https://github.com/acme/Tides-Log.git | diary |
| 贡献 | https://github.com/upstream/ui-kit 、https://github.com/upstream/osh | other people's |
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
  "channels/logbook.md": "---\nname: Tides Log\ngoal: the diary\nstatus: active\ncreated: 2026-12-30T00:00:00Z\n---\n",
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

test("a task is about what its repository, pull requests, channels or title name", () => {
  expect(taskProjects({ repo: "acme/harbor" })).toEqual(["Harbor"]);
  expect(taskProjects({ prs: "upstream/osh#12,acme/harbor#3" })).toEqual(["Harbor", "贡献"]);
  expect(taskProjects({ channels: "logbook" })).toEqual(["Tide's Log"]);
  expect(taskProjects({ title: "ui-kit: faster lists" })).toEqual(["贡献"]);
  expect(taskProjects({ title: "Tidy the desk", repo: "acme/other" })).toBeNull();
});

test("an entry shows its rule, not its examples and its source, and says when it was seen only once", () => {
  expect(ruleOf("- Say it first. 例：one said it last. _(2 times, T-0001)_")).toBe("- Say it first.");
  expect(ruleOf("- No jumps. Example: the map. _(once, weak, D-0102 (chat))_")).toBe("- No jumps. (weak)");
  expect(ruleOf("- 例：only an example")).toBe("- 例：only an example");
  expect(ruleOf("- Plain, with (brackets).")).toBe("- Plain, with (brackets).");
});

test("what holds for all work is the same for every task; what is about a project goes to its tasks", () => {
  const all = generalMemory(), harbor = projectMemory({ repo: "acme/harbor" }), upstream = projectMemory({ title: "ui-kit: lists" });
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
  const all = generalMemory(), every = projectMemory({ title: "Tidy the desk" });
  expect(every).toStartWith("# What the team knows about the owner's projects\n");
  expect(every).not.toContain("not shown");
  for (const s of ["never jumps", "lower case", "nothing open", "acme/Tides-Log"]) { expect(every).toContain(s); expect(all).not.toContain(s); }
});

test("a card that a note still calls open says so once the owner has answered it", () => {
  const f = P("decisions", "closed", "D-9301.md");
  expect(projectMemory({ repo: "acme/harbor" })).toContain("D-9301, 待选。");
  writeDoc(f, { id: "D-9301", question: "Which?", answer: "A", answered_by: "owner" }, "");
  try {
    expect(projectMemory({ repo: "acme/harbor" })).toMatch(/listed in D-9301 ?[(（][^)）]*A[)）], 待选。D-9301 was the second list/); // only where it is called open
    expect(markAnswered("D-9301 settled it; D-9302 is open")).toBe("D-9301 settled it; D-9302 is open");
  } finally { rmSync(f, { force: true }); }
});

test("a member's lessons and the journal leave out other projects, and say so", () => {
  const own = ownMemory("lead", { repo: "acme/harbor" });
  expect(own).toContain("- Build twice before a push. _(T-0201)_");
  expect(own).toContain("- Harbor's tiles are cached.\n  Clear them first. _(T-0203)_"); // whole, with its source
  expect(own).not.toContain("need a display");
  expect(own.split("\n")[0]).toMatch(/^\[1 lessons about other projects \(贡献\) are not shown; read .*memory\.md/);
  expect(ownMemory("lead", { title: "x" })).toContain("need a display");
  expect(ownMemory("nobody", {})).toBe("");
  const ours = bearsOn({ repo: "acme/harbor" });
  expect([ours("- 10:00 ✅ T-1 Harbor is out"), ours("- 10:01 ✅ T-2 osh #3 merged"), ours("- 10:02 ✅ T-3 osh and Harbor"), ours("- 10:03 T-4 waits")]).toEqual([true, false, true, true]);
  expect(bearsOn({})("- osh #3 merged")).toBe(true);
});

test("what does not fit is named", () => {
  writeFileSync(P("memory", "a-long.md"), `# Long\n${Array.from({ length: 900 }, (_, i) => `- rule number ${i} of many`).join("\n")}\n`);
  try {
    const all = generalMemory();
    expect(all.length).toBeLessThan(GENERAL_BUDGET + 1000);
    expect(all).toMatch(/cut to the last \d+ of \d+ characters; [^\]]*partly shown: a-long\.md; read them in/);
    expect(all).toContain("Uses Harbor on the phone"); // the owner's profile goes last
  } finally { rmSync(P("memory", "a-long.md")); }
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
