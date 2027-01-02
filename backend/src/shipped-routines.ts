// Which routines are still the ones Zeno ships (autonomy.ts needsApproval).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { intervalMinutes, validEvery } from "../../src/state/schedule";
import { BUILTIN_ROUTINES } from "./builtin-routines";

/** What may differ from the routine Zeno ships without making it another one: whether and when it runs, and what it is called. */
const FREE = new Set(["enabled", "every", "title", "desc"]);
const DAY = 24 * 60;
/** Every routine that comes with Zeno: the built-in ones, and those a new install gets in its config.toml. */
let shipped: Record<string, unknown>[] | undefined;
function shippedRoutines(): Record<string, unknown>[] {
  if (shipped) return shipped;
  const f = resolve(import.meta.dir, "../templates/config.toml");
  const own = existsSync(f) ? (Bun.TOML.parse(readFileSync(f, "utf8")) as { routine?: Record<string, unknown>[] }).routine ?? [] : [];
  return (shipped = [...BUILTIN_ROUTINES, ...own]);
}
/** True when this is a routine as Zeno ships it, doing the same by the same member with nothing added, at most once a day. The
 *  name alone proves nothing: a member can edit config.toml. The texts are those of 1.0.0 and 1.0.1 too; when one is changed here,
 *  installs that have the one before are asked about it again unless that is accepted as well. */
export function isShipped(r: Record<string, unknown>): boolean {
  const ship = shippedRoutines().find((s) => s.name === r.name), every = String(r.every ?? "");
  return !!ship && validEvery(every) && (intervalMinutes(every) ?? DAY) >= DAY && [...new Set([...Object.keys(ship), ...Object.keys(r)])].every((k) => FREE.has(k) || Bun.deepEquals(ship[k], r[k], true));
}
