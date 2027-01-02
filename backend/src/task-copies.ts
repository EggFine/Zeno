// A task lies in one folder. Two computers may move it at the same moment (one starts it while the other cancels it), or one moves
// it while the other writes on it. The Worker takes the first; the second learns of it with its next pull (sync.ts), and before its
// own version goes up the two are made one here. So the cloud never holds a task twice, and every computer gets the same one.
import { parseDoc } from "../cloud/src/tools";

export type Copy = { dir: string; text: string };
/** In the order a task goes through them: of two places it was moved to, the later one counts. */
export const TASK_DIRS = ["proposed", "inbox", "active", "waiting", "blocked", "failed", "done", "rejected"];
/** What the owner sets on a task that stays where it is (brain.ts, cli.ts closeTask). */
const SET = ["priority", "agent", "host", "requires", "soft_pins", "ask_model", "ask_effort", "cli", "stop"];
const WORDS = /^## Owner (follow-up|correction to )/m, CORRECTION = /^## Owner correction to /m; // brain.ts addFollowUp, decisions.ts amendDecision
const OVER = ["failed", "done", "rejected"];

export const docText = (meta: Record<string, string | undefined>, body: string) =>
  `---\n${Object.entries(meta).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${String(v).replace(/\n/g, " ")}`).join("\n")}\n---\n${body.trimEnd()}\n`;
/** Everything that writes on a task adds a section at its end. */
const sections = (body: string) => body.split(/\n(?=## )/).slice(1).map((s) => s.trim());
/** What tells a section from others: of the owner's words the heading and the words, as a line for the agent may follow them. */
const mark = (section: string) => section.match(/^## Owner follow-up[^\n]*(?:\n>[^\n]*)+/)?.[0] ?? section;
const ends = (stop: string | undefined) => stop === "cancel" || stop === "finish"; // cli.ts closes it, with its cards and sub-tasks

/** `base`: the version both started from, `theirs`: what the Worker has now, `ours`: what this computer made of it meanwhile.
 *  Returns `theirs` itself when nothing of ours is left to say, and undefined when the two are not the same task. */
export function joinCopies(base: Copy | undefined, ours: Copy, theirs: Copy): Copy | undefined {
  const b = base && { dir: base.dir, ...parseDoc(base.text) }, o = { dir: ours.dir, ...parseDoc(ours.text) }, t = { dir: theirs.dir, ...parseDoc(theirs.text) };
  if (!t.meta.id || o.meta.id !== t.meta.id || o.meta.created !== t.meta.created) return undefined; // not a task, or two that got the same number
  const stayed = (c: typeof o) => c.dir === b?.dir && c.meta.started === b.meta.started && c.meta.cancelled === b.meta.cancelled; // only written on
  const added = (c: typeof o) => sections(c.body).filter((s) => !b?.body.includes(mark(s)));
  // closed or paused here before the other computer's start was known: that one has to stop its run
  const stop = t.dir !== "active" || stayed(t) ? undefined : o.dir === "rejected" && o.meta.cancelled ? "cancel"
    : o.dir === "done" && added(o).some((s) => s.startsWith("## Done ")) ? "finish" : o.dir === "waiting" && o.meta.paused ? "pause" : undefined;
  // a start counts only once the Worker has it, so one that comes second is none
  const mine = !stop && o.dir !== t.dir && o.dir !== "active" && (stayed(t) || (!stayed(o) && TASK_DIRS.indexOf(o.dir) > TASK_DIRS.indexOf(t.dir)));
  const [keep, other] = mine ? [o, t] : [t, o];
  const more = added(other).filter((s) => !keep.body.includes(mark(s)) && !(stop && /^## (Cancelled|Done) /.test(s)));
  const meta: Record<string, string | undefined> = { ...keep.meta };
  let { dir } = keep, body = [keep.body.trimEnd(), ...more].join("\n\n");
  if (b && stayed(other) && !OVER.includes(dir)) for (const k of SET) if (other.meta[k] !== b.meta[k] && keep.meta[k] === b.meta[k]) meta[k] = other.meta[k];
  const ended = ends(other.meta.stop); // the owner has closed it, whatever else was asked of the run
  if (stop || (ended && other.meta.stop !== b?.meta.stop && !OVER.includes(dir))) meta.stop = stop ?? other.meta.stop;
  if (more.some((s) => CORRECTION.test(s))) meta.gate_override = undefined; // they changed an answer: its approval is gone
  if (dir === "waiting" && meta.stop === "pause") Object.assign(meta, { paused: new Date().toISOString(), paused_from: "waiting" });
  if (dir !== "active" && !ends(meta.stop) && !(dir === "inbox" && meta.stop === "pause")) meta.stop = undefined; // nothing runs there
  // the owner's words to a task that has ended or sleeps meanwhile: act on them now, as if they had come just after
  if (!ended && !ends(meta.stop) && more.some((s) => WORDS.test(s)) && (dir === "done" || dir === "failed" || (dir === "waiting" && !meta.children && !meta.paused))) {
    dir = "inbox";
    for (const k of ["claimed_by", "status", "finished", "wake_at", "decision", "attempt", "killed_runs", "stalls", "wakes", "run_limits", "stuck_notified", "stop"]) meta[k] = undefined;
    meta.resumed = "yes";
    body += "\n\n## Note\nThe owner wrote this while the run above was ending: handle the whole request including it.";
  }
  const text = docText(meta, body);
  return dir === theirs.dir && text === docText(t.meta, t.body) ? theirs : { dir, text };
}
