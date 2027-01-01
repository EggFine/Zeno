// Searching what was said, shared by the Worker, the local server and the demo. It walks back from the newest message, a
// bounded step per request, so that a search never reads the whole history at once: rows read are billed (AGENTS.md).

/** Messages looked at, and found, per request at most. */
export const SEARCH_ROWS = 1000, SEARCH_HITS = 30;

type Said = { id: string; ts: string; from: string; kind: string; text: string; quiet?: boolean; attachments?: string[] };

/** What is looked for: words in any order and case, all of which a message must have. */
export const searchWords = (q: string): string[] => [...new Set(q.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 8);

/** Whether a message has every word, in its text or the names of its files. Lines kept out of the chat do not count. */
export function says(e: Said, words: string[]): boolean {
  if (e.kind === "login" || e.quiet || !words.length) return false;
  const text = `${e.text ?? ""}\n${(e.attachments ?? []).map((a) => a.split("/").pop()).join("\n")}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

/** One step back through the history. `rows` come newest first, each with its place in it (`at`).
 *  `next` is where the following step goes on, null at the beginning of the history; `back` is how far this one looked. */
export function searchStep<T extends Said>(rows: Iterable<{ at: string; event: T }>, q: string): { events: T[]; next: string | null; back?: string } {
  const words = searchWords(q), events: T[] = [];
  let seen = 0, back: string | undefined;
  if (!words.length) return { events, next: null };
  for (const { at, event } of rows) {
    seen++;
    back = event.ts;
    if (says(event, words)) events.push(event);
    if (events.length >= SEARCH_HITS || seen >= SEARCH_ROWS) return { events, next: at, back };
  }
  return { events, next: null, back };
}
