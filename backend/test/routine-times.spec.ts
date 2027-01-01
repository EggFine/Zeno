// When a routine runs next and ran last: what the app shows must be what the scheduler does, in any time zone.
import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

mock.module("nsh", () => ({ signal: <T>(v: T) => Object.assign(() => v, { set: (n: T) => { v = n; } }) }));
const core = await import("../src/core");
if (!core.DATA.startsWith(tmpdir())) throw new Error(`refusing to run: DATA=${core.DATA} is not a temp dir`);
const { P } = core;
const { clockIn, due, nextRun, utcOffset, zoneName } = await import("../../src/state/schedule");
const { ROUTINE_STATE, routineState, routineTimes, tookTurn } = await import("../src/routine-times");
const { settingsView } = await import("../src/server");
const app = await import("../../src/state/hub");
const { lang } = await import("../../src/state/i18n");

const TZ = process.env.TZ;
const MIN = 60_000, DAY = 1440 * MIN;
beforeEach(() => { rmSync(core.DATA, { recursive: true, force: true }); mkdirSync(P("logs"), { recursive: true }); mkdirSync(P("agents"), { recursive: true }); lang.set("en"); });
afterAll(() => { if (TZ === undefined) delete process.env.TZ; else process.env.TZ = TZ; lang.set("en"); rmSync(core.DATA, { recursive: true, force: true }); });
/** Bun reads the zone again when it is set. */
const inZone = (tz: string, f: () => void) => { const was = process.env.TZ; process.env.TZ = tz; try { f(); } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; } };

test("the next run is the first time the scheduler finds it due", () => {
  // over both clock changes of New York in 2027 (14 March, 7 November) and a plain week, walked in steps of five minutes
  const every = ["daily 01:00", "daily 02:30", "daily 9:05", "weekdays 23:30", "weekly SUN 09:00", "weekly MON 00:00", "2h", "1d"];
  for (const tz of ["UTC", "Asia/Shanghai", "America/New_York"]) inZone(tz, () => {
    for (const from of ["2027-03-12T18:00:00Z", "2027-11-05T18:00:00Z", "2027-06-02T18:00:00Z"]) for (const e of every) {
      const t = new Date(from), last = t.toISOString(), next = nextRun(e, last, t)!;
      let walk = +t;
      while (!due(e, last, new Date(walk)) && walk < +t + 8 * DAY) walk += 5 * MIN;
      expect([tz, from, e, next.toISOString()]).toEqual([tz, from, e, new Date(walk).toISOString()]);
    }
  });
});

test("a run that was done is not done again because the clocks changed that night", () => inZone("America/New_York", () => {
  const ran = new Date(2027, 10, 6, 9, 0, 30).toISOString(); // Saturday 09:00; on Sunday 7 November the day has 25 hours
  expect(due("daily 09:00", ran, new Date(2027, 10, 7, 0, 5))).toBe(false);
  expect(nextRun("daily 09:00", ran, new Date(2027, 10, 7, 0, 5))).toEqual(new Date(2027, 10, 7, 9, 0));
}));

test("one that is due says since when, and keeps saying it; an unknown or endless schedule has no next run", () => {
  const t = new Date(2027, 0, 4, 10, 0), ago = (d: number, h: number) => new Date(2027, 0, d, h, 0);
  // every snapshot with another time in it is one more row written in the cloud
  for (const later of [t, new Date(+t + 7 * MIN), new Date(+t + 50 * MIN)]) {
    expect(nextRun("15m", undefined, later)).toEqual(new Date(0));
    expect(nextRun("1h", ago(4, 8).toISOString(), later)).toEqual(ago(4, 9));
    expect(nextRun("daily 09:00", ago(2, 9).toISOString(), later)).toEqual(ago(4, 9)); // slept through a day
    expect(nextRun("weekly SUN 21:00", ago(1, 9).toISOString(), later)).toEqual(ago(3, 21));
  }
  expect(nextRun("daily 11:00", undefined, t)).toEqual(new Date(2027, 0, 4, 11, 0));
  for (const e of ["1hr", "", "daily 25:00", "9999999999999d"]) expect(nextRun(e, t.toISOString(), t)).toBeUndefined();
});

test("a switched-off routine has a last run and no next, and one of another computer has neither", () => {
  const t = new Date(2027, 0, 4, 10, 0), last = new Date(2027, 0, 4, 9, 0).toISOString(), state = { a: last, "a#skipped": "nothing-new" };
  const times = (r: object, cfg = {}) => routineTimes(cfg, "studio", { name: "a", every: "daily 09:00", ...r }, state, t);
  const next = new Date(2027, 0, 5, 9, 0).toISOString();
  expect(times({})).toEqual({ last, next, skipped: "nothing-new" });
  expect(times({ enabled: false })).toEqual({ last, skipped: "nothing-new" });
  expect(times({ only_if: "discord" }).next).toBeUndefined();
  expect(times({ only_if: "discord" }, { discord: { enabled: true } }).next).toBe(next);
  expect(times({ scheduler: "laptop" })).toEqual({});
  expect(times({ scheduler: "studio" }).next).toBe(next);
  expect(times({ every: "1hr" })).toEqual({ last, skipped: "nothing-new" });
  expect(routineTimes({}, "studio", { name: "new", every: "1hr" }, state, t)).toEqual({});
});

test("why nothing was started is kept until the next run that starts something", () => {
  const state: Record<string, string> = {};
  tookTurn(state, "a", "nothing-new");
  expect(state["a#skipped"]).toBe("nothing-new");
  tookTurn(state, "a");
  expect(Object.keys(state)).toEqual(["a"]);
});

test("the settings the app gets carry the scheduler's times and the clock they go by", () => {
  writeFileSync(P("config.toml"), `[[routine]]\nname = "watch"\nevery = "1d"\nprompt = "Look."\n`);
  const last = new Date(Date.now() - 60 * MIN).toISOString();
  writeFileSync(ROUTINE_STATE, JSON.stringify({ watch: last }));
  expect(routineState()).toEqual({ watch: last });
  const e = settingsView().effective, r = e.routines.find((x: { name: string }) => x.name === "watch")!;
  expect(r).toMatchObject({ last, next: new Date(Date.parse(last) + DAY).toISOString() });
  expect(e.utc_offset).toBe(utcOffset());
  writeFileSync(ROUTINE_STATE, `{"watch": "20`); // being written
  expect(settingsView().effective.routines.length).toBe(e.routines.length);
  writeFileSync(ROUTINE_STATE, JSON.stringify({ watch: new Date(Date.now() - 3 * DAY).toISOString() })); // overdue: nothing runs it here
  const snapshot = () => JSON.stringify(settingsView().effective.routines), first = snapshot();
  Bun.sleepSync(5);
  expect(snapshot()).toBe(first);
});

test("the app says it by the clock of the device", () => {
  const now = new Date(2027, 0, 1, 12, 0), r = { name: "a", every: "daily 09:00", enabled: true }; // a Friday
  const at = (d: number, h: number) => new Date(2027, 0, 1 + d, h, 0).toISOString();
  const say = (o: object) => app.routineTimes({ ...r, ...o } as never, now).join(" / ");
  expect(say({ last: at(0, 9), next: at(1, 9) })).toBe("Next tomorrow 09:00 / Last today 09:00");
  lang.set("zh");
  expect(say({ last: at(0, 9), next: at(1, 9) })).toBe("下次 明天 09:00 / 上次 今天 09:00");
  expect(say({ last: at(-1, 9), next: at(0, 17), skipped: "nothing-new" })).toBe("下次 今天 17:00 / 上次 昨天 09:00，没有新内容");
  expect(say({ last: at(-4, 9), next: at(3, 9) })).toBe("下次 周一 09:00 / 上次 2026 年 12 月 28 日 09:00");
  expect(say({ next: at(7, 9) })).toBe("下次 1 月 8 日 09:00"); // the same weekday again: with its date
  expect(say({ last: at(-1, 9), next: at(0, 9) })).toBe("到时间了 / 上次 昨天 09:00");
  expect(say({ last: at(-1, 9), next: at(1, 9), enabled: false })).toBe("上次 昨天 09:00");
  expect(say({ last: at(0, 9), skipped: "something-newer" })).toBe("上次 今天 09:00"); // from a later version
  expect(say({})).toBe("");
});

test("a clock schedule names its zone where the device has another", () => {
  lang.set("zh");
  expect(app.scheduleLabel("daily 01:00", 0, 480)).toBe("每天 01:00 UTC");
  expect(app.scheduleLabel("weekly FRI 17:00", -210, 480)).toBe("每周五 17:00 UTC-3:30");
  expect(app.scheduleLabel("daily 01:00", 480, 480)).toBe("每天 01:00");
  expect(app.scheduleLabel("daily 01:00", undefined, 480)).toBe("每天 01:00"); // an older primary does not say
  expect(app.scheduleLabel("2h", 0, 480)).toBe("每 2 小时");
  const here = (s: object, from = 0, to = 480) => app.scheduleHere(s as never, from, to);
  expect(here({ kind: "daily", at: "01:00" })).toBe("按 UTC 算，也就是你这里的 09:00");
  expect(here({ kind: "weekly", day: "MON", at: "23:00" })).toBe("按 UTC 算，也就是你这里的周二 07:00");
  expect(here({ kind: "weekly", day: "MON", at: "1:30" }, 0, -300)).toBe("按 UTC 算，也就是你这里的周日 20:30");
  expect(here({ kind: "weekdays", at: "23:00" })).toBe("按 UTC 算，也就是你这里后一天的 07:00");
  for (const s of [{ kind: "interval", every: "1h" }, { kind: "daily", at: "9" }]) expect(here(s)).toBe("");
  expect(here({ kind: "daily", at: "01:00" }, 480)).toBe("");
  lang.set("en");
  expect(here({ kind: "weekly", day: "MON", at: "23:00" })).toBe("By UTC, so Tue 07:00 on this device");
  expect(here({ kind: "weekdays", at: "23:00" })).toBe("By UTC, so 07:00 the day after on this device");
  expect([0, 480, 330, -300].map(zoneName)).toEqual(["UTC", "UTC+8", "UTC+5:30", "UTC-5"]);
  expect(clockIn("00:15", 0, -30)).toEqual({ at: "23:45", days: -1 });
});

test("a schedule just changed or switched shows no next run of the old one", () => {
  const next = new Date().toISOString(), view = (saved: object) => ({ current: { routines: saved }, options: {},
    effective: { agents: [], autonomy: "onboarding", max_parallel: 2, routines: [{ name: "a", every: "daily 09:00", enabled: true, next, last: next }] } }) as never;
  const shown = (saved: object) => app.settingsShown(view(saved)).effective.routines[0]!;
  expect(shown({ a: { every: "1h" } })).toMatchObject({ every: "1h", next: undefined, last: next });
  expect(shown({ a: { enabled: false } }).next).toBeUndefined();
  expect(shown({ a: { enabled: true, every: "daily 09:00", title: "A" } }).next).toBe(next);
});
