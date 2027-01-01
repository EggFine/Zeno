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
/** The chat assistant: the CLIs it answers with, in the order they are tried, and a choice for each of them. `model` and
 *  `effort` beside them are Claude's, from before there were others. */
export type AssistantWith = RunWith & { clis?: string[]; claude?: RunWith; codex?: RunWith; agy?: RunWith };
/** The known agent CLIs in a list, in its order, each once. */
export const cliOrder = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.map((c) => String(c).trim()))].filter((c) => AGENT_CLIS.includes(c)) : [];

/** One CLI's choice as the app saves it; "" goes back to the default. Anything else is left out. */
export function runWithPatch(cli: string, v: unknown): RunWith {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { ...(x.model === "" || validModel(x.model) ? { model: x.model as string } : {}), ...(x.effort === "" || validEffort(cli, x.effort) ? { effort: x.effort as string } : {}) };
}

/** The assistant's choices as the app saves them. An app from before the others names a model alone, and means Claude's;
 *  Claude's is saved there as well, or that app would go on showing the one before it. */
export function assistantPatch(v: unknown): AssistantWith {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>, out: Record<string, unknown> = {};
  if (Array.isArray(x.clis)) out.clis = cliOrder(x.clis);
  for (const cli of AGENT_CLIS) if (x[cli] !== undefined) out[cli] = runWithPatch(cli, x[cli]);
  const alone = runWithPatch("claude", x);
  if (Object.keys(alone).length) out.claude = { ...alone, ...(out.claude as RunWith | undefined) };
  return { ...(out.claude as RunWith | undefined), ...out };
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
