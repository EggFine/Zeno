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

/** The pick an answer to a proposals card begins with: its numbers, all or none, as people write them. The Chinese words only alone: what
 *  follows them may turn them round ("不要：2" is all but 2). */
export const PICK = /^\s*(?:(?:(all)|none)(?:\s+of\s+(?:them|these|the above))?(?:[\s,，]*(?:please|thanks|thank you|for now))?[\s.。!！]*(?:$|[:：])|(?:(全部|都要)|全不要|都不要|不要)[\s.。!！]*$|(\d[\d\s,，、和]*)[.。]?\s*(?:$|[:：]))/i;

/** The lines an answer to a proposals card (P-0001) of `lines` items takes: their numbers, all, or none (an empty set). The pick stands
 *  alone or before a colon and the owner's words ("1,3: skip the rest"). Anything else is words (undefined): "all but 2" is not all, and
 *  a number that is on no line takes nothing. */
export function picksOf(answer: string, lines: number): Set<number> | undefined {
  const m = answer.match(PICK);
  if (!m) return undefined;
  if (!m[3]) return new Set(m[1] || m[2] ? Array.from({ length: lines }, (_, i) => i + 1) : []);
  const on = m[3].split(/[\s,，、和]+/).map(Number).filter((n) => n >= 1 && n <= lines);
  return on.length ? new Set(on) : undefined;
}

/** Whether what the owner wrote to a proposals card is a pick and nothing else. Words, also after a pick, go to the chat assistant, which
 *  makes a pick of them or leaves the card open. `lines`: how many items the card has, where that is known. */
export const isPick = (answer: string, lines = 99): boolean => !/[:：]/.test(answer) && !!picksOf(answer, lines);

/** The runs of code characters in a reply to a sign-in: of a link the value of its `code=`, and no label ("code=…"). */
const codeRuns = (reply: string) => (reply
  .replace(/\b[a-z][a-z\d+.-]*:\/\/\S+/gi, (link) => { const v = link.match(/[?&#]code=([\w/+=.~%-]+)/)?.[1] ?? ""; try { return ` ${decodeURIComponent(v)} `; } catch { return ` ${v} `; } })
  .replace(/&\w+=\S*/g, " ").match(/[\w#/+=.~%-]+/g) ?? [])
  .map((p) => p.replace(/^(?:[a-z_]*code)?=+|\.+$/gi, "")).filter((p) => /\w/.test(p) && !/^[A-Z]-[A-Z]?\d+$/.test(p));
/** A name, not a code: a model, a repository or a branch ("some-model-4-5", "Team/web-app-v2"). */
const named = (p: string) => p.split(/[-/._]/).every((x) => /^(?:(?:[A-Z]?[a-z]+)+|[A-Z]+|v?\d+)?$/.test(x));
const plain = (p: string) => /^(?:[a-z]+(?:-[a-z]+)*|[A-Z][a-z]*|[A-Z]+)$/.test(p);

/** What a reply to an AI account's sign-in (L-0001) asks for: the pasted code, or that it is done or cancelled, said as such. Anything else
 *  is words (undefined), a question or a remark: the sign-in goes on. A code may have a label or be in a link; within a sentence only a long
 *  one that is no name counts, and only when nothing else there looks like a part of one. */
export function loginReply(reply: string): { code: string } | "done" | "cancel" | undefined {
  const t = reply.trim(), bare = t.replace(/[\s.。!！]+$/, "").replace(/[\s,，]+(?:thanks|thank you|please|谢谢)$/i, "");
  if (/^(?:(?:it['’]?s |i['’]?m |all )?done|(?:i['’]?m |i )?(?:signed|logged) in|好了|登录好了|登好了|已登录|已经登录了?|登录了|登录成功了?|登录完成了?|完成了?|已完成|搞定了?)$/i.test(bare)) return "done";
  if (/^(?:cancel(?: it| (?:(?:the|this) )?(?:login|sign-?in))?|skip|skip it|never ?mind|ignore|取消|取消登录|忽略|跳过|算了|不用了|不登录了?)$/i.test(bare)) return "cancel";
  const odd = codeRuns(t).filter((p) => !plain(p)), code = odd[0] ?? "";
  if (odd.length !== 1 || code.length < 6 || !/[\d#]/.test(code) || /^[~/.]|\.[a-z]{2,5}$/i.test(code)) return undefined; // a path is none
  const around = t.replace(code, "").replace(/授权码|验证码|[是为]|\b(?:code|is)\b/gi, "");
  return (code.length >= 20 && !named(code)) || /:\/\//.test(t) || !/[\p{L}\p{N}?？]/u.test(around) ? { code } : undefined;
}

/** Whether a reply to a sign-in may hold a code that `loginReply` cannot tell for sure (broken by a space, two of them): it is shown to no
 *  AI and kept in no journal. */
export function maybeCode(reply: string): boolean {
  const runs = codeRuns(reply);
  return /[\w#/+=.~%-]{20}/.test(reply) || (!runs.some(plain) && runs.join("").length >= 20);
}
