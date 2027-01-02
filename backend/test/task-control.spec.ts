import { expect, test } from "bun:test";
import { resolve } from "node:path";

// Pause, resume, retry, another member, and a word to a running task: the tick, the worker, the agent's process and the
// writes to the task files are the real ones. Each case runs in a child process of its own, side by side.
const setup = `
  import { mock } from "bun:test";
  import assert from "node:assert/strict";
  import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
  const core = { ...await import("./src/core") };
  const accounts = { ...await import("./src/accounts") };
  const resources = { ...await import("./src/resources") };
  const github = { ...await import("./src/github") };
  const { P, readDoc, writeDoc } = core;
  for (const d of ["agents/dev", "journal", "tasks/inbox", "tasks/waiting", "tasks/active", "tasks/failed", "tasks/rejected", "fleet/hosts", "runs"]) mkdirSync(P(d), { recursive: true });
  writeFileSync(P("agents", "dev", "profile.md"), "# Developer");
  mock.module("./src/core", () => ({ ...core, hostName: () => "worker" }));
  const account = { cli: "bun", name: "default", dir: P("account") };
  mock.module("./src/accounts", () => ({ ...accounts, pickAccount: () => account, taskAccount: () => account, pendingLoginIds: () => new Set(), retryLogins: async () => {} }));
  mock.module("./src/resources", () => ({ ...resources, sample: () => ({ loadRatio: 0 }), allowedParallel: () => 3, canRunHeavy: () => true, ensureDisk: async () => {} }));
  mock.module("./src/github", () => ({ ...github, githubStarved: async () => ({ starved: false }) }));
  console.error = () => {};
  const { closeTask, tick } = await import("./src/cli");
  const { addFollowUp, dataActs, hearNow } = await import("./src/brain");
  const acts = dataActs("worker", { pull: async () => true, push: async () => true });

  // the agent keeps its prompt and runs until the test lets it finish
  const go = P("go");
  const agent = 'const fs = require("node:fs"), dir = process.argv[1]; fs.writeFileSync(dir + "/" + fs.readdirSync(dir).length + ".txt", fs.readFileSync(0, "utf8"));'
    + 'const t = setInterval(() => { if (!fs.existsSync(process.argv[2])) return; clearInterval(t);'
    + 'console.log("\`\`\`json\\\\n" + JSON.stringify({ status: "done", summary: "agent result" }) + "\\\\n\`\`\`"); }, 20);';
  const cfg = { fleet: { primary: "primary" }, clis: { bun: { command: [process.execPath, "-e", agent, P("runs"), go] } } };
  const file = (dir, id) => P("tasks", dir, id + ".md");
  const where = (id) => ["inbox", "active", "waiting", "blocked", "done", "failed", "rejected"].filter((d) => existsSync(file(d, id))).join();
  const prompts = () => readdirSync(P("runs")).sort().map((f) => readFileSync(P("runs", f), "utf8"));
  const add = (dir, id, extra = {}) => writeDoc(file(dir, id), { id, title: "work", agent: "lead", cli: "bun", planned: "yes", created: core.now(), ...extra }, "the request");
  const until = async (ok) => { for (let i = 0; i < 400 && !ok(); i++) await Bun.sleep(20); assert.ok(ok(), String(ok) + "\\n" + readFileSync(P("journal", core.today() + ".md"), "utf8")); };
  const begin = async (id, extra) => { add("inbox", id, extra); await tick(cfg, true); await until(() => prompts().length === 1 && prompts()[0]); };
`;

const cases: Record<string, string> = {
  "a task that left its run just before the owner cancelled it is closed by the primary, with its card": `
    add("blocked", "T-9621", { stop: "cancel", decision: "D-9621" });
    writeDoc(P("decisions", "open", "D-9621.md"), { id: "D-9621", task: "T-9621", question: "which one?" }, "");
    add("waiting", "T-9622", { stop: "finish" });
    await tick(cfg, false); // not by a worker
    assert.deepEqual([where("T-9621"), where("T-9622")], ["blocked", "waiting"]);
    await tick({ ...cfg, fleet: { primary: "worker" } }, false);
    await until(() => where("T-9621") === "rejected" && where("T-9622") === "done");
    assert.ok(existsSync(P("decisions", "closed", "D-9621.md")) && !existsSync(P("decisions", "open", "D-9621.md")));`,
  "a word to a running task: it stops, and the same claim goes on at once with it": `
    await begin("T-9601");
    addFollowUp(file("active", "T-9601"), "use the blue one", false);
    hearNow(file("active", "T-9601"), "worker");
    await until(() => prompts().length === 2 && prompts()[1]);
    assert.equal(where("T-9601"), "active");
    assert.match(prompts()[1], /> use the blue one/);
    assert.match(prompts()[1], /stopped on purpose for you to hear it/);
    assert.equal(readDoc(file("active", "T-9601")).meta.stop, undefined);
    writeFileSync(go, "");
    await until(() => where("T-9601") === "done"); // once: the words are not taken for news again when it ends
    assert.equal(prompts().length, 2);
    assert.doesNotMatch(readDoc(file("done", "T-9601")).body, /stopped on purpose/);`,
  "pause stops a running task and keeps it asleep; resume goes on with what is done": `
    await begin("T-9602");
    assert.deepEqual(await acts.control_task({ tool: "control_task", id: "T-9602", action: "pause" }), { ok: true, id: "T-9602", state: "paused" });
    await until(() => where("T-9602") === "waiting");
    assert.ok(readDoc(file("waiting", "T-9602")).meta.paused);
    await tick(cfg, false); await tick({ ...cfg, fleet: { primary: "worker" } }, false); // neither a worker's tick nor the primary's wakes it
    assert.equal(where("T-9602"), "waiting");
    assert.equal(prompts().length, 1);
    writeFileSync(go, "");
    assert.equal((await acts.control_task({ tool: "control_task", id: "T-9602", action: "resume" })).ok, true);
    assert.equal(where("T-9602"), "inbox");
    await tick(cfg, false);
    await until(() => where("T-9602") === "done");
    assert.match(prompts()[1], /paused this task and has now let it go on/);
    assert.equal(readDoc(file("done", "T-9602")).meta.paused, undefined);`,
  "pause and resume leave a wait as it was": `
    const wake = new Date(Date.now() + 3600_000).toISOString();
    add("waiting", "T-9603", { wait_kind: "ci", wake_at: wake, waiting_on: "CI" });
    await acts.control_task({ tool: "control_task", id: "T-9603", action: "pause" });
    assert.ok(readDoc(file("waiting", "T-9603")).meta.paused);
    await acts.control_task({ tool: "control_task", id: "T-9603", action: "resume" });
    const { meta } = readDoc(file("waiting", "T-9603"));
    assert.deepEqual([meta.paused, meta.paused_from, meta.wake_at, meta.wait_kind], [undefined, undefined, wake, "ci"]);`,
  "another member and model for a running task: it stops and is queued for them with what was done": `
    await begin("T-9604");
    assert.equal((await acts.reassign_task({ tool: "reassign_task", id: "T-9604", agent: "dev", model: "opus", effort: "high" })).ok, true);
    await until(() => where("T-9604") === "inbox");
    const { meta, body } = readDoc(file("inbox", "T-9604"));
    assert.deepEqual([meta.agent, meta.ask_model, meta.ask_effort, meta.cli, meta.stop, meta.claimed_by], ["dev", "opus", "high", "claude", undefined, undefined]);
    assert.match(meta.requeue_note, /changed who does it or how/);
    assert.match(body, /## Reassigned/);`,
  "a task running on another machine: cancel reaches it with that machine's next pull": `
    // written on the primary, read here: this machine runs it
    await begin("T-9605");
    const { meta, body } = readDoc(file("active", "T-9605"));
    writeDoc(file("active", "T-9605"), { ...meta, stop: "cancel" }, body);
    await tick(cfg, false);
    await until(() => where("T-9605") === "rejected");
    // and the other side: the primary leaves the mark for a machine that is online
    add("active", "T-9606", { claimed_by: "elsewhere" });
    writeFileSync(P("fleet", "hosts", "elsewhere.json"), JSON.stringify({ host: "elsewhere", caps: [], seen: core.now(), busy: 1, version: "1" }));
    assert.equal(await closeTask("worker", "T-9606"), "cancelled");
    assert.deepEqual([where("T-9606"), readDoc(file("active", "T-9606")).meta.stop], ["active", "cancel"]);
    // one that is gone cannot stop it: closed here
    add("active", "T-9607", { claimed_by: "gone" });
    assert.equal(await closeTask("worker", "T-9607"), "cancelled");
    assert.equal(where("T-9607"), "rejected");`,
  "cancelling a task that was split stops its running parts and takes their cards; what is over stays as it is": `
    for (const d of ["tasks/blocked", "tasks/done", "decisions/open", "decisions/closed"]) mkdirSync(P(d), { recursive: true });
    const card = (dir, id, task, extra = {}) => writeDoc(P("decisions", dir, id + ".md"), { id, task, question: "Blue or red?", ...extra }, "which");
    writeFileSync(P("fleet", "hosts", "elsewhere.json"), JSON.stringify({ host: "elsewhere", caps: [], seen: core.now(), busy: 1, version: "1" }));
    const part = { source: "followup:T-9620", parent: "T-9620" };
    await begin("T-9621", part);
    add("waiting", "T-9620", { wait_reason: "task", children: "T-9621,T-9622,T-9623,T-9624,T-9625" });
    add("blocked", "T-9622", { ...part, decision: "D-9622" }); card("open", "D-9622", "T-9622");
    add("done", "T-9623", { ...part, finished: "2027-01-01T00:00:00Z" }); card("closed", "D-9623", "T-9623", { answer: "A", answered_by: "owner" });
    add("active", "T-9624", { ...part, claimed_by: "elsewhere" }); card("open", "D-9624", "T-9624");
    add("waiting", "T-9625", { ...part, wait_reason: "task", children: "T-9626" }); // a part that was split as well
    add("blocked", "T-9626", { source: "followup:T-9625", parent: "T-9625", decision: "D-9626" }); card("open", "D-9626", "T-9626");
    add("blocked", "T-9627", { decision: "D-9627" }); card("open", "D-9627", "T-9627"); // somebody else's
    assert.equal(await closeTask("worker", "T-9620"), "cancelled");
    assert.deepEqual(["T-9620", "T-9621", "T-9622", "T-9623", "T-9624", "T-9625", "T-9626", "T-9627"].map(where), ["rejected", "rejected", "rejected", "done", "active", "rejected", "rejected", "blocked"]);
    assert.equal(readDoc(file("active", "T-9624")).meta.stop, "cancel"); // its own machine stops it, and closes its card
    assert.match(readDoc(file("rejected", "T-9621")).body, /Parent T-9620 was cancelled/);
    assert.deepEqual(readdirSync(P("decisions", "open")).sort(), ["D-9624.md", "D-9627.md"]);
    assert.equal(readDoc(P("decisions", "closed", "D-9623.md")).meta.answer, "A");
    writeFileSync(go, ""); // the part that ran was stopped: what it would say now counts for nothing
    await Bun.sleep(500);
    assert.equal(where("T-9621"), "rejected");
    assert.doesNotMatch(readDoc(file("rejected", "T-9621")).body, /agent result/);`,
  "a split task the owner finished himself ends its parts as done, also the one that runs": `
    await begin("T-9631", { source: "followup:T-9630", parent: "T-9630" });
    add("waiting", "T-9630", { wait_reason: "task", children: "T-9631" });
    assert.equal(await closeTask("worker", "T-9630", true), "done");
    assert.deepEqual(["T-9630", "T-9631"].map(where), ["done", "done"]);`,
  "retry runs an ended task again; one waiting for an answer keeps waiting": `
    add("failed", "T-9608", { attempt: "3", run_limits: "4", status: "failed", finished: core.now() });
    add("rejected", "T-9609", { cancelled: core.now() });
    for (const id of ["T-9608", "T-9609"]) assert.equal((await acts.control_task({ tool: "control_task", id, action: "retry" })).ok, true);
    const { meta } = readDoc(file("inbox", "T-9608"));
    assert.deepEqual([meta.attempt, meta.run_limits, meta.status, meta.finished], [undefined, undefined, undefined, undefined]);
    assert.equal(readDoc(file("inbox", "T-9609")).meta.cancelled, undefined);
    mkdirSync(P("tasks", "blocked"), { recursive: true }); mkdirSync(P("decisions", "open"), { recursive: true });
    add("blocked", "T-9610", { decision: "D-0001" }); writeDoc(P("decisions", "open", "D-0001.md"), { id: "D-0001", task: "T-9610" }, "card");
    assert.match((await acts.control_task({ tool: "control_task", id: "T-9610", action: "retry" })).error, /D-0001/);`,
  "a pause asked for on a machine that went away holds when the task comes here": `
    add("inbox", "T-9611", { stop: "pause" });
    await tick(cfg, false);
    await until(() => where("T-9611") === "waiting");
    assert.equal(prompts().length, 0);`,
};

const started = Object.entries(cases).map(([name, body]) => [name, Bun.spawn([process.execPath, "--preload", "./test/preload.ts", "--eval", `${setup}${body}\n    process.exit(0);`],
  { cwd: resolve(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" })] as const);
for (const [name, proc] of started) test(name, async () => {
  expect(await new Response(proc.stderr).text()).toBe("");
  expect(await proc.exited).toBe(0);
}, 120_000);
