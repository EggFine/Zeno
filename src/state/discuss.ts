// Discussing a task where it is: what still waits for an answer, and the step an answer proposes (backend/src/discuss.ts).
import { isAck } from "./ack";
import type { HubEvent } from "./hub";

/** An answer that has not come by then is not shown as coming any more. */
export const ANSWER_MS = 5 * 60_000;

const said = (events: HubEvent[], ref?: string) => events.filter((e) => !ref || e.ref === ref);

/** After a day a message without an answer is history. */
const STALE_MS = 24 * 3600_000;

const CARD = /^\s*[DLP]-[A-Z]?\d{4}\b/;

const asked = (e: HubEvent) => e.from === "owner" && !!e.thread && !CARD.test(e.text) && // a card's answer gets none
  !e.id.startsWith("talk:"); // from the task's file (hub.ts), which keeps a question only with its answer
/** An answer names the message it is for, wherever it is shown: an order in the general discussion is answered with the task made
 *  from it. One from an older hub only comes after it, in the same conversation. */
const answers = (x: HubEvent, e: HubEvent) => !x.failed && x.re === e.id;
const follows = (x: HubEvent, e: HubEvent) => x.from !== "owner" && !x.re && x.ts > e.ts;

/** The cloud's line for a message that came while every machine was offline names that message. It holds until a machine was there
 *  again after it: `online` would not do, as no one tells the app when the cloud gives a machine up. */
const holds = (x: HubEvent, e: HubEvent, seen = 0) => x.ref === e.id && seen <= Date.parse(x.ts);

/** The owner's newest message in a task's (or PR's) conversation that is still being answered. `feed`: everything said anywhere,
 *  `seen`: when the cloud last heard from a machine. */
export function awaitingAnswer(events: HubEvent[], now: number, ref?: string, feed = events, seen?: number): HubEvent | undefined {
  const all = said(events, ref);
  return all.findLast((e) => asked(e) && now - Date.parse(e.ts) < ANSWER_MS && !all.some((x) => follows(x, e)) &&
    !feed.some((x) => x.re === e.id || holds(x, e, seen))); // answered, could not be handled, or held until a machine is back
}

/** The owner's last message there when nothing came of it yet: the hub could not handle it (`told` says so), no machine is there to
 *  do it (`held` says so), or simply no answer so far. That last one is only the app's guess: it may still be in the queue. */
export function unanswered(events: HubEvent[], now: number, ref?: string, feed = events, seen?: number): { event: HubEvent; told?: HubEvent; held?: HubEvent } | undefined {
  const all = said(events, ref), event = all.findLast(asked), age = event ? now - Date.parse(event.ts) : 0;
  if (!event || event.id.startsWith("local") || age >= STALE_MS || feed.some((x) => answers(x, event))) return undefined;
  const told = feed.find((x) => x.re === event.id), held = feed.find((x) => holds(x, event, seen));
  if (told) return { event, told };
  if (all.some((x) => follows(x, event))) return undefined;
  return held ? { event, held } : age >= ANSWER_MS ? { event } : undefined;
}

/** The owner's message that the main chat (or a channel) still owes an answer: the newest one, or the one a discussion is being
 *  thought about for. `view`: what is said there, with what is on its way; `feed`, `seen`: as above. A card's answer and a bare "ok"
 *  get none, and nothing is worked on while no machine is there. */
export function awaitingReply(view: HubEvent[], now: number, feed = view, seen?: number): HubEvent | undefined {
  const mark = settleThinking(view, now).findLast((e) => e.thinking);
  if (mark) return view.find((e) => e.id === mark.re) ?? mark;
  return view.findLast((e) => e.from === "owner" && !e.thread && !CARD.test(e.text) && !CARD.test(e.ref ?? "") && (!isAck(e.text) || !!e.attachments?.length) &&
    now - Date.parse(e.ts) < ANSWER_MS && !feed.some((x) => x.re === e.id || holds(x, e, seen)) &&
    // an older hub does not say which message it answers, and no hub does for a card answered in words: what the assistant says next
    !view.some((x) => !x.re && x.ts > e.ts && /^hub/.test(x.from) && (!!x.assistant || CARD.test(x.ref ?? ""))));
}

/** The answer whose proposed step can still be taken: the newest one, until the owner says something else. A line of the main chat
 *  that only names the task is none of its answers. */
export function openProposal(events: HubEvent[], ref?: string): HubEvent | undefined {
  const last = said(events, ref).filter((e) => !e.thinking && (e.from === "owner" || !!e.proposal || (!!e.re && (!!e.thread || e.kind !== "system")))).at(-1);
  return last?.proposal ? last : undefined;
}

/** The main chat without the "thinking" marks that were answered or ran out. What was said before the mark is not its answer: the
 *  assistant may say a word and then begin a discussion. */
export function settleThinking(events: HubEvent[], now: number): HubEvent[] {
  if (!events.some((e) => e.thinking)) return events;
  return events.filter((e) => !e.thinking || (now - Date.parse(e.ts) < ANSWER_MS && !events.some((x) => !x.thinking && x.re === e.re && x.ts >= e.ts)));
}
