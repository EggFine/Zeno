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

/** Whether the scheduler starts a routine now, by the clock of the computer this runs on.
 *  every: "15m" | "2h" | "1d" | "hourly" | "daily HH:MM" | "weekdays HH:MM" | "weekly MON HH:MM" */
export function due(every: string, last: string | undefined, t = new Date()): boolean {
  const lastT = last ? new Date(last) : null;
  const mins = intervalMinutes(every);
  if (mins !== undefined) return !lastT || +t - +lastT >= mins * 60_000;
  if (!validEvery(every)) return false;
  const target = lastSlot(every, t);
  if (!lastT) return +t - +target < 60 * 60_000; // first run ever: only fire near the scheduled time
  return lastT < target;
}
/** The latest time at or before t that a clock schedule names. */
function lastSlot(every: string, t: Date): Date {
  const parts = every.trim().split(/\s+/);
  const [h, m] = parts.at(-1)!.split(":").map(Number) as [number, number];
  // Most recent slot at or before t, stepping back over days the schedule excludes.
  // A machine asleep at 19:00 used to skip that day's routine entirely: `target` was
  // allowed to move forward with the clock, so the next tick (say 03:00) saw today's
  // 19:00 still in the future and returned false for the whole day. Catch up instead.
  let target = new Date(t); target.setHours(h, m, 0, 0);
  // by the calendar, not by 24 hours: the day the clocks change has 23 or 25, which made a run that was done look missed
  const dayBefore = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, h, m);
  if (t < target) target = dayBefore(target);
  const onSchedule = (d: Date) => {
    if (parts[0] === "weekdays") return d.getDay() !== 0 && d.getDay() !== 6;
    if (parts[0] === "weekly") return ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][d.getDay()] === parts[1]!.toUpperCase().slice(0, 3);
    return true;
  };
  for (let i = 0; i < 7 && !onSchedule(target); i++) target = dayBefore(target);
  return target;
}

/** When `due` says yes next. Asked of `due`, so what the app shows is what the scheduler does. When it is due already, since when:
 *  the same answer until it runs, or every snapshot of the settings would differ and be written again. */
export function nextRun(every: string, last: string | undefined, t = new Date()): Date | undefined {
  if (!validEvery(every)) return;
  const mins = intervalMinutes(every);
  if (mins !== undefined) { const at = new Date(last ? Date.parse(last) + mins * 60_000 : 0); return Number.isNaN(+at) ? undefined : at; }
  if (due(every, last, t)) return lastSlot(every, t);
  const [h, m] = every.trim().split(/\s+/).at(-1)!.split(":").map(Number) as [number, number];
  for (let i = 0; i < 8; i++) {
    const at = new Date(t.getFullYear(), t.getMonth(), t.getDate() + i, h, m);
    if (at > t && due(every, last, at)) return at;
  }
}

/** Minutes a computer's clock is ahead of UTC now. */
export const utcOffset = (t = new Date()): number => 0 - t.getTimezoneOffset();
/** "UTC", "UTC+8", "UTC-3:30". */
export const zoneName = (offset: number): string => {
  const a = Math.abs(offset), m = a % 60;
  return offset ? `UTC${offset > 0 ? "+" : "-"}${Math.floor(a / 60)}${m ? `:${String(m).padStart(2, "0")}` : ""}` : "UTC";
};
/** A clock time of one place as another reads it, and how many days later (1) or earlier (-1) it is there. */
export function clockIn(at: string, from: number, to: number): { at: string; days: number } {
  const [h, m] = at.split(":").map(Number) as [number, number], all = h * 60 + m + to - from, mins = ((all % 1440) + 1440) % 1440;
  return { at: `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`, days: Math.floor(all / 1440) };
}

/** Why nothing was started when a routine's time came. */
export type RoutineSkip = "nothing-new" | "still-running" | "your-answer" | "no-computer" | "discord-off";
