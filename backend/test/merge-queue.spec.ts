import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filterPrs, prCounts, prLedgerRejection } from "../../src/state/prs";
import { P, list, readDoc, writeDoc } from "../src/core";
import { classifyRefusal, dropMergeEntry, headChange, mergeEntries, mergeEntry, putMergeEntry, resetMergeQueueForTest } from "../src/merge-queue";
import { dispatchPrAction, getPrSnapshot, hydratePrDetail, onPrsChanged, ownerMergePr, ownerOverridePr, refreshPrSnapshot, resetPrCacheForTest, runBounded, runMergeQueue, setPrRunners } from "../src/prs";

const work = mkdtempSync(join(tmpdir(), "zeno-mq-")); // a checkout of the repo, for its place only: git is faked below
Bun.spawnSync(["git", "init", "-q", join(work, "nsh")]);
Bun.spawnSync(["git", "-C", join(work, "nsh"), "remote", "add", "origin", "https://github.com/longbridge/nsh.git"]);
afterAll(() => rmSync(work, { recursive: true, force: true }));
const cfg = { resources: { work_dirs: [work] } };
const HEAD = "a".repeat(40), NEXT = "b".repeat(40), REPO = "longbridge/nsh";
const LATER = () => Date.now() + 86_400_000;
type Live = { state: string; mergeable: string; headRefOid: string; isDraft?: boolean; title?: string; baseRefName?: string; reviews?: { state: string; submittedAt: string; author: { login: string }; body?: string }[] };
let live: Live;
let refusals: string[]; // answers of the next `gh pr merge` calls; empty = it works
let merges: string[][];
let pushed: "base-only" | "resolved" | "new-work" | "unknown"; // what git finds between the approved commit and the head

const input = (number = 1, over = {}) => ({ repo: REPO, number, headSha: HEAD, method: "squash" as const, subject: `Fix it (#${number})`, body: "Why", ...over });
const openTasks = () => list(P("tasks", "inbox"), /^T-.*\.md$/).filter((p) => readDoc(p).meta.pr_action === "resolve_conflict_and_merge");

// Every test here runs against this fake, never real git: `work/nsh` names a real remote only for its shape, and a
// real `git fetch` there pulls the whole longbridge/nsh repo. `setPrRunners` replaces BOTH runners, so a test that
// overrides just `gh` must pass this one back too, or git falls through to the real thing and the fetch hangs.
const fakeGit = async (_: string, args: string[]) => {
  if (pushed === "unknown") return { code: 1, out: "", err: "" };
  const [own, base, tree] = ["1".repeat(40), "2".repeat(40), "3".repeat(40)];
  const out = args[0] === "rev-list" ? `${live.headRefOid} ${own}${pushed === "new-work" ? "" : ` ${base}`}\n`
    : args[0] === "rev-parse" ? tree : args[0] === "merge-tree" ? (pushed === "base-only" ? tree : base) : "";
  return { code: 0, out, err: "" };
};

beforeEach(() => {
  resetPrCacheForTest();
  for (const d of ["inbox", "active", "waiting", "blocked", "done", "failed"]) {
    mkdirSync(P("tasks", d), { recursive: true });
    // the data dir is shared by all spec files, and a self-update reorders them: what ran before may have left tasks
    for (const p of list(P("tasks", d), /^T-.*\.md$/)) rmSync(p, { force: true });
  }
  for (const d of ["open", "closed"]) mkdirSync(P("decisions", d), { recursive: true });
  mkdirSync(P("journal"), { recursive: true });
  live = { state: "OPEN", mergeable: "MERGEABLE", headRefOid: HEAD };
  refusals = []; merges = []; pushed = "resolved";
  setPrRunners({
    gh: async (args) => {
      if (args[1] === "view") return { code: 0, out: JSON.stringify({ isDraft: false, title: "Fix it", baseRefName: "main", ...live }), err: "" };
      if (args[0] === "pr" && args[1] === "merge") {
        merges.push(args);
        const err = refusals.shift();
        return err ? { code: 1, out: "", err } : { code: 0, out: "", err: "" };
      }
      return { code: 0, out: "{}", err: "" };
    },
    git: fakeGit,
  });
});
afterEach(() => {
  setPrRunners({});
  resetPrCacheForTest();
  for (const d of ["inbox", "active", "done", "failed"]) for (const p of list(P("tasks", d), /^T-.*\.md$/)) rmSync(p, { force: true });
});

/** The agent's run ends: what the runner writes. */
function finish(taskId: string, summary: string, folder = "done") {
  const from = P("tasks", "inbox", `${taskId}.md`), { meta, body } = readDoc(from);
  writeDoc(from, meta, `${body}\n\n## Run 2026-12-29T05:00:00Z · box · claude\n**${folder}** — ${summary}\n`);
  renameSync(from, P("tasks", folder, `${taskId}.md`));
}

describe("a merge the owner asked for", () => {
  test("Resolve & merge while an agent is on the conflicts waits for that agent, and starts no second one", async () => {
    live.mergeable = "CONFLICTING";
    const first = await dispatchPrAction(cfg, { repo: REPO, number: 1, action: "resolve_conflict", headSha: HEAD });
    const second = await dispatchPrAction(cfg, { repo: REPO, number: 1, action: "resolve_conflict_and_merge", headSha: HEAD });
    if (!first.ok || !second.ok) throw new Error("not dispatched");
    expect(second).toMatchObject({ reused: true, taskId: first.taskId });
    await runMergeQueue(cfg, {}, LATER());
    expect(list(P("tasks", "inbox"), /^T-.*\.md$/).length).toBe(1);
    expect(mergeEntry(`${REPO}#1`)).toMatchObject({ state: "resolving", rounds: 0 });
    // pushed, with conflicts resolved by hand: an agent checks that, and what it hands over goes in
    live = { ...live, mergeable: "MERGEABLE", headRefOid: NEXT };
    await runMergeQueue(cfg, {}, LATER());
    expect(merges.length).toBe(0);
    const check = mergeEntry(`${REPO}#1`)!.taskId!;
    expect(check).not.toBe(first.taskId);
    finish(check, `Checked. merge-head: ${NEXT}`);
    await runMergeQueue(cfg, {}, LATER());
    expect(merges.length).toBe(1);
  });

  test("is tried again by itself after the base branch moved", async () => {
    refusals = ["GraphQL: Base branch was modified. Review and try the merge again. (mergePullRequest)"];
    const r = await ownerMergePr(cfg, input());
    expect(r).toMatchObject({ ok: true, waiting: true });
    expect(getPrSnapshot().ops?.[0]).toMatchObject({ kind: "merge", state: "done" });
    await runMergeQueue(cfg, {}, LATER());
    expect(merges.length).toBe(2);
    expect(merges[1]).toEqual(merges[0]); // with the owner's own commit message
    expect(mergeEntries()).toEqual([]);
  });

  test("waits its turn instead of hammering, and goes on for as long as GitHub is not ready", async () => {
    refusals = Array(20).fill("X Pull request #1 is not mergeable: the base branch policy prohibits the merge.");
    await ownerMergePr(cfg, input());
    await runMergeQueue(cfg, {});
    expect(merges.length).toBe(1); // not due yet
    for (let i = 0; i < 20; i++) await runMergeQueue(cfg, {}, LATER());
    expect(mergeEntries()).toEqual([]);
  });

  test("presses in one repository are merged one after another", async () => {
    let now = 0, most = 0;
    setPrRunners({ gh: async (args) => {
      if (args[1] === "view") return { code: 0, out: JSON.stringify({ title: "Fix it", ...live }), err: "" };
      if (args[1] === "merge") { most = Math.max(most, ++now); await Bun.sleep(5); now--; }
      return { code: 0, out: "", err: "" };
    }, git: fakeGit });
    const all = await Promise.all([1, 2, 3].map((n) => ownerMergePr(cfg, input(n))));
    expect(all.every((r) => r.ok && !r.waiting)).toBe(true);
    expect(most).toBe(1);
  });

  test("conflicts go to an agent, and the commit it hands over is merged, also when it conflicts again", async () => {
    live.mergeable = "CONFLICTING";
    const r = await ownerMergePr(cfg, input());
    expect(r).toMatchObject({ ok: true, waiting: true });
    const first = mergeEntry(`${REPO}#1`)!;
    expect(first).toMatchObject({ state: "resolving", rounds: 1 });
    const task = readDoc(P("tasks", "inbox", `${first.taskId}.md`));
    expect(task.meta.gate_override).toBeUndefined(); // reads outside code: it may not merge
    expect(task.body).toContain("merge-head:");

    await runMergeQueue(cfg, {}, LATER()); // still working
    expect(openTasks().length).toBe(1);
    live = { state: "OPEN", mergeable: "CONFLICTING", headRefOid: NEXT }; // main moved on while it worked
    finish(first.taskId!, `Resolved. merge-head: ${NEXT}`);
    await runMergeQueue(cfg, {}, LATER());
    const second = mergeEntry(`${REPO}#1`)!;
    expect(second).toMatchObject({ rounds: 2, headSha: NEXT });
    expect(second.taskId).not.toBe(first.taskId);

    const last = "c".repeat(40);
    live = { state: "OPEN", mergeable: "MERGEABLE", headRefOid: last };
    finish(second.taskId!, `Resolved. merge-head: ${last}`);
    await runMergeQueue(cfg, {}, LATER());
    expect(merges.length).toBe(1);
    expect(merges[0].join(" ")).toContain(`--match-head-commit ${last} --subject Fix it (#1) --body Why`);
    expect(mergeEntries()).toEqual([]);
  });

  test("an agent that hands over no commit stops the merge and the owner is told", async () => {
    live.mergeable = "CONFLICTING";
    await ownerMergePr(cfg, input());
    const id = mergeEntry(`${REPO}#1`)!.taskId!;
    live.mergeable = "MERGEABLE";
    finish(id, "The merge hides a new network call, do not merge.");
    const notices: string[] = [];
    await runMergeQueue(cfg, { onNotice: (t) => notices.push(t) }, LATER());
    expect(merges).toEqual([]);
    expect(mergeEntry(`${REPO}#1`)).toMatchObject({ state: "held" });
    expect(notices.length).toBe(1);
    await runMergeQueue(cfg, { onNotice: (t) => notices.push(t) }, LATER());
    expect(notices.length).toBe(1);
  });

  test("its refusal survives a failed look at GitHub", async () => {
    live.mergeable = "CONFLICTING";
    await ownerMergePr(cfg, input());
    finish(mergeEntry(`${REPO}#1`)!.taskId!, "Do not merge.");
    const down = { gh: async () => ({ code: 1, out: "", err: "HTTP 502" }), git: fakeGit };
    live.mergeable = "MERGEABLE";
    setPrRunners(down);
    await runMergeQueue(cfg, {}, LATER());
    setPrRunners({ gh: async (args) => { if (args[1] === "merge") merges.push(args); return { code: 0, out: JSON.stringify({ title: "Fix it", ...live }), err: "" }; }, git: fakeGit });
    await runMergeQueue(cfg, {}, LATER());
    expect(merges).toEqual([]);
    expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
  });

  test("a head that git cannot vouch for is never merged; pressing again approves it", async () => {
    live.headRefOid = NEXT; pushed = "unknown";
    await ownerMergePr(cfg, input());
    for (let i = 0; i < 6; i++) await runMergeQueue(cfg, {}, LATER());
    expect(merges).toEqual([]);
    expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
    expect(await ownerMergePr(cfg, input(1, { headSha: NEXT }))).toMatchObject({ ok: true });
    expect(merges.length).toBe(1);
  });

  test("the base branch merged in by anyone is still what the owner approved", async () => {
    live.headRefOid = NEXT; pushed = "base-only";
    expect(await ownerMergePr(cfg, input())).toMatchObject({ ok: true });
    expect(merges[0]).toContain(NEXT);
  });

  test("a commit slipped in while the agent worked is not merged with its hand-over", async () => {
    live.mergeable = "CONFLICTING";
    await ownerMergePr(cfg, input());
    live = { state: "OPEN", mergeable: "MERGEABLE", headRefOid: NEXT }; pushed = "new-work";
    finish(mergeEntry(`${REPO}#1`)!.taskId!, `Resolved. merge-head: ${NEXT}`);
    await runMergeQueue(cfg, {}, LATER());
    expect(merges).toEqual([]);
    expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
  });

  test("a hand-resolved merge nobody vouches for is read by an agent first", async () => {
    live.headRefOid = NEXT;
    await ownerMergePr(cfg, input());
    expect(merges).toEqual([]);
    const { taskId } = mergeEntry(`${REPO}#1`)!;
    expect(readDoc(P("tasks", "inbox", `${taskId}.md`)).body).toContain("--remerge-diff");
    finish(taskId!, `Only the conflict. merge-head: ${NEXT}`);
    await runMergeQueue(cfg, {}, LATER());
    expect(merges.length).toBe(1);
  });

  test("canceling while GitHub is being asked wins", async () => {
    setPrRunners({ gh: async (args) => {
      if (args[1] === "merge") merges.push(args);
      if (args[1] === "view") await dispatchPrAction(cfg, { repo: REPO, number: 1, action: "cancel_merge" });
      return { code: 0, out: JSON.stringify({ title: "Fix it", ...live }), err: "" };
    }, git: fakeGit });
    await ownerMergePr(cfg, input());
    expect(merges).toEqual([]);
    expect(mergeEntries()).toEqual([]);
  });

  test("a failed task may still be retried; a task the owner canceled is not started again", async () => {
    live.mergeable = "CONFLICTING";
    await ownerMergePr(cfg, input());
    const id = mergeEntry(`${REPO}#1`)!.taskId!;
    finish(id, "Broke", "failed");
    await runMergeQueue(cfg, {}, LATER());
    expect(openTasks()).toEqual([]);
    mkdirSync(P("tasks", "rejected"), { recursive: true });
    renameSync(P("tasks", "failed", `${id}.md`), P("tasks", "rejected", `${id}.md`));
    await runMergeQueue(cfg, {}, LATER());
    rmSync(P("tasks", "rejected", `${id}.md`));
    expect(openTasks()).toEqual([]);
    expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
  });

  test("changes requested after the press stop it; a review the owner merged over does not", async () => {
    const no = (submittedAt: string, login = "bob") => ({ state: "CHANGES_REQUESTED", submittedAt, author: { login } });
    live.reviews = [no("2020-01-01T00:00:00Z")];
    refusals = ["HTTP 502"];
    await ownerMergePr(cfg, input(2));
    await runMergeQueue(cfg, {}, LATER());
    expect(merges.at(-1)).toContain("2");
    expect(mergeEntry(`${REPO}#2`)).toBeUndefined();
    // a second reviewer, after the press
    refusals = ["HTTP 502"];
    await ownerMergePr(cfg, input());
    live.reviews = [no("2020-01-01T00:00:00Z"), no("2099-01-01T00:00:00Z", "carol")];
    await runMergeQueue(cfg, {}, LATER());
    expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
    expect(merges.length).toBe(3);
    // carol approved in the end: nothing is left to look at
    live.reviews.push({ state: "APPROVED", submittedAt: "2099-01-02T00:00:00Z", author: { login: "carol" } });
    await ownerMergePr(cfg, input(3));
    expect(mergeEntry(`${REPO}#3`)).toBeUndefined();
  });

  test("a review that came in before GitHub could be asked for the first time still counts as after the press", async () => {
    live.reviews = [{ state: "CHANGES_REQUESTED", submittedAt: new Date(Date.now() - 30_000).toISOString(), author: { login: "bob" } }];
    const r = await ownerMergePr(cfg, { ...input(), opId: `merge:${REPO}#1:${Date.now() - 60_000}` }); // reached this machine a minute late
    expect(r.ok).toBe(false);
    expect(merges).toEqual([]);
  });

  test("changes requested before the press that the owner's list did not show yet stop it; pressed again in a new list, it goes in", async () => {
    const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString(), followed = { ...cfg, github: { repos: [REPO] } };
    const node = { number: 1, title: "Fix it", createdAt: ago(900), updatedAt: ago(900), headRefOid: HEAD, baseRefName: "main", reviewDecision: "APPROVED", repository: { nameWithOwner: REPO }, author: { login: "alice" } };
    setPrRunners({ gh: async (args) => {
      if (args[1] === "merge") merges.push(args);
      return { code: 0, err: "", out: JSON.stringify(args[1] === "graphql" ? { data: { r0: { pullRequests: { nodes: [node] } } } } : { title: "Fix it", ...live }) };
    }, git: fakeGit });
    await refreshPrSnapshot(followed, { force: true, repo: REPO });
    live.reviews = [{ state: "CHANGES_REQUESTED", submittedAt: ago(60), author: { login: "bob" } }];
    expect(await ownerMergePr(followed, { ...input(), seenAt: ago(120) })).toMatchObject({ ok: false });
    await Bun.sleep(5);
    expect(Date.parse(getPrSnapshot().repoUpdatedAt![REPO])).toBeGreaterThan(Date.now() - 10_000); // read again
    // an older app does not say when: no newer than the list here
    dropMergeEntry(`${REPO}#1`);
    getPrSnapshot().repoUpdatedAt![REPO] = ago(120);
    expect(await ownerMergePr(followed, input())).toMatchObject({ ok: false });
    expect(merges).toEqual([]);
    await Bun.sleep(5);
    expect(await ownerMergePr(followed, input())).toMatchObject({ ok: true });
    expect(merges.length).toBe(1);
  });

  describe("what the owner had read of the PR at the press", () => {
    const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString(), followed = { ...cfg, github: { repos: [REPO] }, owner: { github: "@Owner" } }, ID = `${REPO}#1`;
    const file = P("reviews", "longbridge__nsh#1.md");
    const round = (n: number, verdict: string, head = HEAD) => `## 2026-12-29 · T-0001 · round ${n} · head ${head.slice(0, 9)} · ${verdict}\n- It leaks\n\n`;
    const no = (login: string, s: number) => ({ state: "CHANGES_REQUESTED", submittedAt: ago(s), author: { login } });
    const list = (s: number) => { getPrSnapshot().repoUpdatedAt![REPO] = ago(s); };
    beforeEach(async () => {
      mkdirSync(P("reviews"), { recursive: true });
      const node = { number: 1, title: "Fix it", createdAt: ago(9000), updatedAt: ago(9000), headRefOid: HEAD, baseRefName: "main", repository: { nameWithOwner: REPO }, author: { login: "alice" } };
      setPrRunners({ gh: async (args) => {
        if (args[1] === "merge") merges.push(args);
        if (args[1] === "review") live.reviews = [...(live.reviews ?? []), { ...no("owner", 5), body: args[args.indexOf("--body") + 1]! }];
        const one = { pullRequest: { ...node, reviews: { nodes: (live.reviews ?? []).map((r) => ({ ...r, body: "It leaks" })) } } };
        return { code: 0, err: "", out: JSON.stringify(args[1] === "graphql" ? { data: /pullRequest\(number/.test(args.at(-1)!) ? { d0: one, p0: one, r0: one, repository: one } : { r0: { nameWithOwner: REPO, pullRequests: { nodes: [node] } } } } : { title: "Fix it", author: { login: "alice" }, ...live }) };
      }, git: fakeGit });
      await refreshPrSnapshot(followed, { force: true });
    });
    afterEach(() => rmSync(file, { force: true }));

    test("a review that the PR's page showed does not stop the merge, one that came in after that does", async () => {
      list(1800);
      live.reviews = [no("bob", 600)];
      const page = (await hydratePrDetail(followed, REPO, 1))!;
      expect(page.discussions?.length).toBe(1);
      // an older app does not say where it was pressed: in the chat, which shows no reviews, the press itself loads the details
      expect(await ownerMergePr(followed, input())).toMatchObject({ ok: false });
      expect(merges).toEqual([]);
      expect(await ownerMergePr(followed, input(1, { seenAt: page.detailFetchedAt }))).toMatchObject({ ok: true });
      live.reviews = [no("bob", 600), no("carol", 60)];
      await refreshPrSnapshot(followed, { force: true });
      expect(await ownerMergePr(followed, input(1, { seenAt: ago(300) }))).toMatchObject({ ok: false });
      expect(merges.length).toBe(1);
    });

    test("the owner's own Request Changes does not stop their merge after it, one from after the press does", async () => {
      list(1800);
      await ownerOverridePr(followed, { repo: REPO, number: 1, status: "changes_requested" });
      const seen = { seenAt: ago(1800), ledgerSeen: prLedgerRejection(getPrSnapshot().items[0]!.ledger) };
      expect(await ownerMergePr(followed, input(1, seen))).toMatchObject({ ok: true });
      await refreshPrSnapshot(followed, { force: true });
      live.reviews = [{ ...live.reviews![0]!, submittedAt: "2099-01-01T00:00:00Z" }];
      expect(await ownerMergePr(followed, input(1, seen))).toMatchObject({ ok: false });
      expect(merges.length).toBe(1);
    });

    test("a member's Request Changes under the owner's account is not the owner's own, also when the owner sent it back after that", async () => {
      live.reviews = [{ ...no("owner", 600), body: "It leaks" }];
      expect(await ownerMergePr(followed, input(1, { seenAt: ago(1800), ledgerSeen: "" }))).toMatchObject({ ok: false });
      await ownerOverridePr(followed, { repo: REPO, number: 1, status: "changes_requested" });
      expect(live.reviews.length).toBe(2);
      expect(await ownerMergePr(followed, input(1, { seenAt: ago(1800), ledgerSeen: prLedgerRejection(getPrSnapshot().items[0]!.ledger) }))).toMatchObject({ ok: false });
      expect(merges).toEqual([]);
    });

    test("a Request Changes and a comment that both came after the list was read stop it; in a new list it goes in", async () => {
      const held = async (over: object) => { dropMergeEntry(ID); const r = await ownerMergePr(followed, input(1, over)); await Bun.sleep(5); return !r.ok; };
      for (const app of [{ ledgerSeen: "" }, {}]) { // `ledgerSeen` is not sent by the oldest apps
        rmSync(file, { force: true });
        await refreshPrSnapshot(followed, { force: true });
        writeFileSync(file, round(1, "❌ Request Changes") + round(2, "💡 comment (own PR)"));
        expect(await held(app)).toBe(true);
        expect(await held(app)).toBe(false);
        await refreshPrSnapshot(followed, { force: true });
      }
      // the list here is newer than the one of an app that says what it showed
      expect(await held({ ledgerSeen: "", seenAt: ago(1) })).toBe(true);
      expect(await held({ ledgerSeen: `2026-12-29|${HEAD.slice(0, 9)}|1|T-0001`, seenAt: ago(1) })).toBe(false);
      // however much was written under it
      writeFileSync(file, round(1, "❌ Request Changes") + [2, 3, 4, 5, 6, 7, 8].map((n) => round(n, "💡 comment (own PR)")).join(""));
      await refreshPrSnapshot(followed, { force: true });
      expect(getPrSnapshot().items[0]!.ledgerRounds!.map((r) => r.round)).toEqual([8, 7, 6, 5, 4, 1]);
      expect(await held({ ledgerSeen: "" })).toBe(false);
    });

    test("sent back and approved on the same commit after the press: bringing the branch up to date does not undo the approval", async () => {
      const both = round(1, "❌ Request Changes") + round(2, "✅ Approve"), heads = [HEAD, NEXT, "c".repeat(40)];
      pushed = "base-only";
      // approved before the next look at it, or between two looks; and the base branch is merged in twice
      for (const looks of [false, true]) {
        rmSync(file, { force: true });
        await refreshPrSnapshot(followed, { force: true });
        live.headRefOid = HEAD; live.mergeable = "MERGEABLE"; merges = [];
        putMergeEntry({ id: ID, repo: REPO, number: 1, headSha: HEAD, method: "squash", requestedAt: ago(60), ledgerSeen: "", baseRef: "main", oldTitle: "Fix it", state: "waiting", note: "", nextAt: 0, tries: 0, errors: 0, rounds: 0 });
        writeFileSync(file, both);
        const gh = { code: 1, out: "", err: "X Pull request is not mergeable: the base branch policy prohibits the merge." };
        setPrRunners({ git: fakeGit, gh: async (args) => args[1] === "merge" ? (merges.push(args), merges.length > 2 ? { code: 0, out: "", err: "" } : gh) : { code: 0, err: "", out: JSON.stringify({ title: "Fix it", ...live }) } });
        for (const head of looks ? heads : heads.slice(1).concat(heads[2]!)) { live.headRefOid = head; await runMergeQueue(cfg, {}, LATER()); }
        expect([merges.length, mergeEntries()]).toEqual([3, []]);
      }
    });

    test("an approval of the commit before does not answer a Request Changes for the one that goes in", async () => {
      const no = "❌ Request Changes", yes = "✅ Approve", between = "c".repeat(40);
      const after = async (ledger: string, over: object = {}) => {
        merges = [];
        putMergeEntry({ id: ID, repo: REPO, number: 1, headSha: HEAD, method: "squash", requestedAt: ago(60), ledgerSeen: "", baseRef: "main", oldTitle: "Fix it", state: "waiting", note: "", nextAt: 0, tries: 0, errors: 0, rounds: 0, ...over });
        live.headRefOid = NEXT;
        writeFileSync(file, ledger);
        await runMergeQueue(cfg, {}, LATER());
        return mergeEntry(ID)?.state ?? `merged ${merges.length}`;
      };
      pushed = "base-only";
      expect(await after(round(1, no) + round(2, yes) + round(3, no, NEXT))).toBe("held");
      expect(await after(round(1, no, NEXT) + round(2, yes))).toBe("held"); // the approval came late
      expect(await after(round(1, no, NEXT) + round(2, no) + round(3, yes))).toBe("held"); // so did both for the commit before
      expect(await after(round(1, no, between) + round(2, no) + round(3, yes))).toBe("held"); // the base branch was merged in twice
      // one that the owner merged over stays answered; an approval of the commit that goes in answers all
      expect(await after(round(1, no, between) + round(2, no) + round(3, yes), { ledgerSeen: `2026-12-29|${between.slice(0, 9)}|1|T-0001` })).toBe("merged 1");
      expect(await after(round(1, no, NEXT) + round(2, yes) + round(3, yes, NEXT))).toBe("merged 1");
      pushed = "resolved"; // edited by hand, and handed over by an agent
      expect(await after(round(1, no, NEXT) + round(2, yes), { handover: NEXT, rounds: 1 })).toBe("held");
    });
  });

  test("a Request Changes in the review ledger after the press stops it: the owner's own PRs have it nowhere else", async () => {
    const file = P("reviews", "longbridge__nsh#1.md");
    mkdirSync(P("reviews"), { recursive: true });
    const round = (n: number, verdict: string) => `## 2026-12-29 · T-0001 · round ${n} · head ${HEAD.slice(0, 9)} · ${verdict}\n- Important: it leaks\n\n`;
    try {
      writeFileSync(file, round(1, "❌ Request Changes"));
      refusals = ["HTTP 502"];
      await ownerMergePr(cfg, input()); // over round 1
      await runMergeQueue(cfg, {}, LATER());
      expect(merges.length).toBe(2);
      refusals = ["HTTP 502"];
      await ownerMergePr(cfg, input());
      writeFileSync(file, round(1, "❌ Request Changes") + round(2, "❌ Request Changes"));
      await runMergeQueue(cfg, {}, LATER());
      expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
      expect(merges.length).toBe(3);
    } finally { rmSync(file, { force: true }); }
  });

  test("a comment after a Request Changes does not lift it, on GitHub or in the review ledger", async () => {
    const said = (state: string, hour: number, login = "bob") => ({ state, submittedAt: `2099-01-01T0${hour}:00:00Z`, author: { login } });
    const stopped = async (n: number, reviews: ReturnType<typeof said>[]) => {
      live.reviews = []; refusals = ["HTTP 502"];
      await ownerMergePr(cfg, input(n));
      live.reviews = reviews;
      await runMergeQueue(cfg, {}, LATER());
      return mergeEntry(`${REPO}#${n}`)?.state === "held";
    };
    expect(await stopped(1, [said("CHANGES_REQUESTED", 1), said("COMMENTED", 2)])).toBe(true);
    expect(await stopped(2, [said("CHANGES_REQUESTED", 1), said("APPROVED", 2, "carol")])).toBe(true);
    expect(await stopped(3, [said("CHANGES_REQUESTED", 1), said("APPROVED", 2), said("COMMENTED", 3)])).toBe(false);
    expect(await stopped(4, [said("CHANGES_REQUESTED", 1), said("DISMISSED", 2)])).toBe(false); // approved, and taken back by a push
    live.reviews = [];
    const file = P("reviews", "longbridge__nsh#1.md"), merged = merges.length;
    mkdirSync(P("reviews"), { recursive: true });
    const round = (n: number, head: string, verdict: string) => `## 2026-12-29 · T-0001 · round ${n} · head ${head.slice(0, 9)} · ${verdict}\n- It leaks\n\n`;
    const sentBack = round(1, HEAD, "❌ Request Changes");
    try {
      refusals = ["HTTP 502"];
      await ownerMergePr(cfg, input(1));
      writeFileSync(file, sentBack + round(2, HEAD, "💡 comment (own PR)"));
      await runMergeQueue(cfg, {}, LATER());
      expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
      expect(merges.length).toBe(merged + 1);
      // fixed and approved before the press; the base branch merged in since, which nobody reviews again
      writeFileSync(file, sentBack + round(2, NEXT, "✅ Approve"));
      live.headRefOid = "c".repeat(40); pushed = "base-only";
      expect(await ownerMergePr(cfg, input(1, { headSha: NEXT, ledgerSeen: "" }))).toMatchObject({ ok: true });
      // the owner sent it back, a review did too, and the owner merges over both
      writeFileSync(file, round(1, NEXT, "owner override · ❌ Request Changes") + round(2, NEXT, "❌ Request Changes"));
      live.headRefOid = NEXT;
      expect(await ownerMergePr(cfg, input(1, { headSha: NEXT }))).toMatchObject({ ok: true });
      expect(mergeEntries().map((e) => e.id)).toEqual([`${REPO}#2`]);
    } finally { rmSync(file, { force: true }); }
  });

  test("the owner merges over a Request Changes that an open question came after: the app showed the question", async () => {
    const file = P("reviews", "longbridge__nsh#1.md");
    mkdirSync(P("reviews"), { recursive: true });
    try {
      writeFileSync(file, `## 2026-12-29 · T-0001 · head ${HEAD.slice(0, 9)} · ❌ Request Changes\n- It leaks\n\n## 2026-12-30 · T-0002 · head ${HEAD.slice(0, 9)} · 💡 comment (own PR)\n- Is the new name right?\n`);
      expect(await ownerMergePr(cfg, { ...input(), ledgerSeen: "" })).toMatchObject({ ok: true });
      expect(merges.length).toBe(1);
    } finally { rmSync(file, { force: true }); }
  });

  test("a press that reaches this machine late is judged by what the app showed then", async () => {
    const file = P("reviews", "longbridge__nsh#1.md");
    mkdirSync(P("reviews"), { recursive: true });
    try {
      writeFileSync(file, `## 2026-12-29 · T-0001 · round 1 · head ${HEAD.slice(0, 9)} · ❌ Request Changes\n- Important: it leaks\n`);
      expect(await ownerMergePr(cfg, { ...input(), ledgerSeen: "" })).toMatchObject({ ok: false });
      expect(await ownerMergePr(cfg, { ...input(), baseRef: "release", ledgerSeen: `2026-12-29|${HEAD.slice(0, 9)}|1|T-0001` })).toMatchObject({ ok: false });
      expect(merges).toEqual([]);
      expect(await ownerMergePr(cfg, { ...input(), baseRef: "main", ledgerSeen: `2026-12-29|${HEAD.slice(0, 9)}|1|T-0001` })).toMatchObject({ ok: true });
      expect(merges.length).toBe(1);
    } finally { rmSync(file, { force: true }); }
  });

  test("a title edited while an agent works on the conflicts stays", async () => {
    const patched: string[] = [];
    live = { ...live, mergeable: "CONFLICTING", title: "Old" };
    setPrRunners({ gh: async (args) => {
      if (args[1] === "view") return { code: 0, out: JSON.stringify({ isDraft: false, baseRefName: "main", ...live }), err: "" };
      if (args.includes("PATCH")) patched.push(args.at(-1)!);
      return { code: 0, out: "{}", err: "" };
    }, git: fakeGit });
    await ownerMergePr(cfg, input(1, { subject: "Old (#1)" }));
    live = { ...live, mergeable: "MERGEABLE", title: "Better" };
    finish(mergeEntry(`${REPO}#1`)!.taskId!, `Resolved. merge-head: ${HEAD}`);
    await runMergeQueue(cfg, {}, LATER());
    expect(mergeEntries()).toEqual([]);
    expect(patched).toEqual([]);
  });

  test("`code` in a title stays, also when an older app sends the title without the backticks", async () => {
    const patched: string[] = [];
    live.title = "Fix `Row::paint` on `arm`";
    setPrRunners({ gh: async (args) => {
      if (args[1] === "view") return { code: 0, out: JSON.stringify({ isDraft: false, baseRefName: "main", ...live }), err: "" };
      if (args.includes("PATCH")) patched.push(args.at(-1)!);
      if (args[1] === "merge") merges.push(args);
      return { code: 0, out: "{}", err: "" };
    }, git: fakeGit });
    const subjectOf = async (over: object) => { await ownerMergePr(cfg, input(1, over)); return merges.at(-1)![merges.at(-1)!.indexOf("--subject") + 1]; };
    expect(await subjectOf({ subject: "Fix `Row::paint` on `arm` (#1)" })).toBe("Fix `Row::paint` on `arm` (#1)");
    expect(await subjectOf({ subject: "Fix Row::paint on arm (#1)" })).toBe("Fix `Row::paint` on `arm` (#1)");
    expect(patched).toEqual([]);
    // the owner took them out by hand
    expect(await subjectOf({ subject: "Fix Row::paint on arm (#1)", title: "Fix Row::paint on arm" })).toBe("Fix Row::paint on arm (#1)");
    expect(patched).toEqual(["title=Fix Row::paint on arm"]);
  });

  test("another base branch is another PR: it stops, also when the head only took in that branch", async () => {
    live.baseRefName = "release"; refusals = ["HTTP 502"];
    await ownerMergePr(cfg, input());
    live = { ...live, baseRefName: "someones-branch", headRefOid: NEXT }; pushed = "base-only";
    await runMergeQueue(cfg, {}, LATER());
    expect(mergeEntry(`${REPO}#1`)).toMatchObject({ state: "held", headSha: HEAD });
    expect(merges.length).toBe(1);
  });

  test("a title edited while it waits stays", async () => {
    const patched: string[] = [];
    let ready = false;
    setPrRunners({ gh: async (args) => {
      if (args[1] === "view") return { code: 0, out: JSON.stringify({ isDraft: false, title: "Old", baseRefName: "main", ...live }), err: "" };
      if (args.includes("PATCH")) patched.push(args.at(-1)!);
      if (args[1] === "merge" && !ready) return { code: 1, out: "", err: "HTTP 502" };
      return { code: 0, out: "{}", err: "" };
    }, git: fakeGit });
    await ownerMergePr(cfg, input());
    ready = true; live.title = "Edited meanwhile";
    await runMergeQueue(cfg, {}, LATER());
    expect(patched).toEqual(["title=Fix it"]);
    expect(mergeEntries()).toEqual([]);
  });

  test("a repository without a checkout on this machine is cloned once to compare commits", async () => {
    const clones: string[][] = [], cwds = new Set<string>();
    setPrRunners({
      gh: async (args) => {
        if (args[0] === "repo") { clones.push(args); mkdirSync(join(args[3], ".git"), { recursive: true }); return { code: 0, out: "", err: "" }; }
        return { code: 0, out: args[1] === "view" ? JSON.stringify({ isDraft: false, title: "Fix it", baseRefName: "main", ...live, headRefOid: NEXT }) : "{}", err: "" };
      },
      git: async (cwd, args) => {
        cwds.add(cwd);
        const [own, base, tree] = ["1", "2", "3"].map((c) => c.repeat(40));
        return { code: 0, out: args[0] === "rev-list" ? `${NEXT} ${own} ${base}\n` : args[0] === "rev-parse" || args[0] === "merge-tree" ? tree : "", err: "" };
      },
    });
    const there = { resources: { work_dirs: [work], workspace_dir: join(work, "ws") } };
    for (const n of [1, 2]) expect(await ownerMergePr(there, input(n, { repo: "raisl/rails" }))).toMatchObject({ ok: true });
    expect(mergeEntries()).toEqual([]);
    expect(clones.length).toBe(1);
    expect([...cwds]).toEqual([join(work, "ws", "pr-compare", "raisl-rails")]);
  });

  test("a stuck repository does not keep another one waiting", async () => {
    let release = () => {};
    const stuck = new Promise<void>((r) => { release = r; });
    const merged: string[] = [];
    let first = true;
    setPrRunners({ gh: async (args) => {
      const repo = args[args.indexOf("-R") + 1];
      if (args[1] === "view") {
        if (repo === "a/stuck") await stuck;
        return { code: 0, out: JSON.stringify({ isDraft: false, title: "Fix it", baseRefName: "main", ...live }), err: "" };
      }
      if (args[1] === "merge") { if (first) { first = false; return { code: 1, out: "", err: "HTTP 502" }; } merged.push(repo); }
      return { code: 0, out: "", err: "" };
    }, git: fakeGit });
    await ownerMergePr(cfg, input(1, { repo: "b/fine" }));
    const hanging = ownerMergePr(cfg, input(1, { repo: "a/stuck" }));
    await runMergeQueue(cfg, {}, LATER());
    expect(merged).toEqual(["b/fine"]);
    release();
    await hanging;
    expect(merged).toEqual(["b/fine", "a/stuck"]);
  });

  describe("where GitHub wants a branch up to date first", () => {
    const BEHIND = "X Pull request #1 is not mergeable: the head branch is not up to date with the base branch.\nTo use administrator privileges to immediately merge the pull request, add the `--admin` flag.";
    const sha = (n: number, main: number) => `${n}${main}`.padEnd(40, "a");
    let main: number, prs: Map<number, { has: number; green: boolean }>, updates: string[], refuse: string;
    beforeEach(() => {
      main = 1; prs = new Map([1, 2, 3].map((n) => [n, { has: 0, green: true }])); updates = []; refuse = ""; pushed = "base-only";
      const head = (n: number) => sha(n, prs.get(n)!.has);
      setPrRunners({ git: async (_, args) => ({ code: 0, err: "", out: args[0] === "rev-list" ? `${"9".repeat(40)} ${"1".repeat(40)} ${"2".repeat(40)}\n` : args[0] === "rev-parse" || args[0] === "merge-tree" ? "3".repeat(40) : "" }), gh: async (args) => {
        const fail = (err: string) => ({ code: 1, out: "", err }), n = Number(args[1] === "view" || args[1] === "merge" ? args[2] : args[3].match(/pulls\/(\d+)/)?.[1]), pr = prs.get(n)!;
        if (args[1] === "view") return { code: 0, out: JSON.stringify({ title: `Fix it`, ...live, headRefOid: head(n) }), err: "" };
        if (args[1] === "merge") {
          expect(args).toContain(head(n));
          if (!pr.green) return fail("X Pull request is not mergeable: the base branch policy prohibits the merge.");
          if (pr.has < main) return fail(BEHIND);
          merges.push(args); main++;
          return { code: 0, out: "", err: "" };
        }
        if (!args[3].endsWith("/update-branch") || refuse) return fail(refuse || "?");
        expect(args.at(-1)).toBe(`expected_head_sha=${head(n)}`);
        updates.push(`#${n}`);
        Object.assign(pr, { has: main, green: false }); // its checks start again
        return { code: 0, out: "{}", err: "" };
      } });
    });
    const head = (n: number) => input(n, { headSha: sha(n, 0) });
    const turn = () => runMergeQueue(cfg, {}, LATER());

    test("the base branch is merged in, and the PR goes in once its checks are done", async () => {
      expect(await ownerMergePr(cfg, head(1))).toMatchObject({ ok: true, waiting: true });
      expect(mergeEntry(`${REPO}#1`)).toMatchObject({ state: "waiting", updates: 1 });
      await turn();
      expect([updates, merges.length]).toEqual([["#1"], 0]);
      prs.get(1)!.green = true;
      await turn();
      expect([updates, merges.length, mergeEntries()]).toEqual([["#1"], 1, []]);
    });

    test("several go in one after another, each brought up to date once", async () => {
      for (const n of [1, 2, 3]) await ownerMergePr(cfg, head(n));
      expect(updates).toEqual(["#1"]);
      for (let i = 0; i < 12; i++) { await turn(); for (const pr of prs.values()) pr.green = true; }
      expect(mergeEntries()).toEqual([]);
      expect(updates).toEqual(["#1", "#2", "#3"]);
    });

    test("one whose checks do not end keeps the others waiting for a while only", async () => {
      for (const n of [1, 2]) await ownerMergePr(cfg, head(n));
      await turn();
      expect(updates).toEqual(["#1"]);
      putMergeEntry({ ...mergeEntry(`${REPO}#1`)!, updatedAt: Date.now() - 3_600_000 });
      await turn();
      expect(updates).toEqual(["#1", "#2"]);
    });

    test("in a repository where somebody is always faster it stops after a few times and says so", async () => {
      const notices: string[] = [];
      await ownerMergePr(cfg, head(1));
      for (let i = 0; i < 20; i++) { main++; prs.get(1)!.green = true; await runMergeQueue(cfg, { onNotice: (t) => notices.push(t) }, LATER()); }
      expect([updates.length, merges.length, notices.length]).toEqual([5, 0, 1]);
      expect(mergeEntry(`${REPO}#1`)?.state).toBe("held");
    });

    test("a branch that takes no update is held; changes requested meanwhile stop it", async () => {
      refuse = "gh: Resource not accessible (HTTP 403)";
      await ownerMergePr(cfg, head(1));
      for (let i = 0; i < 3; i++) await turn();
      expect(mergeEntry(`${REPO}#1`)).toMatchObject({ state: "held", note: expect.stringContaining("HTTP 403") });
      refuse = "";
      await ownerMergePr(cfg, head(2));
      prs.get(2)!.green = true;
      live.reviews = [{ state: "CHANGES_REQUESTED", submittedAt: "2099-01-01T00:00:00Z", author: { login: "bob" } }];
      await turn();
      expect(mergeEntry(`${REPO}#2`)?.state).toBe("held");
      expect(merges).toEqual([]);
    });

    test("what somebody else pushed with it is not merged", async () => {
      await ownerMergePr(cfg, head(1));
      prs.get(1)!.green = true;
      pushed = "new-work";
      setPrRunners({ git: fakeGit, gh: async (args) => { if (args[1] === "merge") merges.push(args); return { code: 0, out: JSON.stringify({ title: "Fix it", ...live, headRefOid: NEXT }), err: "" }; } });
      await turn();
      expect([mergeEntry(`${REPO}#1`)?.state, merges.length]).toEqual(["held", 0]);
    });
  });

  test("a PR that GitHub only put in its own merge queue is merged when GitHub merged it, and not put there again", async () => {
    const at = { state: "OPEN", isInMergeQueue: true, autoMergeRequest: null }, changed: string[] = [];
    let refuse = false;
    setPrRunners({ gh: async (args) => {
      const json = (data: unknown) => ({ code: 0, out: JSON.stringify(data), err: "" });
      if (args[1] === "view") return json({ title: "Fix it", ...live });
      if (args[1] === "merge") { merges.push(args); return { code: 0, out: "", err: "! The merge strategy for main is set by the merge queue" }; }
      if (args[1] === "graphql" && args.at(-1)!.includes("mutation")) { changed.push(args.at(-1)!.match(/queue: dequeue\w+\(input: { id: "\w+" }\)/)![0]); return json({ data: { queue: refuse ? null : {} } }); }
      return json({ data: { repository: { pullRequest: { id: "PR1", ...at } } } });
    }, git: fakeGit });
    const waiting = async (n: number) => {
      expect(await ownerMergePr(cfg, input(n))).toMatchObject({ ok: true, waiting: true });
      await runMergeQueue(cfg, {}, LATER());
      expect(mergeEntry(`${REPO}#${n}`)).toMatchObject({ state: "waiting", queued: true });
      expect(merges.length).toBe(n);
    };
    await waiting(1);
    live.state = "MERGED";
    await runMergeQueue(cfg, {}, LATER());
    expect(mergeEntries()).toEqual([]);
    // taken out there
    live.state = "OPEN";
    await waiting(2);
    at.isInMergeQueue = false;
    const notices: string[] = [];
    await runMergeQueue(cfg, { onNotice: (t) => notices.push(t) }, LATER());
    expect([mergeEntry(`${REPO}#2`)?.state, notices.length, merges.length]).toEqual(["held", 1, 2]);
    // canceled here: GitHub must not merge it either
    at.isInMergeQueue = true;
    await waiting(3);
    expect(await dispatchPrAction(cfg, { repo: REPO, number: 3, action: "cancel_merge" })).toMatchObject({ ok: true });
    expect(changed).toEqual([`queue: dequeuePullRequest(input: { id: "PR1" })`]);
    await waiting(4);
    refuse = true;
    expect(await dispatchPrAction(cfg, { repo: REPO, number: 4, action: "cancel_merge" })).toMatchObject({ ok: false });
    // and when a review stops it
    await waiting(5);
    live.reviews = [{ state: "CHANGES_REQUESTED", submittedAt: "2099-01-01T00:00:00Z", author: { login: "bob" } }];
    await runMergeQueue(cfg, {}, LATER());
    await Bun.sleep(5);
    expect(changed.length).toBe(3);
    expect(mergeEntry(`${REPO}#5`)).toMatchObject({ state: "held", note: expect.stringContaining("它还在 GitHub 的合并队列里") });
  });

  describe("while GitHub has it in its own queue, or merges it by itself once the checks pass", () => {
    const ID = `${REPO}#1`;
    let at: { state: string; isInMergeQueue: boolean; autoMergeRequest: object | null }, asked: number, stuck: boolean, onMerge: () => unknown;
    beforeEach(() => {
      at = { state: "OPEN", isInMergeQueue: false, autoMergeRequest: null }; asked = 0; stuck = false; onMerge = () => {};
      setPrRunners({ gh: async (args) => {
        const json = (data: unknown) => ({ code: 0, out: JSON.stringify(data), err: "" }), q = args.at(-1)!;
        if (args[1] === "view") return json({ title: "Fix it", ...live });
        if (args[1] === "merge") { merges.push(args); at.autoMergeRequest = {}; await onMerge(); return { code: 0, out: "", err: "! The merge strategy for main is set by the merge queue" }; }
        if (args[1] !== "graphql") return json({});
        if (!q.includes("mutation")) { asked++; return json({ data: { repository: { pullRequest: { id: "PR1", ...at } } } }); }
        if (stuck) return { code: 1, out: "", err: "HTTP 502" };
        at.autoMergeRequest = null;
        return json({ data: { auto: {} } });
      }, git: fakeGit });
    });
    const turn = (notices: string[] = []) => runMergeQueue(cfg, { onNotice: (t) => notices.push(t) }, LATER());

    test("it is taken out before an agent works on the PR, and what the agent hands over goes in again", async () => {
      for (const change of [{ mergeable: "CONFLICTING" }, { headRefOid: NEXT }]) { // conflicts; a merge of the base branch edited by hand
        live = { state: "OPEN", mergeable: "MERGEABLE", headRefOid: HEAD };
        await ownerMergePr(cfg, input());
        expect(at.autoMergeRequest).not.toBeNull();
        live = { ...live, ...change };
        await turn();
        expect([mergeEntry(ID)?.state, at.autoMergeRequest]).toEqual(["resolving", null]);
        live = { ...live, mergeable: "MERGEABLE", headRefOid: NEXT };
        finish(mergeEntry(ID)!.taskId!, `Done. merge-head: ${NEXT}`);
        merges = [];
        await turn();
        expect([merges.length, mergeEntry(ID)?.queued]).toEqual([1, true]);
        dropMergeEntry(ID);
      }
    });

    test("it is taken out as well when an agent is on the conflicts already", async () => {
      await ownerMergePr(cfg, input());
      expect(await dispatchPrAction(cfg, { repo: REPO, number: 1, action: "resolve_conflict", headSha: HEAD })).toMatchObject({ ok: true });
      live.mergeable = "CONFLICTING";
      await turn();
      expect([mergeEntry(ID)?.state, at.autoMergeRequest]).toEqual(["resolving", null]);
    });

    test("when GitHub does not let go of it, no agent starts, the owner is told, and a cancel tries once more", async () => {
      const notices: string[] = [];
      await ownerMergePr(cfg, input());
      live.mergeable = "CONFLICTING"; stuck = true;
      await turn(notices);
      expect(openTasks()).toEqual([]);
      expect(mergeEntry(ID)).toMatchObject({ state: "held", note: expect.stringContaining("它还在 GitHub 的合并队列里") });
      expect(notices).toEqual([expect.stringContaining("它还在 GitHub 的合并队列里")]);
      expect(await dispatchPrAction(cfg, { repo: REPO, number: 1, action: "cancel_merge" })).toMatchObject({ ok: false });
      expect(mergeEntry(ID)).toMatchObject({ state: "held", queued: true }); // still to be seen, and canceled again
      await ownerMergePr(cfg, input());
      stuck = false;
      expect(await dispatchPrAction(cfg, { repo: REPO, number: 1, action: "cancel_merge" })).toMatchObject({ ok: true });
      expect(at.autoMergeRequest).toBeNull();
    });

    test("a second press knows it too: what stops that one takes it out", async () => {
      await ownerMergePr(cfg, input());
      live.reviews = [{ state: "CHANGES_REQUESTED", submittedAt: "2099-01-01T00:00:00Z", author: { login: "bob" } }];
      expect(await ownerMergePr(cfg, input())).toMatchObject({ ok: false });
      expect(at.autoMergeRequest).toBeNull();
      // the second press came while GitHub was taking the first
      live.reviews = [];
      let second: Promise<unknown> | undefined;
      onMerge = () => { second ??= (live.reviews = [{ state: "CHANGES_REQUESTED", submittedAt: "2099-01-01T00:00:00Z", author: { login: "bob" } }], ownerMergePr(cfg, input())); };
      await ownerMergePr(cfg, input());
      expect(await second).toMatchObject({ ok: false });
      expect(at.autoMergeRequest).toBeNull();
    });

    test("a second press after GitHub took it out puts it there again", async () => {
      await ownerMergePr(cfg, input());
      at.autoMergeRequest = null;
      expect(await ownerMergePr(cfg, input())).toMatchObject({ ok: true, waiting: true });
      expect([merges.length, mergeEntry(ID)?.queued]).toEqual([2, true]);
      expect(await ownerMergePr(cfg, input())).toMatchObject({ ok: true, waiting: true }); // it is there
      expect(merges.length).toBe(2);
    });

    test("canceled while GitHub was taking it: taken out, or the owner hears that it is still there", async () => {
      onMerge = () => dispatchPrAction(cfg, { repo: REPO, number: 1, action: "cancel_merge" });
      expect(await ownerMergePr(cfg, input())).toMatchObject({ ok: true });
      expect([at.autoMergeRequest, mergeEntries()]).toEqual([null, []]);
      stuck = true;
      expect(await ownerMergePr(cfg, input())).toMatchObject({ ok: false, error: expect.stringContaining("它还在 GitHub 的合并队列里") });
      expect(mergeEntry(ID)).toMatchObject({ state: "held", queued: true });
    });

    test("it is looked at every minute, however long it takes", async () => {
      await ownerMergePr(cfg, input());
      for (let i = 0; i < 9; i++) await turn();
      expect(asked).toBe(9);
      expect(mergeEntry(ID)!.nextAt).toBeLessThan(Date.now() + 61_000);
    });
  });

  test("a press is answered in the same list that its PR has left, closed or merged: an app takes one that is gone for merged", async () => {
    const followed = { ...cfg, github: { repos: [REPO] } };
    const node = (number: number) => ({ number, title: "Fix it", createdAt: "2026-12-29T00:00:00Z", updatedAt: "2026-12-29T00:00:00Z", headRefOid: HEAD, repository: { nameWithOwner: REPO }, author: { login: "alice" } });
    setPrRunners({ gh: async (args) => ({ code: 0, err: "", out: JSON.stringify(args[1] === "graphql" ? { data: { r0: { pullRequests: { nodes: [node(1), node(2)] } } } } : { title: "Fix it", ...live }) }), git: fakeGit });
    await refreshPrSnapshot(followed, { force: true });
    const seen: string[] = [], off = onPrsChanged(({ items, ops }) => { for (const op of ops ?? []) if (!items.some((x) => x.id === op.prId)) seen.push(op.state); });
    try {
      live.state = "CLOSED";
      expect(await ownerMergePr(followed, input(1))).toMatchObject({ ok: false });
      expect(new Set(seen)).toEqual(new Set(["error"]));
      live.state = "OPEN"; seen.length = 0;
      resetMergeQueueForTest();
      await ownerMergePr(followed, input(2));
      expect(new Set(seen)).toEqual(new Set(["error", "done"])); // the first one's is still there
    } finally { off(); }
  });

  test("an unknown refusal is held after three tries, a PR merged by hand is settled", async () => {
    refusals = Array(3).fill("Resource not accessible by personal access token");
    await ownerMergePr(cfg, input());
    await runMergeQueue(cfg, {}, LATER());
    await runMergeQueue(cfg, {}, LATER());
    expect(mergeEntry(`${REPO}#1`)).toMatchObject({ state: "held" });
    expect(mergeEntry(`${REPO}#1`)!.note).toContain("Resource not accessible");
    live.state = "MERGED";
    expect(await ownerMergePr(cfg, input())).toMatchObject({ ok: true });
    expect(mergeEntries()).toEqual([]);
  });

  test("canceling or requesting changes ends it", async () => {
    refusals = ["HTTP 502", "HTTP 502"];
    await ownerMergePr(cfg, input());
    expect(await dispatchPrAction(cfg, { repo: REPO, number: 1, action: "cancel_merge" })).toMatchObject({ ok: true });
    await ownerMergePr(cfg, input(2));
    await ownerOverridePr(cfg, { repo: REPO, number: 2, status: "changes_requested", reason: "No" });
    rmSync(P("reviews", "longbridge__nsh#2.md"), { force: true });
    await runMergeQueue(cfg, {}, LATER());
    expect(mergeEntries()).toEqual([]);
    expect(merges.length).toBe(2);
  });

  test("leaves the lists that ask the owner for a press until it is held", async () => {
    const node = { number: 1, url: `https://github.com/${REPO}/pull/1`, title: "Fix it", createdAt: "2026-12-29T00:00:00Z", updatedAt: "2026-12-29T00:00:00Z", headRefOid: HEAD, mergeable: "MERGEABLE", reviewDecision: "APPROVED",
      repository: { nameWithOwner: REPO }, author: { login: "alice" }, latestOpinionatedReviews: { nodes: [{ state: "APPROVED", submittedAt: "2026-12-29T00:00:00Z", author: { login: "huacnlee" } }] } };
    setPrRunners({ gh: async (args) => args[1] === "graphql"
      ? { code: 0, out: JSON.stringify({ data: { r0: { pullRequests: { nodes: [node] } } } }), err: "" }
      : args[1] === "view" ? { code: 0, out: JSON.stringify({ title: "Fix it", ...live }), err: "" } : { code: 1, out: "", err: "HTTP 502" }, git: fakeGit });
    await refreshPrSnapshot({ github: { repos: [REPO] } }, { force: true });
    expect(filterPrs(getPrSnapshot().items, { filter: "ready" }).length).toBe(1);
    await ownerMergePr(cfg, input());
    const items = getPrSnapshot().items;
    expect(filterPrs(items, { filter: "ready" })).toEqual([]);
    expect(filterPrs(items, { filter: "merging" }).length).toBe(1);
    expect(prCounts(items)).toMatchObject({ ready: 0, merging: 1 });
    live.isDraft = true;
    await runMergeQueue(cfg, {}, LATER());
    expect(filterPrs(getPrSnapshot().items, { filter: "ready" }).length).toBe(1);
  });
});

test("a command that hangs still answers, as something to try again", async () => {
  // bun, not sh: the Windows service has only Git's `cmd` folder on its PATH, without sh. The helper keeps the pipes open.
  const helper = `Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 20000)"], { stdio: ["ignore", "inherit", "inherit"] }); setTimeout(() => {}, 20000)`;
  const r = await runBounded([process.execPath, "-e", helper], 1_000);
  expect(r.code).toBe(124);
  expect(classifyRefusal(r.err)).toBe("temporary");
  expect(await runBounded([process.execPath, "-e", `console.log("hi"); process.exit(3)`], 30_000)).toMatchObject({ code: 3, out: "hi\n" });
});

test("refusals from GitHub", () => {
  expect(classifyRefusal("GraphQL: Base branch was modified. Review and try the merge again. (mergePullRequest)")).toBe("temporary");
  expect(classifyRefusal("X Pull request a/b#1 is not mergeable: the merge commit cannot be cleanly created.")).toBe("temporary");
  expect(classifyRefusal("X Pull request a/b#1 is not mergeable: the base branch policy prohibits the merge.")).toBe("blocked");
  expect(classifyRefusal("X Pull request a/b#1 is not mergeable: the head branch is not up to date with the base branch.")).toBe("behind");
  expect(classifyRefusal("gh: merge conflict between base and head (HTTP 422)")).toBe("temporary"); // the next look says so, and an agent takes it
  expect(classifyRefusal("GraphQL: Squash merges are not allowed on this repository. (mergePullRequest)")).toBe("unknown");
});

describe("what changed since the owner looked, with real git", () => {
  let dir = "", work = "";
  const run = async (args: string[], cwd = work) => {
    const p = Bun.spawn(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    return { code: await p.exited, out, err };
  };
  const commit = async (file: string, text: string) => { writeFileSync(join(work, file), text); await run(["add", "."]); await run(["commit", "-qm", file]); return sha(); };
  const sha = async () => (await run(["rev-parse", "HEAD"])).out.trim();
  const check = async (approved: string) => { const head = await sha(); await run(["push", "-qf", "origin", "main", `HEAD:refs/pull/1/head`]); return headChange((a) => run(a), 1, "main", approved, head); };
  let approved = "";
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "zeno-head-")); work = join(dir, "work"); mkdirSync(work);
    await run(["init", "-q", "--bare", join(dir, "origin.git")], dir);
    await run(["init", "-q", "-b", "main"]); await run(["remote", "add", "origin", join(dir, "origin.git")]);
    await commit("a", "1\n"); await run(["checkout", "-qb", "pr"]); approved = await commit("b", "pr\n");
    await run(["checkout", "-q", "main"]); await commit("c", "main\n"); await run(["checkout", "-q", "pr"]);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("a plain merge of the base branch", async () => {
    await run(["merge", "-q", "--no-edit", "main"]);
    expect(await check(approved)).toBe("base-only");
  });
  test("a merge of the base branch that carries something else", async () => {
    await run(["merge", "-q", "--no-commit", "main"]); await commit("evil", "x\n");
    expect(await check(approved)).toBe("resolved");
  });
  test("a commit of its own, a merge of another branch, rewritten history", async () => {
    await run(["merge", "-q", "--no-edit", "main"]); await commit("d", "new\n");
    expect(await check(approved)).toBe("new-work");
    await run(["checkout", "-q", "-b", "side", approved]); await commit("e", "side\n");
    await run(["checkout", "-q", "-B", "pr", approved]); await run(["merge", "-q", "--no-ff", "--no-edit", "side"]);
    expect(await check(approved)).toBe("new-work");
    await run(["checkout", "-q", "-B", "pr", "main"]); await commit("b", "pr\n");
    expect(await check(approved)).toBe("new-work");
  });
  test("a git that fails half way is no answer", async () => {
    for (const cmd of ["--is-ancestor", "--write-tree"]) {
      const flaky = async (args: string[]) => args.includes(cmd) ? { code: 124, out: "", err: "timed out" }
        : { code: 0, out: args[0] === "rev-list" ? `${NEXT} ${"1".repeat(40)} ${"2".repeat(40)}` : "", err: "" };
      expect(await headChange(flaky, 1, "main", HEAD, NEXT)).toBe("unknown");
    }
  });
  test("a commit nobody has", async () => { expect(await check("d".repeat(40))).toBe("unknown"); });
});
