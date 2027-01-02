// What the chat assistant sees before it decides (brain.ts `context`) and what it can look up in one call: tasks as they stand, GitHub
// as lists, the message the owner replied to, earlier pictures, and memory that is about the project in question.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Model, context, localStore, relevantMemory, think } from "../src/brain";
import { githubList, openPrReader } from "../src/github-list";
import { appendEvent, recentPicture } from "../src/server";
import { type FileRow, type ToolStore, fullRepo, runTool, taskBrief } from "../cloud/src/tools";

/** A data repo of these files. */
const files = (all: Record<string, string>, more: Partial<ToolStore> = {}): ToolStore => {
  const row = (path: string): FileRow => ({ path, text: all[path]!, updated: "2026-11-20T10:00:00Z" });
  return { read: (p) => (all[p] === undefined ? null : row(p)), list: (d) => Object.keys(all).filter((p) => p.startsWith(d)).map(row), status: () => ({}), events: () => [], lastSeq: () => 0, act: async () => ({ ok: true }), ...more };
};
const TASK = `---
id: T-0601
title: Sort the cities
agent: lead
prs: acme/atlas#4,acme/atlas#9
---
> Sort the cities

## Run 2026-11-20T08:00:00Z · pc · claude
**waiting** — Two of three lists
are sorted: https://github.com/acme/atlas/pull/9

## Owner follow-up 2026-11-20T09:00:00Z
> Rivers too
> and lakes

Woken from waiting by the owner's message above: act on it now.
`;
const PROJECTS = `# Projects\n\n| name | where | notes |\n|---|---|---|\n| Atlas | https://github.com/acme/atlas | maps |\n| Ferry | https://github.com/acme/ferry-times | timetables |\n`;

test("a task is shown as it stands: what its last run reported, what the owner last added, its pull requests", () => {
  expect(taskBrief(TASK)).toEqual({ now: "waiting: Two of three lists are sorted: https://github.com/acme/atlas/pull/9", added: "Rivers too and lakes", prs: ["acme/atlas#4", "acme/atlas#9"] });
  expect(taskBrief("---\nid: T-0602\ntitle: New\n---\nAsked.\n")).toEqual({ now: "", added: "", prs: [] });
  const c = context(files({ "tasks/active/T-0601.md": TASK }), { text: "how far are the lakes" });
  expect(c).toContain("Sort the cities\n    the owner last added: Rivers too and lakes\n    waiting: Two of three lists are sorted");
  expect(c).toContain("\n    PRs: acme/atlas#4 acme/atlas#9");
});

const pr = (number: number, more: object = {}) => ({ number, title: `Change ${number}`, state: "OPEN", headRefName: `b-${number}`, author: { login: "ada" }, repository: { nameWithOwner: "acme/atlas" }, updatedAt: "2026-11-20T10:00:00Z", ...more });

test("the open pull requests are all in view, with the time they were read, and GitHub is asked at most once in ten minutes", async () => {
  let asked = 0, now = Date.parse("2026-11-20T10:00:00Z"), down = false;
  const read = openPrReader(async () => { asked++; return down ? null : { mine: { issueCount: 41, nodes: Array.from({ length: 40 }, (_, i) => pr(i + 16)) }, others: { issueCount: 1, nodes: [pr(3, { isDraft: true, author: { login: "bo" } })] } }; }, () => now);
  const first = await read(), c = context(files({}, { openPrs: first }), { text: "merge all of them" });
  expect(c).toContain("- acme/atlas, 41 open: #55 Change 55; #54 Change 54;");
  expect(c).toContain("#16 Change 16; #3 Change 3 (draft) (by bo, not the owner)\n(1 more)");
  expect(context(files({}, { openPrs: { ...first, at: Date.now() - 3 * 86_400_000 } }), { text: "x" })).toMatch(/GitHub cannot be read just now: this is from \d{4}-\d\d-\d\d \d\d:\d\d and may be out of date/);
  await read(); expect(asked).toBe(1);
  now += 11 * 60_000; down = true;
  expect(await read()).toEqual(first); // the list before, with its own time
  expect(asked).toBe(2);
  const never = await openPrReader(async () => null, () => now)();
  expect(context(files({}, { openPrs: never }), { text: "x" })).toContain("GitHub could not be read just now");
});

test("a slow GitHub does not hold the message up, and its answer is there for the next one", async () => {
  let go = (_: unknown) => {};
  const read = openPrReader(() => new Promise((ok) => { go = ok; }), Date.now, 5);
  expect((await read()).failed).toBe(true);
  go({ mine: { issueCount: 1, nodes: [pr(7)] } });
  await Bun.sleep(1);
  expect((await read()).rows.map((r) => r.number)).toEqual([7]);
});

test("github_list: one call for a whole repository or for all the owner opened, in one query", async () => {
  const queries: string[] = [];
  const ask = async (q: string) => { queries.push(q); return /refs\(/.test(q)
    ? { repository: { defaultBranchRef: { name: "main" }, refs: { totalCount: 3, nodes: [{ name: "main", target: {} }, { name: "b-9", target: { committedDate: "2026-11-19T08:00:00Z", messageHeadline: "Sort rivers" }, associatedPullRequests: { nodes: [{ number: 8, state: "CLOSED" }, { number: 9, state: "OPEN" }] } }, { name: "try-ci", target: {}, associatedPullRequests: { nodes: [] } }] } } }
    : /search\(/.test(q) ? { search: { issueCount: 2, nodes: [pr(9, { reviewDecision: "CHANGES_REQUESTED", mergeable: "CONFLICTING", commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } })] } } : /nope/.test(q) ? { repository: null } : { repository: { list: { totalCount: 1, nodes: [pr(4, { state: "MERGED" })] } } }; };
  const st = files({ "memory/projects.md": PROJECTS }, { githubList: (q) => githubList(q, ask) });
  const list = async (a: object) => { const r = await runTool(st, "github_list", a); return r.ok ? r.data : r.error; };
  expect(await list({ kind: "branch", repo: "Atlas" })).toMatchObject({ repo: "acme/atlas", total: 3, rows: [expect.stringContaining("main: the default branch"), 'b-9: #9 open, last commit 2026-11-19 "Sort rivers"', expect.stringContaining("try-ci: no pull request")] });
  expect(await list({ kind: "pr" })).toMatchObject({ total: 2, rows: ["acme/atlas#9 Change 9 [open, changes requested, conflicts, checks failure] b-9, by ada, updated 11-20T10:00"] });
  expect(await list({ kind: "pr", repo: "acme/atlas", state: "merged" })).toMatchObject({ state: "merged", rows: [expect.stringContaining("#4 Change 4 [merged]")] });
  expect(queries.length).toBe(3);
  expect(queries[1]).toContain("is:pr is:open archived:false author:@me");
  expect(queries[2]).toContain("states: [MERGED]");
  expect(await list({ kind: "pr", repo: "acme/nope" })).toContain("acme/nope not found");
  expect(await list({ kind: "branch" })).toContain("repo must be owner/name");
  expect(await list({ kind: "stars" })).toContain("kind must be");
  expect([fullRepo(st, "ferry-times"), fullRepo(st, "https://github.com/acme/x.git"), fullRepo(st, "x"), fullRepo(st, "")]).toEqual(["acme/ferry-times", "acme/x", null, undefined]);
});

test("what the owner replied to is there in full, a card with what it says", () => {
  const long = `Done.\n${"The first list is sorted. ".repeat(60)}\n7. The lakes have no names.`;
  const ev = (ref: string, from: string, text: string, more = {}) => ({ seq: 1, ev: { id: "e", ts: "2026-11-20T10:00:00Z", from, kind: "notice", text, ref, ...more } });
  const st = files({ "decisions/open/D-0601.md": "---\nid: D-0601\ntask: T-0601\nquestion: Which order?\n---\n## Context\nBy name or by size.\n" },
    { events: () => [ev("T-0601", "lead", "Started."), ev("T-0601", "lead", long), ev("T-0601", "owner", "hm"), ev("T-0601", "hub", "Passed on to T-0601.", { kind: "system", assistant: true }), ev("T-0602", "lead", "other")], lastSeq: () => 4 });
  const c = context(st, { text: "what about 7", replyTo: "T-0601" });
  expect(c).toContain("message about T-0601. The newest one, in full:\n> Done.");
  expect(c).toContain("> 7. The lakes have no names.");
  expect(context(st, { text: "by size", replyTo: "D-0601" })).toContain('(task T-0601: "Which order?"). What the card says:\n> By name or by size.');
});

test("memory: what shares the rarer words first, and nothing that is only about another project", () => {
  const st = files({ "memory/projects.md": PROJECTS, "memory/taste.md": ["# Taste", "- Atlas: the legend stays small", "- Ferry: the legend is a table", "- Every screen has a legend", "- Every screen has a back button", "- Every list can be sorted", "- Ferryman: the legend covers the lakes"].join("\n"), "memory/experiments.md": "- Atlas legend: keep until May\n" });
  const got = relevantMemory(st, "the legend in Atlas covers the lakes");
  expect(got).toContain("memory/taste.md: - Atlas: the legend stays small");
  expect(got.join("\n")).not.toMatch(/Ferry:|May|back button/);
  expect(got.join("\n")).toContain("Ferryman"); // not the project Ferry
  expect(context(st, { text: "the legend in Atlas" })).toContain("The owner's projects:\n| Atlas | https://github.com/acme/atlas | maps |");
  expect(relevantMemory(st, "ok")).toEqual([]);
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const ROOT = join(process.env.TMPDIR ?? "/tmp", `pictures-${crypto.randomUUID()}`);
beforeAll(() => mkdirSync(join(ROOT, "m1"), { recursive: true }));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

test("a picture from earlier in the day can be looked at again, by the name the conversation gives it", async () => {
  writeFileSync(join(ROOT, "m1", "1700000000000-lake.png"), PNG);
  appendEvent({ from: "owner", kind: "owner", text: "look", attachments: ["/media/1700000000000-lake.png"] });
  expect(recentPicture("lake.png", ROOT)).toEqual({ type: "image/png", data: PNG.toString("base64") });
  expect(recentPicture("../lake.png", ROOT)).toBeNull();
  expect(recentPicture("sea.png", ROOT)).toBeNull(); // never sent
  const seen: [string, number][] = [], turns = ['{"calls":[{"tool":"see_picture","args":{"name":"lake.png"}}],"reply":""}', '{"calls":[],"reply":"The lake is cut off."}'];
  const model: Model = { open: async () => ({ send: async (t, p = []) => { seen.push([t, p.length]); return turns.shift()!; }, close() {} }) };
  const st = localStore({ acts: {}, status: () => ({}), feed: () => [], picture: (n) => recentPicture(n, ROOT) });
  const out = await think({ text: "and in the one from this morning?" }, st, model, () => {});
  expect(out.reply).toBe("The lake is cut off.");
  expect(seen.map((s) => s[1])).toEqual([0, 1]);
  expect(seen[1]![0]).not.toContain(PNG.toString("base64").slice(0, 20)); // as a picture, not as text
});
