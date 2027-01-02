/** The owner's latest answer to a card ("D-0116 A" → "A"), or null while unanswered. */
export function answerOf(events: { kind: string; text: string; ref?: string }[], ref: string): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind !== "owner") continue;
    const m = e.text.match(/^\s*([DLP]-[A-Z]?\d{4})\s+(.+)$/s);
    if (m && m[1] === ref) return m[2].trim();
    if (!m && e.ref === ref) return e.text.trim();
  }
  return null;
}

/** The lines an answer to a proposals card (P-0001) of `lines` items takes: their numbers, all, or none (an empty set). The pick stands
 *  alone or before a colon and the owner's words ("1,3: skip the rest"). Anything else is words (undefined): "all but 2" is not all, and
 *  a number that is on no line takes nothing. */
export function picksOf(answer: string, lines: number): Set<number> | undefined {
  const m = answer.trim().match(/^(?:(all|none)[\s.。!！]*|(\d[\d\s,，]*))(?:$|[:：])/i);
  if (!m) return undefined;
  if (m[1]) return new Set(m[1].toLowerCase() === "all" ? Array.from({ length: lines }, (_, i) => i + 1) : []);
  const on = m[2].split(/[\s,，]+/).map(Number).filter((n) => n >= 1 && n <= lines);
  return on.length ? new Set(on) : undefined;
}

/** Whether what the owner wrote to a proposals card is a pick and nothing else. Words, also after a pick, go to the chat assistant, which
 *  makes a pick of them or leaves the card open. `lines`: how many items the card has, where that is known. */
export const isPick = (answer: string, lines = 99): boolean => !/[:：]/.test(answer) && !!picksOf(answer, lines);
