// A task that ends with its agent's own "failed" report is a failed task, whatever service its words quote; only a run that
// ended without a report is looked at for an AI account that ran out of quota or lost its login.
import { tickCases } from "./tick-cases";

const failing = `
  const parked = [];
  let out = "";
  mock.module("./src/accounts", () => ({ ...accounts, pickAccount: () => account, taskAccount: () => account, failoverAccount: () => null,
    reportFailure: async (_a, kind) => void parked.push(kind), reportNetworkBlock: async () => {}, pendingLoginIds: () => new Set(), retryLogins: async () => {} }));
  mock.module("./src/runner", () => ({ ...runner, runAgent: async () => out }));
  const ended = async (text) => {
    out = text;
    put("T-9701", {}, "publish it");
    await tick({ ...cfg, fleet: { ...cfg.fleet, max_attempts: 1 } }, false);
    return { parked: parked.splice(0), failed: existsSync(file("failed", "T-9701")) };
  };
  const report = (summary) => "I could not finish.\\n\`\`\`json\\n" + JSON.stringify({ status: "failed", summary }) + "\\n\`\`\`";
`;

tickCases({
  "a 401 or a rate limit that the agent reports does not park its AI account": `${failing}
    assert.deepEqual(await ended(report("npm publish was refused: 401 Unauthorized, the NPM_TOKEN secret has expired")), { parked: [], failed: true });
    assert.deepEqual(await ended(report("GitHub API rate limit exceeded, the release could not be created")), { parked: [], failed: true });
  `,
  "a run that ends on its provider's refusal parks the account and keeps the task": `${failing}
    assert.deepEqual(await ended("You've hit your usage limit, resets 3pm\\n[exit 1] "), { parked: ["quota"], failed: false });
    assert.deepEqual(await ended("API Error: 401 Invalid authentication credentials\\n[exit 1] "), { parked: ["auth"], failed: false });
  `,
});
