import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { P, writeDoc } from "../src/core";
import { refreshPrSnapshot, resetPrCacheForTest, setPrRunners } from "../src/prs";
import { addTaskPrs, prLinks, runTexts, taskPrs } from "../cloud/src/tools";

test("the PRs of a task: what its runs reported, else its title's and results' links", () => {
  const url = "https://github.com/EggFine/HyperGO/pull/9585";
  expect(prLinks(`${url} and ${url}#issuecomment-1, https://github.com/eggfine/hypergo/issues/9565`)).toEqual(["eggfine/hypergo#9585"]);
  expect(taskPrs({ title: "HyperGO #95" }, `opened ${url}`)).toEqual(["eggfine/hypergo#9585"]);
  expect(taskPrs({ title: "HyperGO #95" }, `opened ${url}`, "merged, nothing left")).toEqual(["eggfine/hypergo#9585"]); // an earlier run's counts too
  const body = `x ${url}2\n\n## Run 2026-12-31T10:00:00Z · studio · claude\n**done** — Merged:\n1. ${url}\n\n## Owner follow-up\n> see ${url}3`;
  expect(taskPrs({ title: "t" }, ...runTexts(body))).toEqual(["eggfine/hypergo#9585"]); // also below its first line, and nobody else's words
  expect(taskPrs({ pr: "a/b#1", prs: "a/b#1,c/d#2", title: url }, url)).toEqual(["a/b#1", "c/d#2"]);
  expect(addTaskPrs(undefined, [url, "a/b#3", 7, "nonsense"], "https://github.com/x/y/pull/1")).toBe("eggfine/hypergo#9585,a/b#3");
  expect(addTaskPrs("a/b#3", undefined, url)).toBe("a/b#3,eggfine/hypergo#9585"); // kept over runs
  // it said there is none: the links in its text are other tasks' work
  expect(addTaskPrs(undefined, [], url)).toBe("none");
  expect(taskPrs({ title: url, prs: "none" }, url)).toEqual([]);
  expect(addTaskPrs("none", [url], "")).toBe("eggfine/hypergo#9585");
  expect(addTaskPrs("a/b#3", [], url)).toBe("a/b#3");
  // a list that names nothing is no list
  expect(addTaskPrs(undefined, ["#9"], url)).toBe("eggfine/hypergo#9585");
  expect(addTaskPrs(undefined, [{ url }], "done")).toBeUndefined();
  // nobody said, and the text links many: a digest
  const many = [1, 2, 3, 4].map((n) => `https://github.com/a/b/pull/${n}`).join(" ");
  expect(addTaskPrs(undefined, undefined, many)).toBeUndefined();
  expect(taskPrs({ title: "Daily digest" }, many)).toEqual([]);
});

const clean = () => { for (const d of ["tasks", "reviews"]) rmSync(P(d), { recursive: true, force: true }); resetPrCacheForTest(); };
beforeEach(clean);
afterAll(() => { clean(); setPrRunners({}); });

const node = (number: number, author: string, headRefName: string) => ({
  number, url: `https://github.com/eggfine/hypergo/pull/${number}`, title: `pr ${number}`, body: "", isDraft: false, state: "OPEN",
  createdAt: "2026-12-27T00:00:00Z", updatedAt: "2026-12-28T05:00:00Z", baseRefName: "main", headRefName, headRefOid: "aaaaaaaa11111111",
  mergeable: "MERGEABLE", author: { login: author }, repository: { nameWithOwner: "eggfine/hypergo" }, labels: { nodes: [] },
});
const load = async (...nodes: unknown[]) => {
  setPrRunners({ gh: async () => ({ code: 0, err: "", out: JSON.stringify({ data: { rateLimit: { remaining: 4990, cost: 1 }, r0: { pullRequests: { nodes } } } }) }) });
  const s = await refreshPrSnapshot({ owner: { github: "eggfine" }, github: { repos: ["eggfine/hypergo"] } }, { force: true });
  return (n: number) => (s.items.find((x) => x.number === n)?.linkedTasks ?? []).map((t) => t.id);
};

test("a finished task stays on its PR however many tasks finished, whatever their ids", async () => {
  writeDoc(P("tasks", "done", "T-8001.md"), { id: "T-8001", title: "fix it", prs: "eggfine/hypergo#10" }, "x");
  for (let i = 0; i < 150; i++) writeDoc(P("tasks", "done", `T-J8${String(i).padStart(3, "0")}.md`), { id: `T-J8${String(i).padStart(3, "0")}`, title: "other" }, "x");
  writeDoc(P("tasks", "active", "T-8004.md"), { id: "T-8004", title: "triage", prs: "none" }, "looks at https://github.com/eggfine/hypergo/pull/10");
  const on = await load(node(10, "alice", "fix"));
  expect(on(10)).toEqual(["T-8001"]);
});

test("a PR finds the task whose branch it is, only on the owner's PRs, and the tasks that reviewed it", async () => {
  writeDoc(P("tasks", "active", "T-8002.md"), { id: "T-8002", title: "in progress, no result yet" }, "x");
  writeDoc(P("tasks", "done", "T-8003.md"), { id: "T-8003", title: "review round" }, "x");
  utimesSync(P("tasks", "done", "T-8003.md"), new Date("2026-01-01"), new Date("2026-01-01")); // past the search, named by the ledger
  mkdirSync(P("reviews"), { recursive: true });
  writeFileSync(P("reviews", "eggfine__hypergo#11.md"), "# eggfine/hypergo#11\n\n## 2026-12-28 T-8003 head `aaaaaaaa1` ✅ Approve\n\nfine\n");
  const on = await load(node(11, "eggfine", "agent/T-8002-fix"), node(12, "mallory", "agent/T-8002-fix"), node(13, "eggfine", "agent/T-80021-fix"));
  expect(on(11)).toEqual(["T-8002", "T-8003"]);
  expect(on(12)).toEqual([]);
  expect(on(13)).toEqual([]);
});

test("a digest is on none of the PRs it lists, and a branch of another team's task finds no task of this one", async () => {
  const url = (n: number) => `https://github.com/eggfine/hypergo/pull/${n}`;
  const run = (text: string) => `\n\n## Run 2026-12-28T10:00:00Z · studio · claude\n**done** — ${text}\n`;
  writeDoc(P("tasks", "done", "T-8005.md"), { id: "T-8005", title: "Daily report" }, `Sum up the day.${run([14, 15, 16, 17, 18].map(url).join(" "))}`);
  writeDoc(P("tasks", "done", "T-8006.md"), { id: "T-8006", title: "look into it" }, `Look at ${url(14)}${run("nothing to do")}`);
  writeDoc(P("tasks", "active", "T-8007.md"), { id: "T-8007", title: "something else", created: "2026-12-28T00:00:00Z" }, "x");
  const on = await load(node(14, "alice", "fix"), node(15, "eggfine", "agent/T-8007-fix"));
  expect(on(14)).toEqual(["T-8006"]); // its request names it
  expect(on(15)).toEqual([]); // opened the day before this T-8007 was made
});

test("a PR carries the reports of the tasks it shows, not of every task that ever named it", async () => {
  for (let i = 10; i < 40; i++) writeDoc(P("tasks", "done", `T-81${i}.md`), { id: `T-81${i}`, title: "round", prs: "eggfine/hypergo#19", finished: `2026-12-27T00:${i}:00Z` }, `see reports/T-81${i}/notes.md${i % 20 === 15 ? " and reports/plan.md" : ""}`);
  await load(node(19, "alice", "fix"));
  const reports = (await refreshPrSnapshot({ owner: { github: "eggfine" }, github: { repos: ["eggfine/hypergo"] } }, { force: true })).items.find((x) => x.number === 19)!.privateReports ?? [];
  expect(reports.map((r) => r.path)).toEqual(Array.from({ length: 10 }, (_, i) => [`reports/T-81${30 + i}/notes.md`, ...(i === 5 ? ["reports/plan.md"] : [])]).flat()); // the plan, though an older task named it first
  expect(Object.keys(reports[0])).not.toContain("taskId");
});
