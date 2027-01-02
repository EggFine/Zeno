import { describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { P } from "../src/core";
import { agentMergeRepos, mergePrompt, mergeRefusals, parsePrRef, pushCmd, repoFromRemote, type PrState, type WorkflowRun } from "../src/merge";
import { ledgerPath, ledgerSentBack, parseReviewLedger } from "../src/prs";

const cfg = { gates: { agent_merge: ["huacnlee/omamail", "eggfine/Zeno"] } };
const green: PrState = {
  state: "OPEN", isDraft: false, mergeable: "MERGEABLE", reviewDecision: null, headRefOid: "abc123def",
  statusCheckRollup: [
    { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS" },
    { __typename: "CheckRun", name: "lint", status: "COMPLETED", conclusion: "SKIPPED" },
    { __typename: "StatusContext", context: "ci/legacy", state: "SUCCESS" },
  ],
};

describe("parsePrRef", () => {
  test("url, short form and number with repo", () => {
    expect(parsePrRef("https://github.com/huacnlee/omamail/pull/601")).toEqual({ repo: "huacnlee/omamail", number: 601 });
    expect(parsePrRef("EggFine/Zeno#525")).toEqual({ repo: "eggfine/zeno", number: 525 });
    expect(parsePrRef("12", "longbridge/nsh")).toEqual({ repo: "longbridge/nsh", number: 12 });
    expect(parsePrRef("12")).toBeNull();
  });
});

describe("mergeRefusals", () => {
  test("listed repo with green CI is allowed, case-insensitively", () => {
    expect(mergeRefusals(cfg, "huacnlee/omamail", green)).toEqual([]);
    expect(mergeRefusals(cfg, "EggFine/Zeno", green)).toEqual([]);
  });
  test("unlisted repos stay with the owner", () => {
    expect(mergeRefusals(cfg, "longbridge/nsh", green)[0]).toContain("not in [gates] agent_merge");
    expect(mergeRefusals({}, "huacnlee/omamail", green)[0]).toContain("empty");
    expect(mergeRefusals({ gates: { agent_merge: "huacnlee/omamail" } }, "huacnlee/omamail", green)).toEqual([]);
  });
  test("pending, failed or missing CI is refused", () => {
    const pending = { ...green, statusCheckRollup: [{ __typename: "CheckRun", name: "test", status: "IN_PROGRESS", conclusion: "" }] };
    expect(mergeRefusals(cfg, "huacnlee/omamail", pending)).toEqual(["test is still running"]);
    const failed = { ...green, statusCheckRollup: [{ __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE" }] };
    expect(mergeRefusals(cfg, "huacnlee/omamail", failed)).toEqual(["test failure"]);
    const status = { ...green, statusCheckRollup: [{ __typename: "StatusContext", context: "ci", state: "PENDING" }] };
    expect(mergeRefusals(cfg, "huacnlee/omamail", status)).toEqual(["ci is still running"]);
    expect(mergeRefusals(cfg, "huacnlee/omamail", { ...green, statusCheckRollup: [] })[0]).toContain("no CI checks");
    expect(mergeRefusals(cfg, "huacnlee/omamail", { ...green, mergeStateStatus: "BLOCKED" })[0]).toContain("branch protection");
  });
  describe("several runs on one head", () => {
    const job = (run: number, name: string, conclusion: string, status = "COMPLETED") =>
      ({ __typename: "CheckRun", name, status, conclusion, detailsUrl: `https://github.com/huacnlee/omamail/actions/runs/${run}/job/1${run}` });
    const run = (id: number, conclusion: string | null, started: string, o: Partial<WorkflowRun> = {}): WorkflowRun =>
      ({ id, name: "ci", workflow_id: 7, event: "pull_request", status: conclusion ? "completed" : "in_progress", conclusion, run_started_at: `2026-12-26T${started}Z`, ...o });
    const refusals = (statusCheckRollup: PrState["statusCheckRollup"], runs?: WorkflowRun[]) => mergeRefusals(cfg, "huacnlee/omamail", { ...green, statusCheckRollup, runs });
    const old = run(1, "cancelled", "05:22:46");

    test("an older canceled run does not count once a newer one is green", () => {
      const checks = [job(1, "test", "CANCELLED"), job(2, "test", "SUCCESS"), job(2, "emulator", "SKIPPED")];
      expect(refusals(checks, [run(2, "success", "05:24:10"), old])).toEqual([]);
      expect(refusals(checks)).toEqual(["test cancelled"]); // runs unknown: everything counts
    });
    test("nor does its job with an unexpanded name", () => {
      const raw = "github.event_name == 'pull_request' && 'walks' || 'full'";
      expect(refusals([job(1, raw, "CANCELLED"), job(2, "walks", "SUCCESS")], [old, run(2, "success", "05:24:10")])).toEqual([]);
    });
    test("a failed check of an older run counts until the newer run really passes it", () => {
      const was = run(1, "failure", "05:22:46");
      const failed = job(1, "test", "FAILURE");
      // a label event started a run that skips the job
      for (const c of ["skipped", "success"]) {
        const runs = [was, run(2, c, "05:24:10")];
        expect(refusals([failed, job(2, "test", "SKIPPED")], runs)).toEqual(["test failure"]);
        expect(refusals([failed, job(2, "lint", "SUCCESS")], runs)).toEqual(["test failure"]);
      }
      expect(refusals([failed, job(2, "test", "SUCCESS")], [was, run(2, "success", "05:24:10")])).toEqual([]);
    });
    test("a newest run that is canceled, failed or running refuses, whatever the older one says", () => {
      const was = run(1, "success", "05:22:46");
      for (const c of ["cancelled", "failure"])
        expect(refusals([job(1, "test", "SUCCESS"), job(2, "test", c.toUpperCase())], [was, run(2, c, "05:24:10")])).toEqual([`newest run of ci (pull_request) ${c}`, `test ${c}`]);
      expect(refusals([job(1, "test", "SUCCESS"), job(2, "test", "", "IN_PROGRESS")], [was, run(2, null, "05:24:10")])).toContain("test is still running");
      // its jobs are not reported yet
      expect(refusals([job(1, "test", "SUCCESS")], [was, run(2, null, "05:24:10")])).toEqual(["newest run of ci (pull_request) is still running"]);
    });
    test("an older run started again is the newest", () => {
      expect(refusals([job(1, "test", "CANCELLED"), job(2, "test", "SUCCESS")], [run(1, "cancelled", "08:30:05"), run(2, "success", "05:24:10")])).toContain("test cancelled");
    });
    test("another workflow or event does not replace a run", () => {
      const checks = [job(1, "test", "CANCELLED"), job(2, "test", "SUCCESS")];
      expect(refusals(checks, [old, run(2, "success", "05:24:10", { workflow_id: 8 })])).toEqual(["test cancelled"]);
      expect(refusals(checks, [old, run(2, "success", "05:24:10", { event: "push" })])).toEqual(["test cancelled"]);
    });
  });
  test("closed, draft, conflicting or changes-requested PRs are refused", () => {
    const bad = { ...green, state: "MERGED", isDraft: true, mergeable: "CONFLICTING", reviewDecision: "CHANGES_REQUESTED" };
    expect(mergeRefusals(cfg, "huacnlee/omamail", bad)).toHaveLength(4);
  });
  test("a Request Changes in the review ledger refuses until a later round approves", () => {
    const why = (...rounds: string[]) => mergeRefusals(cfg, "EggFine/Zeno", green, parseReviewLedger(`# eggfine/zeno#7\n${rounds.map((r) => `## ${r}\n- text\n`).join("")}`, green.headRefOid).sentBack);
    const asked = "2026-12-30 · T-0012 · head 1111111 · ❌ comment (own PR)";
    expect(why(asked)).toEqual([expect.stringContaining("Request Changes (2026-12-30)")]);
    expect(why(asked, "2026-12-31 · owner override · head abc123d · ❌ Request Changes")).toEqual([expect.stringContaining("Request Changes (2026-12-31)")]);
    expect(why(asked, "2026-12-31 · T-0013 · head abc123d · ✅ Approve")).toEqual([]);
    // an open question and a note lift nothing, however many come, and stop nothing by themselves
    const question = "2026-12-31 · T-0013 (reviewer) · head abc123d · 💡 comment (own PR)", note = "2026-12-31 · head abc123d · looked again";
    expect(why(asked, ...Array(7).fill(question), note)).toEqual([expect.stringContaining("Request Changes (2026-12-30)")]);
    expect(why(question, note)).toEqual([]);
    expect(why(asked, "2026-12-31 · T-0013 · head abc123d · ✅ Approve", question)).toEqual([]);
  });
  test("a commit the owner sent back takes the owner's approval, a newer one a review", () => {
    const why = (head: string, ...rounds: string[]) => mergeRefusals(cfg, "EggFine/Zeno", { ...green, headRefOid: head }, parseReviewLedger(rounds.map((r) => `## 2026-12-31 · ${r}\n- text\n`).join(""), head).sentBack);
    const old = "1".repeat(40), fixed = "2".repeat(40);
    const owner = `owner override · head ${old.slice(0, 10)} · ❌ Request Changes`, agent = (mark: string, head: string) => `T-0013 (reviewer) · head ${head} · ${mark} comment (own PR)`;
    const byOwner = [expect.stringContaining("only the owner can approve it")], byReview = [expect.stringContaining("needs a new review that approves")];
    expect(why(old, owner, agent("✅", old))).toEqual(byOwner);
    expect(why(old, owner, agent("❌", old), agent("✅", old))).toEqual(byOwner);
    expect(why(old, owner, agent("✅", fixed))).toEqual(byOwner); // the branch was put back to it
    expect(why(old, owner, agent("✅", old), `owner override · head ${old.slice(0, 10)} · ✅ Approved`)).toEqual([]);
    expect(why(fixed, owner)).toEqual(byReview);
    expect(why(fixed, owner, agent("✅", old))).toEqual(byReview); // the review that was under way at the owner's press
    expect(why(fixed, owner, "T-0013 · ✅ Approve")).toEqual(byReview); // for which commit?
    expect(why(fixed, owner, agent("✅", fixed))).toEqual([]);
    expect(why(fixed, owner, agent("✅", fixed), agent("❌", fixed))).toEqual(byReview);
  });
  test("neither a late review of an older commit nor a note that mentions an approval lifts a Request Changes", () => {
    const why = (head: string, ...rounds: string[]) => mergeRefusals(cfg, "EggFine/Zeno", { ...green, headRefOid: head }, parseReviewLedger(rounds.map((r) => `## 2026-12-31 · ${r}\n- text\n`).join(""), head).sentBack);
    const first = "1".repeat(40), second = "2".repeat(40), third = "3".repeat(40);
    const agent = (mark: string, head: string) => `T-0013 (reviewer) · head ${head} · ${mark} comment (own PR)`;
    expect(why(second, agent("❌", second), agent("✅", first))).not.toEqual([]);
    expect(why(third, `owner override · head ${second.slice(0, 10)} · ❌ Request Changes`, agent("✅", first))).not.toEqual([]);
    for (const note of ["waits for the security review, then ✅", "not approved yet, CI is red", "cannot approve: still leaks"])
      expect(why(third, agent("❌", second), `T-0014 · head ${third} · ${note}`)).not.toEqual([]);
    expect(why(third, agent("❌", second), agent("✅", third))).toEqual([]);
  });
});

test.skipIf(process.platform === "win32")("zeno pr merge reads the ledger before it merges", async () => {
  const repo = "eggfine/ledger-check", dir = mkdtempSync(join(tmpdir(), "zeno-merge-")), log = join(dir, "merged"), ledger = ledgerPath(repo, 7), config = P("config.toml");
  // a stand-in for gh: an open, green PR, and a note of every merge
  const fake = (onMerge: string) => writeFileSync(join(dir, "gh"), `#!/bin/sh\ncase "$1 $2" in\n"pr view") echo '${JSON.stringify(green)}';;\n"pr merge") ${onMerge};;\napi*) echo '[]';;\nesac\n`);
  fake(`echo "$@" >> '${log}'`);
  chmodSync(join(dir, "gh"), 0o755);
  mkdirSync(P("reviews"), { recursive: true });
  writeFileSync(config, `[gates]\nagent_merge = ["${repo}"]\n`);
  const merge = async () => {
    const p = Bun.spawn([process.execPath, join(import.meta.dir, "../src/cli.ts"), "pr", "merge", `${repo}#7`], { env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` }, stdout: "pipe", stderr: "pipe" });
    const said = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
    await p.exited;
    return { said, merged: existsSync(log) };
  };
  try {
    writeFileSync(ledger, "# eggfine/ledger-check#7\n## 2026-12-30 · T-0012 · head abc123d · ❌ comment (own PR)\n- It loses data on save.\n");
    expect(await merge()).toEqual({ said: expect.stringContaining("refused to merge"), merged: false });
    appendFileSync(ledger, "## 2026-12-31 · T-0013 · head abc123d · 💡 comment (own PR)\n- Is the new name right?\n");
    expect(await merge()).toEqual({ said: expect.stringContaining("refused to merge"), merged: false });
    writeFileSync(ledger, "# eggfine/ledger-check#7\n## 2026-12-31 · T-0013 · head abc123d · ✅ Approve\n- Saves again.\n");
    expect(await merge()).toEqual({ said: expect.stringContaining("merged eggfine/ledger-check#7"), merged: true });
    fake(`echo "! The merge strategy for main is set by the merge queue" >&2`); // and gh ends well
    expect((await merge()).said).toContain("not merged yet");
  } finally { for (const f of [dir, ledger, config]) rmSync(f, { recursive: true, force: true }); }
}, 60_000);

test("a ledger written by hand with the repo's capitals is the one that is read and added to", () => {
  const ours = () => readdirSync(P("reviews")).filter((f) => f.toLowerCase() === "eggfine__by-hand#7.md");
  mkdirSync(P("reviews"), { recursive: true });
  writeFileSync(P("reviews", "EggFine__By-Hand#7.md"), "## 2026-12-30 · head 1111111 · ❌ Request Changes\n- It loses data on save.\n");
  try {
    expect(ledgerSentBack("eggfine/by-hand", 7, green.headRefOid)).toMatchObject({ date: "2026-12-30" });
    expect(ledgerSentBack("eggfine/by-hand", 77, green.headRefOid)).toBeUndefined();
    appendFileSync(ledgerPath("eggfine/by-hand", 7), "## 2026-12-31 · head abc123d · ✅ Approve\n- Saves again.\n");
    expect(ours()).toEqual(["EggFine__By-Hand#7.md"]);
    expect(ledgerSentBack("eggfine/by-hand", 7, green.headRefOid)).toBeUndefined();
  } finally { for (const f of ours()) rmSync(P("reviews", f)); }
});

test("prompt names the repos only when some are listed", () => {
  expect(mergePrompt({})).toBe("");
  expect(mergePrompt(cfg)).toContain("zeno pr merge");
  expect(mergePrompt(cfg)).toContain("eggfine/zeno");
  expect(mergePrompt(cfg)).toContain("have a PR that was sent back reviewed again once it is fixed");
});

describe("direct_push", () => {
  const docs = { gates: { agent_merge: ["EggFine/Zeno"], direct_push: ["Longbridge/nsh-docs"] } };
  test("direct_push repos merge without CI, others still need it", () => {
    expect(agentMergeRepos(docs)).toEqual(["eggfine/zeno", "longbridge/nsh-docs"]);
    expect(mergeRefusals(docs, "longbridge/nsh-docs", { ...green, statusCheckRollup: [] })).toEqual([]);
    expect(mergeRefusals(docs, "EggFine/Zeno", { ...green, statusCheckRollup: [] })[0]).toContain("no CI checks");
    expect(mergeRefusals(docs, "longbridge/nsh-docs", { ...green, statusCheckRollup: [], mergeable: "CONFLICTING" })).toEqual(["PR has merge conflicts"]);
  });
  test("repoFromRemote reads https and ssh urls", () => {
    expect(repoFromRemote("https://github.com/longbridge/nsh-docs.git\n")).toBe("longbridge/nsh-docs");
    expect(repoFromRemote("git@github.com:longbridge/nsh-docs.git")).toBe("longbridge/nsh-docs");
    expect(repoFromRemote("https://github.com/longbridge/nsh-docs")).toBe("longbridge/nsh-docs");
    expect(repoFromRemote("https://example.com/x/y")).toBeNull();
    expect(repoFromRemote("https://evil.example/github.com/longbridge/nsh-docs")).toBeNull();
  });
  test("zeno push refuses repos outside direct_push", async () => {
    const dir = `${require("os").tmpdir()}/zeno-push-${process.pid}`;
    Bun.spawnSync(["git", "init", "-q", dir]);
    Bun.spawnSync(["git", "-C", dir, "remote", "add", "origin", "https://github.com/longbridge/nsh.git"]);
    await expect(pushCmd(docs, dir, { dryRun: true })).rejects.toThrow("not in [gates] direct_push");
    Bun.spawnSync(["git", "-C", dir, "remote", "set-url", "origin", "git@github.com:longbridge/nsh-docs.git"]);
    expect(await pushCmd(docs, dir, { dryRun: true })).toContain("allowed");
    Bun.spawnSync(["git", "-C", dir, "config", "remote.origin.pushurl", "git@github.com:longbridge/nsh.git"]);
    await expect(pushCmd(docs, dir, { dryRun: true })).rejects.toThrow("not in [gates] direct_push");
    require("fs").rmSync(dir, { recursive: true, force: true });
  });
  test("prompt explains zeno push for direct_push repos", () => {
    expect(mergePrompt(docs)).toContain("zeno push");
    expect(mergePrompt({ gates: { direct_push: ["longbridge/nsh-docs"] } })).toContain("longbridge/nsh-docs");
  });
});
