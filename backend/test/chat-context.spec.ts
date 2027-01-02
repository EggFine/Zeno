// What the chat assistant sees before it decides (brain.ts `context`) and what it can look up in one call: tasks as they stand, GitHub
// as lists, the message the owner replied to, earlier pictures, and memory that is about the project in question.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Model, context, localStore, relevantMemory, think } from "../src/brain";
import { githubList, openPrReader, standing } from "../src/github-list";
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

const scripted = (turns: string[]): Model & { seen: string[] } => { const seen: string[] = []; return { seen, open: async () => ({ send: async (t) => { seen.push(t); return turns.shift() ?? "{}"; }, close() {} }) }; };
const say = (reply: string, ...calls: [string, object][]) => JSON.stringify({ calls: calls.map(([tool, args]) => ({ tool, args })), reply });

test("before a merge, a release or a clean-up goes out, the assistant sees what it would touch, and the list goes along", async () => {
  const did: any[] = [], asked: string[] = [];
  const st = files({ "memory/projects.md": PROJECTS, "tasks/active/T-0601.md": TASK.replace("prs:", "repo: acme/atlas\nprs:") }, { act: async (op) => { did.push(op); return { ok: true }; },
    standing: async (r) => { asked.push(r); return `${r}, 3 open pull requests: #1 Lakes; #2 Rivers; #3 Seas\nbranches without an open pull request that have commits main has not: try-ci (1 commits, last "probe")`; } });
  const m = scripted([say("Merging #3.", ["amend_task", { id: "T-0601", text: "merge #3" }]), say("In: #1 to #3. Out: try-ci, a CI trial.", ["amend_task", { id: "T-0601", text: "#1 to #3, without try-ci" }])]), posted: string[] = [];
  const out = await think({ text: "merge all branches and release 1.2" }, st, m, (r) => posted.push(r));
  expect(asked).toEqual(["acme/atlas"]);
  expect(m.seen[1]).toContain("Nothing was done yet");
  expect(m.seen[1]).toContain("#1 Lakes; #2 Rivers; #3 Seas");
  expect(posted).toEqual(["In: #1 to #3. Out: try-ci, a CI trial."]); // what it said before it had seen the list never showed
  expect(did).toEqual([expect.objectContaining({ tool: "amend_task", text: "#1 to #3, without try-ci", facts: expect.stringContaining('try-ci (1 commits, last "probe")') })]);
  expect(out.rounds).toBe(2);
  // named by the project, for new work; a repository that cannot be read does not lose the message
  const n = scripted([say("", ["create_task", { title: "Release Ferry" }]), say("", ["create_task", { title: "Release Ferry" }])]);
  await think({ text: "发版 Ferry" }, { ...st, facts: undefined, standing: async (r) => { throw new Error(`${r} is gone`); } }, n, () => {});
  expect(n.seen[1]).toContain("acme/ferry-times: not read (acme/ferry-times is gone). List it before anything");
  expect(did.at(-1)).toMatchObject({ tool: "create_task", title: "Release Ferry" });
  // other work is sent at once
  for (const text of ["sort the lakes too", "the merged list looks wrong"]) {
    const k = scripted([say("", ["amend_task", { id: "T-0601", text }])]);
    await think({ text }, { ...st, facts: undefined }, k, () => {});
    expect(k.seen.length).toBe(1);
  }
  expect(did.at(-1).facts).toBeUndefined();
  // however it is said
  for (const text of ["I want all of these merged", "delete the old, already merged branches", "squash them all into main", "tag v1.2", "把没用的分支都删了", "把 PR 都合了", "全部合入 main"]) {
    const k = scripted([say("", ["amend_task", { id: "T-0601", text }]), say("", ["amend_task", { id: "T-0601", text }])]);
    await think({ text }, { ...st, facts: undefined }, k, () => {});
    expect([text, k.seen.length]).toEqual([text, 2]);
  }
  // a list goes along with the work on its repository only, and a project is a word of its own ("start" is not Art)
  const art = files({ "memory/projects.md": PROJECTS.replace("| Ferry |", "| Art | https://github.com/acme/art.git | a |\n| Ferry |") }, { act: st.act, standing: st.standing });
  const two = say("", ["create_task", { title: "Merge Atlas", repo: "acme/atlas" }], ["create_task", { title: "Start the import" }]);
  asked.length = 0; did.length = 0;
  await think({ text: "merge Atlas and start the import" }, art, scripted([two, two]), () => {});
  expect([asked, did.map((d) => [d.title, !!d.facts])]).toEqual([["acme/atlas"], [["Merge Atlas", true], ["Start the import", false]]]);
  await think({ text: "merge Art" }, { ...art, facts: undefined }, scripted([say("", ["create_task", { title: "Merge" }]), say("", ["create_task", { title: "Merge" }])]), () => {});
  expect(asked.at(-1)).toBe("acme/art");
  // the repository of a task that only its pull requests tell
  await think({ text: "merge it" }, { ...st, ...files({ "tasks/active/T-0601.md": TASK }, { act: st.act, standing: st.standing }), facts: undefined }, scripted([say("", ["amend_task", { id: "T-0601", text: "go" }])]), () => {});
  expect(asked.at(-1)).toBe("acme/atlas");
  // what goes on about a merge asked for just before needs the list again, whatever its words
  const before = [{ at: "10:00", text: "merge all branches", did: [{ tool: "amend_task", id: "T-0601" }] }], all = say("", ["amend_task", { id: "T-0601", text: "every one" }]);
  const k = scripted([all, all]);
  await think({ text: "I said every one there is", before }, { ...st, facts: undefined }, k, () => {});
  expect(k.seen[1]).toContain("#1 Lakes; #2 Rivers; #3 Seas");
});

test("a fourth repository is not read, and the work on it says so", async () => {
  const did: any[] = [], asked: string[] = [];
  const st = files({}, { act: async (op) => { did.push(op); return { ok: true, id: `T-09${did.length}` }; }, standing: async (r) => { asked.push(r); return `${r}: its list`; } });
  const all = say("", ...["a", "b", "c", "d"].map((x): [string, any] => ["create_task", { title: `Merge ${x}`, repo: `acme/${x}` }]));
  await think({ text: "merge all four" }, st, scripted([all, all]), () => {});
  expect(asked).toEqual(["acme/a", "acme/b", "acme/c"]);
  expect(did.map((d) => d.facts)).toEqual(["acme/a: its list", "acme/b: its list", "acme/c: its list", "Not read: acme/d. List them before anything is merged, released or deleted there"]);
});

test("which words ask for the list first", async () => {
  const listed = async (text: string) => {
    let n = 0; const go = say("", ["create_task", { title: "Go on", repo: "acme/atlas" }]);
    await think({ text }, files({}, { act: async () => ({ ok: true, id: "T-0900" }), standing: async (r) => { n++; return r; } }), scripted([go, go]), () => {});
    return n > 0;
  };
  for (const t of ["把它并到主分支", "推到 main", "推送到 master", "发 2.4 吧", "发版", "发一版", "发个新版", "push it all to main", "land the lakes one", "roll it out", "cut a release", "drop the old branches", "get rid of the test branches"]) expect([t, await listed(t)]).toEqual([t, true]);
  for (const t of ["整合一下说明", "并进行测试", "推进主要工作", "update the landing page", "write the release notes", "drop the second column"]) expect([t, await listed(t)]).toEqual([t, false]);
});

test("before a task is stopped, the assistant sees which one it is and what goes with it", async () => {
  const did: any[] = [], st = files({ "tasks/active/T-0601.md": TASK.replace("prs:", "children: T-0603\nprs:") }, { act: async (op) => { did.push(op); return { ok: true }; } });
  const m = scripted([say("Stopped.", ["cancel_task", { id: "T-0601" }]), say("Do you mean T-0601, the cities?")]), posted: string[] = [];
  await think({ text: "drop that" }, st, m, (r) => posted.push(r));
  expect(m.seen[1]).toContain('T-0601 "Sort the cities", which reported waiting: Two of three lists');
  expect(m.seen[1]).toContain("its sub-tasks T-0603 stop too");
  expect([did, posted]).toEqual([[], ["Do you mean T-0601, the cities?"]]);
});

test("the list of a repository: what is open, what is only a branch, what is in already; elsewhere only the owner's own", async () => {
  const branch = (name: string, behindBy: number, open = 0, mergedAt = "", into = "main") => ({ name, target: { oid: `${name}-now`, messageHeadline: `On ${name}` }, compare: { behindBy }, open: { totalCount: open }, merged: { nodes: mergedAt ? [{ number: 2, headRefOid: mergedAt, baseRefName: into }] : [] } });
  // "squashed" has commits of its own, and the pull request it was merged with had them all; "more" went on after its merge;
  // "stacked" went into another feature branch, which is not main
  const ask = (permission: string, refs = true) => async (q: string) => ({ repository: /refs\(/.test(q) ? refs ? { defaultBranchRef: { name: "main" }, refs: { totalCount: 7, nodes: [branch("main", 0), branch("b-4", 2, 1), branch("try-ci", 1), branch("old", 0), branch("squashed", 3, 0, "squashed-now"), branch("more", 1, 0, "more-before"), branch("stacked", 2, 0, "stacked-now", "b-4")] } } : null
    : { nameWithOwner: "acme/atlas", viewerPermission: permission, releases: { nodes: [{ tagName: "v2", isDraft: true }, { tagName: "v1", isPrerelease: true, publishedAt: "2026-11-01T08:00:00Z" }] }, pullRequests: { totalCount: 2, nodes: [pr(4, { isDraft: true, viewerDidAuthor: true }), pr(5)] } } });
  expect((await standing("acme/atlas", ask("ADMIN"))).split("\n")).toEqual(["acme/atlas, 2 open pull requests: #4 Change 4 (draft); #5 Change 5 (by ada, not the owner)",
    'branches without an open pull request that have commits main has not: try-ci (1 commits, last "On try-ci"); more (1 commits, last "On more"; #2 from it was merged, this is newer); stacked (2 commits, last "On stacked")', "branches already merged into main: old, squashed", "last release: v1 (pre-release), 2026-11-01"]);
  expect((await standing("acme/atlas", ask("READ"))).split("\n")).toEqual(["acme/atlas, 1 open pull requests of the owner's: #4 Change 4 (draft)", "last release: v1 (pre-release), 2026-11-01"]);
  await expect(standing("acme/atlas", async () => null)).rejects.toThrow("not reachable");
  const half = await standing("acme/atlas", ask("ADMIN", false)); // what could not be read is not "none"
  expect(half).toContain("branches: GitHub did not give them just now"); expect(half).not.toContain("none");
  await expect(standing("acme/atlas", () => new Promise(() => {}), 5)).rejects.toThrow("took too long");
  // the branches are the slow half: late or failed, they leave the pull requests in the list
  const full = ask("ADMIN");
  for (const late of [() => new Promise<any>(() => {}), async () => { throw new Error("502"); }]) {
    const some = await standing("acme/atlas", (q) => (/refs\(/.test(q) ? late() : full(q)), 20);
    expect(some).toContain("#4 Change 4 (draft)"); expect(some).toContain("branches: GitHub did not give them just now");
  }
});

test("what was looked up for the message before is there for the next one, with its time", () => {
  const c = context(files({}), { text: "and the second one?", known: [{ at: "10:52", call: 'github_list({"kind":"pr"})', result: '{"rows":["#4 Lakes","#5 Rivers"]}' }] });
  expect(c).toContain('- [10:52] github_list({"kind":"pr"}) → {"rows":["#4 Lakes","#5 Rivers"]}');
  expect(c).toContain("as it was then; look again when it decides something");
});
