// Which model a member runs on and how hard it thinks: the choices the app offers, and what is accepted from it.
// Pure, so the Worker's tools and the daemon check the same thing.

/** Claude Code's model aliases: each is the newest of its family, so a choice does not go stale. */
export const CLAUDE_MODELS = ["fable", "opus", "sonnet", "haiku"];
/** The agent CLIs: Claude Code, Codex, and Antigravity (`agy`), which only runs where the owner chose it. */
export const AGENT_CLIS = ["claude", "codex", "agy"];
/** `claude --effort`, Codex's `model_reasoning_effort` and `agy --effort`, lowest first. */
export const EFFORTS: Record<string, string[]> = {
  claude: ["low", "medium", "high", "xhigh", "max"],
  codex: ["minimal", "low", "medium", "high", "xhigh", "max"],
  agy: ["low", "medium", "high", "xhigh", "max"], // a model offers some of them (`agy models`)
};

/** A model id as a CLI takes it. It becomes a command-line argument, so nothing a shell could read passes. */
export const validModel = (m: unknown): m is string => typeof m === "string" && m.length <= 100 && /^[A-Za-z0-9][\w.:/@-]*(\[\w+\])?$/.test(m);
export const validEffort = (cli: string, e: unknown): e is string => typeof e === "string" && (EFFORTS[cli] ?? []).includes(e);
/** Whether a model named without its CLI is one Claude Code runs. */
export const claudeModel = (m: string): boolean => CLAUDE_MODELS.includes(m) || /claude/i.test(m);

export type RunWith = { model?: string; effort?: string };
/** The chat assistant also picks its CLI; none = Claude. */
export type AssistantWith = RunWith & { cli?: string };

/** One CLI's choice as the app saves it; "" goes back to the default. Anything else is left out. */
export function runWithPatch(cli: string, v: unknown): RunWith {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { ...(x.model === "" || validModel(x.model) ? { model: x.model as string } : {}), ...(x.effort === "" || validEffort(cli, x.effort) ? { effort: x.effort as string } : {}) };
}

/** The assistant's choice as the app saves it. Its model and thinking level belong to one CLI, so a switch to another one
 *  (`was`: the one saved so far) drops both unless the same save names new ones. An app from before the choice names a
 *  model alone, and means the CLI that runs it. */
export function assistantPatch(v: unknown, was?: unknown): AssistantWith {
  const named = (x: unknown) => { const c = (x as AssistantWith | undefined)?.cli; return AGENT_CLIS.includes(c as string) ? c : undefined; };
  const old = named(was) ?? "claude", model = runWithPatch("", v).model, cli = named(v) ?? cliOf(model) ?? old;
  return { ...(named(v) || cli !== old ? { cli } : {}), ...(cli !== old ? { model: "", effort: "" } : {}), ...runWithPatch(cli, v) };
}

/** What the owner picks for one message or task: who does it, with which model and how hard it thinks, where. */
export type Ask = { agent?: string; model?: string; effort?: string; repo?: string; host?: string };
/** The valid parts of an `Ask` from outside; undefined when nothing is chosen. */
export function askOf(v: unknown): Ask | undefined {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>, s = (k: string) => (typeof x[k] === "string" ? (x[k] as string).trim() : "");
  const out: Ask = {};
  if (/^[\w-]{1,40}$/.test(s("agent"))) out.agent = s("agent");
  if (validModel(s("model"))) out.model = s("model");
  if (Object.values(EFFORTS).flat().includes(s("effort"))) out.effort = s("effort");
  if (/^[\w.-]{1,60}\/[\w.-]{1,100}$/.test(s("repo"))) out.repo = s("repo");
  if (/^[\w.-]{1,64}$/.test(s("host"))) out.host = s("host");
  return Object.keys(out).length ? out : undefined;
}
/** A chosen model decides the CLI too: "opus" for a member that starts with Codex would otherwise never be used.
 *  Antigravity also lists models of other makers; by name alone only Google's are taken for its own. */
export const cliOf = (model?: string) => (model ? (claudeModel(model) ? "claude" : /^gemini\b/i.test(model) ? "agy" : "codex") : undefined);
