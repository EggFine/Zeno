// Antigravity CLI (`agy --input-format stream-json --output-format stream-json`) protocol helpers.
// Docs: https://antigravity.google/docs/cli/headless.md, checked against agy 1.6.7.
// Each stdin line is `{"event":"user","message":{"content":"..."}}`; stdout emits NDJSON events:
//   init → step_update (tool / subagent / agent_response text_delta) → result, one result per prompt
// It ends once stdin is closed and the turn is over. A failed turn (quota, sign-in, region) carries the reason in
// `result.error`, which must reach classify().
import type { PlanItem } from "./core";

/** Encode one user prompt for `agy --input-format stream-json`. */
export function agyUserMessage(content: string): string {
  return JSON.stringify({ event: "user", message: { content } }) + "\n";
}

export const AGY_STREAM = ["agy", "--input-format", "stream-json", "--output-format", "stream-json", "--disable-slash-commands"];

/** Session-only `--settings` JSON for a headless agent run (never written to the user's settings.json).
 *  Deny rules win over `toolPermission: "always-proceed"`: they are Zeno's hard gates. `agentMode` is named because agy
 *  otherwise starts in "auto", a sandbox that asks before it leaves the folder, and nobody is there to answer. */
export function agySettingsJson(deny: string[]): string {
  return JSON.stringify({
    agentMode: "accept-edits",
    toolPermission: "always-proceed",
    allowNonWorkspaceAccess: true,
    artifactReviewPolicy: "always-proceed",
    ...(deny.length ? { permissions: { deny } } : {}),
  });
}

/** For a run that only answers: every tool that reaches anything is denied. */
export const AGY_ANSWER_ONLY = JSON.stringify({
  agentMode: "accept-edits", toolPermission: "strict", artifactReviewPolicy: "always-proceed",
  permissions: { deny: ["command", "read_file", "write_file", "read_url", "execute_url", "download_url", "mcp"].map((t) => `${t}(*)`) },
});

const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];
/** The flags for a model and thinking level. A model's name may end in its level ("gemini-4-neon-high"), and agy refuses a
 *  second one next to it: the level chosen by itself counts. */
export function agyModelArgs(model = "", effort = ""): string[] {
  const name = effort ? model.replace(new RegExp(`-(${LEVELS.join("|")})$`), "") : model;
  return [...(name ? ["--model", name] : []), ...(effort ? ["--effort", effort] : [])];
}
/** agy ends at once when the model has not the thinking level asked for, and names those it has. The nearest of them, the
 *  lower one of two; "" when the level cannot be chosen at all, undefined when that is not what went wrong. */
export function agyEffortInstead(output: string): string | undefined {
  const m = output.match(/has no \\?"(\w+)\\?" effort(?: \(available: ([^)]*)\))?/);
  if (!m) return /--effort is not supported for model/.test(output) ? "" : undefined;
  const asked = LEVELS.indexOf(m[1]!), has = (m[2] ?? "").split(/,\s*/).filter((l) => LEVELS.includes(l) && l !== m[1]);
  return has.sort((a, b) => Math.abs(LEVELS.indexOf(a) - asked) - Math.abs(LEVELS.indexOf(b) - asked) || LEVELS.indexOf(a) - LEVELS.indexOf(b))[0] ?? "";
}

/** Model reported by `init` event, if set. */
export function agyInitModel(event: any): string | undefined {
  if (event?.event === "init" && typeof event.init?.model === "string" && event.init.model) return event.init.model;
  return undefined;
}

export type AgyToolStep = { id: string; state: string; name: string; input: any; isSubagent: boolean };

/** Tool or subagent step update from `step_update` event. */
export function agyToolStep(event: any): AgyToolStep | undefined {
  if (event?.event !== "step_update") return undefined;
  const u = event.step_update;
  if (!u || typeof u !== "object") return undefined;
  if (u.step_type === "tool" || u.tool_info || u.subagent_info) {
    const name = String(u.tool_name ?? u.tool_info?.name ?? (u.subagent_info ? "invoke_subagent" : "tool"));
    const isSubagent = !!u.subagent_info || /^(invoke_subagent|run_workflow|browser_subagent)$/.test(name);
    return { id: String(u.step_index ?? name), state: String(u.state ?? ""), name, input: u.tool_info?.parameters ?? {}, isSubagent };
  }
  return undefined;
}

/** What a run on Antigravity is told about its plan: it has no to-do tool, so a command that does nothing stands in for one
 *  and `agyPlan` reads it out of the event stream. */
export const AGY_PROGRESS = `# To-do list
The owner's app shows your to-do list as the task's progress. You have no tool for it, so keep the list with this command, which only shows it:
\`zeno plan "[x] Read the failing test" "[>] Fix the parser" "[ ] Open the PR"\`
\`[x]\` is done, \`[>]\` in progress, \`[ ]\` not started. Run it, always as a command of its own and with the whole list, before your first other step, each time an item is done, and when the plan changes: 3 to 8 items that cover the work, in the owner's language and plain words, without commands or file names.`;

/** The plan in a `zeno plan …` command of this step; undefined when it is another step. */
export function agyPlan(step: AgyToolStep): PlanItem[] | undefined {
  const line = step.name === "run_command" ? String(step.input?.CommandLine ?? "") : "";
  const args = line.match(/^\s*(?:\S*\/)?zeno\s+plan\s+([\s\S]+)$/)?.[1];
  if (!args) return;
  const items = [...args.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'/g)].map((m) => m[2] ?? m[1]!.replace(/\\(.)/g, "$1")).flatMap((item): PlanItem[] => {
    const m = item.trim().match(/^\[([ x>]?)\]\s*(\S[\s\S]*)$/i);
    if (!m) return [];
    const text = m[2]!.replace(/\s+/g, " ");
    return [{ text: text.length > 120 ? text.slice(0, 119) + "…" : text, state: m[1] === ">" ? "active" : /x/i.test(m[1]!) ? "done" : "todo" }];
  });
  return items.length ? items.slice(0, 20) : undefined;
}

/** Incremental assistant text from an `agent_response` step update. */
export function agyTextDelta(event: any): string | undefined {
  if (event?.event !== "step_update") return undefined;
  const u = event.step_update;
  if (u?.step_type === "agent_response" && typeof u.text_delta === "string") return u.text_delta;
  return undefined;
}

/** The reply of a finished turn, undefined for any other event. */
export function agyResult(event: any): string | undefined {
  if (event?.event !== "result") return;
  const text = event.result?.response;
  return typeof text === "string" ? text : "";
}

/** A turn that failed, with its reason. */
export function agyError(event: any): string | undefined {
  if (event?.event !== "result") return;
  const r = event.result ?? {};
  const err = typeof r.error === "string" ? r.error.trim() : "";
  return err || (r.status === "ERROR" ? `agy turn failed (${r.finished_reason ?? "error"})` : undefined);
}

/** Every reply and error in a whole stream, for callers that read the output after the process exits. */
export function agyMessages(raw: string): string {
  const results: string[] = [];
  let deltas = "";
  const errors: string[] = [];
  for (const line of raw.split("\n")) {
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    const d = agyTextDelta(e);
    if (d !== undefined) deltas += d;
    const text = agyResult(e);
    if (text) results.push(text);
    const err = agyError(e);
    if (err) errors.push(`ERROR: ${err}`);
  }
  const text = results.length ? results.join("\n\n") : deltas;
  return [...(text ? [text] : []), ...errors].join("\n\n");
}
