// How much of an AI subscription is used, and when it starts over. Pure: the daemon (backend/src/quota.ts) writes these, the app shows them.

/** One limit of a subscription: a rolling window of `mins`, for the whole account or for one model alone. */
export type QuotaWindow = { mins: number; model?: string;
  /** Used so far, in whole percent. */
  used: number;
  /** When it starts over (ISO). */
  resets?: string };

const DAY = 24 * 60;
/** "5-hour limit", "Weekly limit", "Weekly limit, Opus". */
export function quotaName(w: Pick<QuotaWindow, "mins" | "model">, zh: boolean): string {
  const days = Math.round(w.mins / DAY), hours = Math.max(1, Math.round(w.mins / 60));
  const span = w.mins < DAY ? (zh ? `${hours} 小时额度` : `${hours}-hour limit`)
    : days === 1 ? (zh ? "每日额度" : "Daily limit")
    : days === 7 ? (zh ? "每周额度" : "Weekly limit")
    : days >= 28 && days <= 31 ? (zh ? "每月额度" : "Monthly limit")
    : zh ? `${days} 天额度` : `${days}-day limit`;
  return w.model ? `${span}${zh ? "，" : ", "}${w.model}` : span;
}

/** What still holds at `now`: a window that has started over since it was read says nothing any more. */
export const quotaNow = (ws: readonly QuotaWindow[] | undefined, now = Date.now()): QuotaWindow[] =>
  (ws ?? []).filter((w) => !w.resets || !(Date.parse(w.resets) <= now));

/** One account as several computers read it. Within a window usage only grows, so the latest window's highest number is the newest. */
export function mergeQuota(lists: readonly (readonly QuotaWindow[] | undefined)[], now = Date.now()): QuotaWindow[] {
  const at = (w: QuotaWindow) => (w.resets ? Date.parse(w.resets) : 0);
  const out = new Map<string, QuotaWindow>();
  for (const w of lists.flatMap((l) => quotaNow(l, now))) {
    const k = `${w.mins} ${w.model ?? ""}`, had = out.get(k);
    // the same reset can be read a few seconds apart
    if (!had || at(w) - at(had) > 60_000 || (Math.abs(at(w) - at(had)) <= 60_000 && w.used > had.used)) out.set(k, w);
  }
  return [...out.values()].sort((a, b) => a.mins - b.mins || (a.model ?? "").localeCompare(b.model ?? ""));
}
