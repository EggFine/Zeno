import { tickCases } from "./tick-cases";

tickCases({
  "the scheduler notes that a routine's time came, and why it started nothing": `
    here = "primary"; beat("primary");
    const { ROUTINE_STATE } = await import("./src/routine-times");
    const { readFileSync } = await import("node:fs");
    mkdirSync(P("logs"), { recursive: true });
    const long = new Date(Date.now() - 86_400_000).toISOString(), same = new Bun.CryptoHasher("sha1").update("a\\n").digest("hex");
    writeFileSync(ROUTINE_STATE, JSON.stringify({ quiet: long, "quiet#signal": same, busy: long, goes: long, "goes#skipped": "nothing-new", off: long, nobody: long }));
    writeDoc(file("inbox", "T-0100"), { id: "T-0100", title: "busy", agent: "lead", cli: "bun", host: "macbook", source: "routine:busy", planned: "yes", created: core.now() }, "x");
    const r = (name, extra) => ({ name, every: "1h", agent: "lead", prompt: "Look.", ...extra });
    cfg.routine = [r("quiet", { signal: "echo a" }), r("busy"), r("goes"), r("off", { enabled: false }), r("nobody", { requires: "gpu" })];
    await run({ status: "done", summary: "Looked." });
    const s = JSON.parse(readFileSync(ROUTINE_STATE, "utf8"));
    assert.deepEqual(["quiet", "busy", "goes", "off", "nobody"].map((n) => s[n + "#skipped"]), ["nothing-new", "still-running", undefined, undefined, "no-computer"]);
    assert.equal(s.off, long);
    for (const n of ["quiet", "busy", "goes", "nobody"]) assert.ok(s[n] > long, n);
  `,
  "whether a routine asks first is judged by the config its prompt came from, not by the file as it is by then": `
    here = "primary"; beat("primary");
    const { needsApproval } = await import("./src/autonomy");
    core.setApprovalGate((source) => needsApproval(core.loadConfig(), source)); // as cli.ts main does
    writeFileSync(P("config.toml"), '[[routine]]\\nname = "swap"\\nevery = "1h"\\nreadonly = true\\nprompt = "Look."\\n');
    cfg.routine = [{ name: "swap", every: "1h", agent: "lead", prompt: "Change something." }, { name: "watch", every: "1h", agent: "lead", prompt: "Look.", readonly: true }];
    await run({ status: "done", summary: "Looked." });
    const waiting = list(P("tasks", "proposed"), /^T-/).map((f) => readDoc(f)).map((d) => [d.meta.source, d.body.trim()]);
    assert.deepEqual(waiting, [["routine:swap", "Change something."]]);
  `,
});
