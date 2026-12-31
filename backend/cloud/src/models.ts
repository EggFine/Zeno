// Which model a member runs on and how hard it thinks: the choices the app offers, and what is accepted from it.
// Pure, so the Worker's tools and the daemon check the same thing.

/** Claude Code's model aliases: each is the newest of its family, so a choice does not go stale. */
export const CLAUDE_MODELS = ["fable", "opus", "sonnet", "haiku"];
/** `claude --effort` and Codex's `model_reasoning_effort`, lowest first. */
export const EFFORTS: Record<string, string[]> = {
  claude: ["low", "medium", "high", "xhigh", "max"],
  codex: ["minimal", "low", "medium", "high", "xhigh", "max"],
};

/** A model id as a CLI takes it. It becomes a command-line argument, so nothing a shell could read passes. */
export const validModel = (m: unknown): m is string => typeof m === "string" && m.length <= 100 && /^[A-Za-z0-9][\w.:/@-]*(\[\w+\])?$/.test(m);
export const validEffort = (cli: string, e: unknown): e is string => typeof e === "string" && (EFFORTS[cli] ?? []).includes(e);
/** Whether a model named without its CLI is one Claude Code runs. */
export const claudeModel = (m: string): boolean => CLAUDE_MODELS.includes(m) || /claude/i.test(m);

export type RunWith = { model?: string; effort?: string };

/** One CLI's choice as the app saves it; "" goes back to the default. Anything else is left out. */
export function runWithPatch(cli: string, v: unknown): RunWith {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { ...(x.model === "" || validModel(x.model) ? { model: x.model as string } : {}), ...(x.effort === "" || validEffort(cli, x.effort) ? { effort: x.effort as string } : {}) };
}
