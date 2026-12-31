// When a routine runs, as text: "15m", "2h", "1d", "hourly", "daily 09:00", "weekdays 09:00", "weekly MON 09:00". Pure: the
// daemon runs by it and the app edits it.

export const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

/** Interval schedules in minutes; undefined for clock schedules. */
export function intervalMinutes(every: string): number | undefined {
  const s = every.trim();
  if (s === "hourly") return 60;
  const m = s.match(/^(\d+)(m|h|d)$/);
  return m ? parseInt(m[1]!) * { m: 1, h: 60, d: 1440 }[m[2] as "m" | "h" | "d"] : undefined;
}

export const validClock = (t: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t);

/** True when the scheduler understands the schedule. An unknown one (say "1hr") is never due, so the routine would stop
 *  silently; the scheduler reports it instead. "1h" and "1d" were set from settings on 2026-11-10 and were read
 *  as clock times, which stopped issue-triage, triage-inbound and focus-check for over two weeks. */
export function validEvery(every: string | undefined): boolean {
  if (!every) return false;
  if (intervalMinutes(every) !== undefined) return true;
  const parts = every.trim().split(/\s+/), clock = validClock(parts.at(-1)!);
  if (parts.length === 2) return clock && (parts[0] === "daily" || parts[0] === "weekdays");
  if (parts.length === 3) return clock && parts[0] === "weekly" && /^(SUN|MON|TUE|WED|THU|FRI|SAT)/i.test(parts[1]!);
  return false;
}

/** A schedule in the parts the editor shows: every so often, or on some days at a time. */
export type Schedule = { kind: "interval"; every: string } | { kind: "daily" | "weekdays"; at: string } | { kind: "weekly"; day: string; at: string };
export function parseEvery(every: string): Schedule {
  const parts = every.trim().split(/\s+/);
  if (parts[0] === "daily" || parts[0] === "weekdays") return { kind: parts[0], at: parts[1] ?? "09:00" };
  if (parts[0] === "weekly") return { kind: "weekly", day: (parts[1] ?? "MON").toUpperCase().slice(0, 3), at: parts[2] ?? "09:00" };
  return { kind: "interval", every: every.trim() === "hourly" ? "1h" : every.trim() };
}
export const formatEvery = (s: Schedule): string => (s.kind === "interval" ? s.every : s.kind === "weekly" ? `weekly ${s.day} ${s.at}` : `${s.kind} ${s.at}`);
