// A run that is stopped for silence counts by the report it had given: only a command it left running kept it open.
import { tickCases } from "./tick-cases";

const quiet = `
  let out = "", runs = 0;
  mock.module("./src/runner", () => ({ ...runner, runAgent: async () => { runs++; return out + runner.STALLED + " no output for 45 minutes"; } }));
  const block = (r) => "\`\`\`json\\n" + JSON.stringify(r) + "\\n\`\`\`";
  const where = (id) => ["inbox", "active", "done", "failed"].find((d) => existsSync(file(d, id)));
`;

tickCases({
  "a finished task is done, and does not run again": `${quiet}
    out = "The release notes are on the site.\\n" + block({ status: "done", summary: "Published the release notes" });
    put("T-9711", {}, "publish them");
    await tick(cfg, false);
    await tick(cfg, false);
    assert.equal(where("T-9711"), "done");
    assert.equal(runs, 1);
    assert.match(readDoc(file("done", "T-9711")).body, /Published the release notes/);
  `,
  "a run without a report is taken up again, twice at most": `${quiet}
    out = "Building the site";
    put("T-9712", {}, "publish them");
    await tick(cfg, false);
    assert.equal(where("T-9712"), "inbox");
    assert.match(readDoc(file("inbox", "T-9712")).meta.requeue_note, /no output for 45 minutes/);
    await tick(cfg, false);
    await tick({ ...cfg, fleet: { ...cfg.fleet, max_attempts: 1 } }, false);
    assert.equal(where("T-9712"), "failed");
    assert.equal(runs, 3);
  `,
});
