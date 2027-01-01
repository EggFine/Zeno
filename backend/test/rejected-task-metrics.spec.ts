import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeDoc } from "../src/core";

test("metrics attribute retained rejected tasks to their recorded disposition", () => {
  const root = mkdtempSync(join(tmpdir(), "zeno-rejected-metrics-"));
  const data = join(root, "data");
  const rejected = (id: string, meta: Record<string, string>) =>
    writeDoc(join(data, "tasks", "rejected", id + ".md"), { id, created: "2000-01-01T00:00:00Z", ...meta }, "");
  const batch = (id: string, items: string, answer: string, answered_by: string) =>
    writeDoc(join(data, "decisions", "closed", id + ".md"), { id, kind: "proposals", items, answer, answered_by }, "");

  try {
    batch("P-1", "T-3", "NONE: later", "owner(cli@mac)");
    batch("P-2", "T-4,,T-5", "3: do the last one", "owner(chat)");
    batch("P-3", "T-6", "superseded (rebuilt)", "system");
    batch("P-4", "T-10", "could we wait?", "owner(chat)");
    batch("P-5", "T-11", "all", "owner(chat)");
    batch("P-6", "T-12", "9", "owner(chat)");
    rejected("T-1", { approval: "superseded:T-20" });
    rejected("T-2", { cancelled: "2000-01-02", approval: "P-2" });
    rejected("T-3", { approval: "rejected:P-1" });
    rejected("T-4", { approval: "rejected:P-2" });
    rejected("T-5", { approval: "rejected:P-2" }); // the card actually picked this item
    rejected("T-6", { approval: "rejected:P-3" });
    rejected("T-7", { approval: "rejected:P-1" }); // absent from the linked card
    rejected("T-8", { approval: "rejected:P-missing" });
    rejected("T-9", {});
    rejected("T-10", { approval: "rejected:P-4" });
    rejected("T-11", { approval: "rejected:P-5" });
    rejected("T-12", { approval: "rejected:P-6" });

    rejected("T-13", { approval: "superseded:D-M0020" });
    rejected("T-14", { approval: "superseded:unrunnable" });
    rejected("T-15", { approval: "superseded:unknown" });
    rejected("T-16", { approval: "superseded:resolved" }); // what rules.ts writes when it retires an open card

    const run = Bun.spawnSync([process.execPath, "src/cli.ts", "metrics", "1"], {
      env: { ...process.env, ZENO_HOME: root, HUB_DATA: data, HUB_SYNC: "local" },
    });
    expect(run.exitCode).toBe(0);
    const metrics = JSON.parse(readFileSync(join(data, "fleet", "metrics.json"), "utf8"));
    expect(metrics.proposals_rejected_total).toBe(16);
    expect(metrics.rejected_task_reasons).toEqual({
      scope: "all_retained_records", system_superseded: 3, system_unrunnable: 1, cancelled: 1,
      owner_batch_none: 1, owner_batch_unselected: 1, unclassified: 9,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("learning takes only the owner's answer to a proposal as a no, not a task they cancelled", () => {
  const root = mkdtempSync(join(tmpdir(), "zeno-rejected-learn-"));
  const data = join(root, "data"), learn = join(root, "learn");
  const rejected = (id: string, meta: Record<string, string>) =>
    writeDoc(join(data, "tasks", "rejected", id + ".md"), { id, title: `task ${id}`, agent: "lead", created: "2000-01-03T00:00:00Z", ...meta }, "");
  const batch = (id: string, items: string, answer: string, answered: string, answered_by = "owner(chat)") =>
    writeDoc(join(data, "decisions", "closed", id + ".md"), { id, kind: "proposals", items, answer, answered, answered_by }, "");
  try {
    batch("P-1", "T-1", "none", "2000-01-03T00:00:00Z");
    batch("P-2", "T-2,T-3", "2", "2000-01-03T00:00:00Z");
    batch("P-3", "T-4", "none", "2000-01-01T00:00:00Z"); // learned last time
    batch("P-4", "T-5", "none", "2000-01-03T00:00:00Z", "judge");
    rejected("T-1", { approval: "rejected:P-1", created: "2000-01-01T00:00:00Z" }); // proposed before the last digest, answered after it
    rejected("T-2", { approval: "rejected:P-2" });
    rejected("T-4", { approval: "rejected:P-3" });
    rejected("T-5", { approval: "rejected:P-4" });
    rejected("T-6", { cancelled: "2000-01-03T00:00:00Z", source: "owner@chat" });
    rejected("T-7", { approval: "superseded:T-8" });
    mkdirSync(learn, { recursive: true });
    writeFileSync(join(learn, "state.json"), JSON.stringify({ __hub_since: "2000-01-02T00:00:00Z" }));
    const run = Bun.spawnSync([process.execPath, "src/cli.ts", "learn", "--dry"], {
      env: { ...process.env, HOME: root, USERPROFILE: root, ZENO_HOME: root, HUB_DATA: data, HUB_SYNC: "local" },
    });
    expect(run.stderr.toString()).toBe("");
    expect(run.exitCode).toBe(0);
    const digest = readFileSync(join(learn, readdirSync(learn).find((f) => f.startsWith("digest-"))!), "utf8");
    expect(digest.split("\n").filter((l) => l.startsWith("- [hub-rejected]"))).toEqual([
      "- [hub-rejected] owner declined proposed task: task T-1 (lead)",
      "- [hub-rejected] owner left proposed task unselected: task T-2 (lead)",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
