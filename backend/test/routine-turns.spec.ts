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
  "the Discord digest of a primary that only coordinates goes to another computer, with the messages in it": `
    here = "primary"; beat("primary");
    const { readState, spool, writeState } = await import("./src/discord");
    const { rmSync, unlinkSync } = await import("node:fs");
    const say = (id, text) => { const s = readState(); spool({ guild: "1", channel: "2", parent: "2", id, author: "u7", name: "dev7", bot: false, text, at: "2026-12-16T02:00:00Z" }, s); writeState(s); };
    const digest = { name: "discord-digest", every: "1h", agent: "lead", cli: "bun", only_if: "discord", prompt: "Daily digest." };
    const made = () => ["proposed", "inbox", "active", "done"].flatMap((d) => list(P("tasks", d), /^T-/)).map((f) => readDoc(f)).filter((d) => d.meta.source === "routine:discord-digest");
    const go = async (more) => { await tick({ ...cfg, host: { max_parallel: 0 }, discord: { enabled: true }, routine: [{ ...digest, ...more }] }, false); return made(); };
    say("11", "How do I build it?");
    // left from before: for the primary, where it never starts
    writeDoc(file("inbox", "T-0100"), { id: "T-0100", title: "digest", agent: "lead", cli: "bun", host: "primary", source: "routine:discord-digest", planned: "yes", created: core.now() }, "x");
    const [one, ...more] = await go({ readonly: true });
    assert.deepEqual(more, []);
    assert.ok(existsSync(file("rejected", "T-0100")));
    assert.ok(!one.meta.host || one.meta.host === "any", one.meta.host);
    assert.match(one.body, /^Daily digest[^]*Do not run it again[^]*How do I build it/);
    assert.equal(readState().digested, 1);
    // one that waits for the owner is replaced by the next, which then has the same messages
    unlinkSync(file("inbox", one.meta.id)); rmSync(P("logs"), { recursive: true }); say("12", "And on Windows?");
    const [asks] = await go({});
    assert.ok(existsSync(file("proposed", asks.meta.id)));
    assert.match(asks.body, /And on Windows/);
    assert.equal(readState().digested, 1);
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
