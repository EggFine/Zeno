// A task that ends with its agent's own "failed" report is a failed task, whatever service its words quote. A run that the
// AI's provider refused sets the account aside and keeps the task, also when the agent had shown a result block before.
import { fakeCli, tickCases } from "./tick-cases";

const cases = `${fakeCli}
  const refusal = {
    claude: (text) => [result(text, { is_error: true })],
    codex: (text) => [{ type: "error", message: text }, { type: "turn.failed", error: { message: text } }],
    agy: (text) => [{ event: "result", result: { status: "ERROR", response: "", error: text } }],
  };
  const example = "If it cannot be done I will end like this:\\n" + block("failed", "what went wrong") + "\\nNow the work.";
  const npm = block("failed", "npm publish was refused: 401 Unauthorized, the NPM_TOKEN secret has expired");
  const failed = { task: "failed", parked: [] }, quota = { task: "inbox", parked: ["quota"] }, auth = { task: "inbox", parked: ["auth"] };
`;

tickCases({
  "a 401 or a rate limit that the agent reports does not park its AI account": `${cases}
    for (const cli of ["claude", "codex", "agy"]) {
      assert.deepEqual(await ends(cli, [step[cli], says[cli](npm)]), failed, cli);
      assert.deepEqual(await ends(cli, [says[cli](block("failed", "GitHub API rate limit exceeded"))]), failed, cli);
      assert.deepEqual(await ends(cli, [says[cli](npm + "\\nThe 401 is npm's: a new token is needed.")]), failed, cli);
    }
  `,
  "nor does one that only a tick of the to-do list or a turn without news followed": `${cases}
    assert.deepEqual(await ends("claude", [says.claude(npm), tool("TodoWrite", { todos: [] }), result("npm answers 401.")]), failed);
    assert.deepEqual(await ends("claude", [says.claude(npm), result(npm), step.claude, says.claude("Still 401."), result("Still 401.")]), failed);
  `,
  "a run that ends on its provider's refusal parks the account and keeps the task": `${cases}
    for (const cli of ["claude", "codex", "agy"]) {
      assert.deepEqual(await ends(cli, [step[cli], ...refusal[cli]("You've hit your usage limit, resets 3pm")], ""), quota, cli);
      assert.deepEqual(await ends(cli, refusal[cli]("API Error: 401 Invalid authentication credentials"), ""), auth, cli);
    }
  `,
  "also after an example of a result block": `${cases}
    for (const cli of ["claude", "codex", "agy"]) for (const work of [[], [step[cli]]]) {
      assert.deepEqual(await ends(cli, [says[cli](example), ...work, ...refusal[cli]("You've hit your usage limit, resets 3pm")], ""), quota, cli);
      assert.deepEqual(await ends(cli, [says[cli](example), ...work, ...refusal[cli]("unexpected status 401 Unauthorized")], ""), auth, cli);
    }
    assert.deepEqual(await ends("agy", [says.agy(example)], "Error: authentication required"), auth);
    for (const cli of ["claude", "codex", "agy"]) for (const status of ["done", "waiting", "needs_decision"])
      assert.deepEqual(await ends(cli, [says[cli](block(status, "how it will end")), step[cli], ...refusal[cli]("You've hit your usage limit, resets 3pm")], ""), quota, cli + " " + status);
  `,
  "and after a turn of Claude's that ended on a failed result": `${cases}
    const first = block("failed", "the build is broken, its log is still to come");
    assert.deepEqual(await ends("claude", [says.claude(first), result(first), ...refusal.claude("You've hit your session limit, resets 3pm")], ""), quota);
  `,
});
