// When each routine ran last and runs next, for the app (server.ts settingsView). The scheduler (cli.ts runRoutines) keeps the
// times in one file on its own computer; the next run is asked of the function it goes by.
import { existsSync, readFileSync } from "node:fs";
import { nextRun, type RoutineSkip } from "../../src/state/schedule";
import { type Cfg, P } from "./core";

export const ROUTINE_STATE = P("logs", "routine-state.json");
export const routineState = (): Record<string, string> => (existsSync(ROUTINE_STATE) ? JSON.parse(readFileSync(ROUTINE_STATE, "utf8")) : {});

/** Which computer starts it: "primary", "each", or one by name. */
export const schedulerOf = (r: { scheduler?: string; kind?: string }): string => r.scheduler ?? (r.kind === "learn" ? "each" : "primary");

/** Notes that a routine's time came, and why nothing was started, if so. */
export function tookTurn(state: Record<string, string>, name: string, skipped?: RoutineSkip) {
  state[name] = new Date().toISOString();
  if (skipped) state[`${name}#skipped`] = skipped; else delete state[`${name}#skipped`];
}

/** `host` is the primary, which reports this. Nothing for a routine another computer keeps the times of. */
export function routineTimes(cfg: Cfg, host: string, r: any, state: Record<string, string>, t = new Date()): { last?: string; next?: string; skipped?: string } {
  const by = schedulerOf(r), last = state[r.name], skipped = last && state[`${r.name}#skipped`];
  if (by !== "primary" && by !== "each" && by !== host) return {};
  const waits = r.enabled === false || (r.only_if === "discord" && cfg.discord?.enabled !== true);
  const next = waits ? undefined : nextRun(String(r.every ?? ""), last, t);
  return { ...(last ? { last } : {}), ...(skipped ? { skipped } : {}), ...(next ? { next: next.toISOString() } : {}) };
}
