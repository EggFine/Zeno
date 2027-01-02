// A run that is stopped for silence, or at its work limit, counts by the report it ended on: only a command it left running
// kept it open. One that had shown a result block and then went on with its work has not reported, and is taken up again.
import { fakeCli, tickCases } from "./tick-cases";

const quiet = `${fakeCli}
  const stalls = async (cli, events) => (await ends(cli, events, undefined, true)).task;
  const notes = (dir) => readDoc(file(dir, "T-" + (9700 + runs))).body;
  const done = block("done", "Published the release notes");
  const example = "I will end with a block like this, first the tests:\\n" + done;
`;
/** Each run gives the next of `outs`: what the agent said, whether that is its report, and how the run was stopped. */
const mocked = `
  let outs = [], runs = 0;
  mock.module("./src/runner", () => ({ ...runner, runAgent: async (_cli, launch) => { const [said, reported, stop] = outs[runs++]; launch.reported = reported; return said + stop; } }));
  const block = (r) => "\`\`\`json\\n" + JSON.stringify(r) + "\\n\`\`\`";
  const where = (id) => ["inbox", "active", "done", "failed"].find((d) => existsSync(file(d, id)));
`;

tickCases({
  "a finished task is done, and does not run again": `${quiet}
    for (const cli of ["claude", "codex", "agy"]) {
      assert.equal(await stalls(cli, [step[cli], says[cli](done)]), "done", cli);
      assert.match(notes("done"), /Published the release notes/);
    }
    const background = { type: "system", subtype: "background_tasks_changed", tasks: [{}] };
    assert.equal(await stalls("claude", [step.claude, background, says.claude(done), result(done)]), "done");
    assert.equal(await stalls("claude", [says.claude(done), tool("TodoWrite", { todos: [] }), result("All done.")]), "done");
    assert.equal(await stalls("claude", [says.claude(done), result(done), step.claude, says.claude("Nothing new."), result("Nothing new.")]), "done");
  `,
  "a task that its agent gave up is failed for the agent's reason, and does not run again": `${quiet}
    for (const cli of ["claude", "codex", "agy"]) {
      assert.equal(await stalls(cli, [step[cli], says[cli](block("failed", "The release key is missing"))]), "failed", cli);
      assert.match(notes("failed"), /The release key is missing/);
    }
  `,
  "an example of a result is none: the task is taken up again": `${quiet}
    for (const cli of ["claude", "codex", "agy"]) {
      assert.equal(await stalls(cli, [says[cli](example)]), "inbox", cli);
      assert.equal(await stalls(cli, [says[cli](example), step[cli]]), "inbox", cli);
      assert.equal(await stalls(cli, [says[cli](example), step[cli], says[cli]("The tests run.")]), "inbox", cli);
      assert.equal(await stalls(cli, [says[cli](block("delegated", "split", { followups: [{ title: "Part A", body: "a" }] })), step[cli]]), "inbox", cli);
    }
  `,
  "nor is the result of a turn that the agent went on from": `${quiet}
    const part = block("done", "Part 1 is up, the tests still run");
    assert.equal(await stalls("claude", [says.claude(part), result(part), says.claude("The tests failed, I fix them."), step.claude]), "inbox");
  `,
  "a run without a report is taken up again, twice at most": `${mocked}
    outs = Array(3).fill(["Building the site", false, runner.STALLED + " no output for 45 minutes"]);
    put("T-9712", {}, "publish them");
    await tick(cfg, false);
    assert.equal(where("T-9712"), "inbox");
    assert.match(readDoc(file("inbox", "T-9712")).meta.requeue_note, /no output for 45 minutes/);
    await tick(cfg, false);
    await tick({ ...cfg, fleet: { ...cfg.fleet, max_attempts: 1 } }, false);
    assert.equal(where("T-9712"), "failed");
    assert.equal(runs, 3);
  `,
  "at the work limit a report counts, and an example is followed by the checkpoint": `${mocked}
    const limit = runner.RUN_LIMIT + " hit the 55-minute work limit";
    outs = [[block({ status: "failed", summary: "The release key is missing" }), true, limit]];
    put("T-9713", {}, "publish them");
    await tick({ ...cfg, fleet: { ...cfg.fleet, max_attempts: 1 } }, false);
    assert.equal(where("T-9713"), "failed");
    assert.match(readDoc(file("failed", "T-9713")).body, /The release key is missing/);
    outs = [, [block({ status: "done", summary: "an example" }), false, limit], [block({ status: "done", summary: "Published them" }), true, ""]];
    put("T-9714", {}, "publish them");
    await tick(cfg, false);
    assert.equal(where("T-9714"), "done");
    assert.match(readDoc(file("done", "T-9714")).body, /Published them/);
    assert.equal(runs, 3);
  `,
});
