// When an account is back, read from the words of Claude Code, Codex, Antigravity and API gateways (account-switch.spec.ts has the
// plain cases). Read wrong, an account is tried every hour for days, or left alone long after its reset.
import { expect, spyOn, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { reportFailure, resetTime, statedReset } from "../src/accounts";
import { HOME_DIR, P } from "../src/core";
import * as notifications from "../src/notify";

const at = (iso: string) => new Date(iso), MIN = 60_000, GRACE = 2 * MIN; // an account is tried two minutes after its reset
/** The reset read from `text` at `now`, without the two minutes. */
const reads = (text: string, now: string) => { const d = statedReset(text, at(now)); return d && new Date(d.getTime() - GRACE).toISOString().slice(0, 16); };
/** Minutes until then. */
const wait = (text: string, now = at("2027-01-01T10:00:00Z")) => { const d = statedReset(text, now); return d && Math.round((d.getTime() - GRACE - now.getTime()) / MIN); };

test("a length of time: the one of the reset, not another number on the way", () => {
  expect(wait("Fixed the typo in 3 files.\nERROR: Individual quota reached. Resets in 2h6m7s.\n")).toBe(126);
  expect(wait("The suite passed in 4m 10s.\nYou've hit your usage limit. Try again in 3 hours 5 minutes.")).toBe(185);
  expect(wait("Built in 2m.\nYour quota will reset after 21h34m18s.")).toBe(21 * 60 + 34);
  expect(wait("You've hit your usage limit. Try again in 2 days 3 hours 14 minutes.")).toBe((2 * 24 + 3) * 60 + 14);
  expect(wait("Quota reached. Resets in 6d 4h.")).toBe((6 * 24 + 4) * 60);
  expect(wait("Resets in 167h12m3s.")).toBe(167 * 60 + 12);
  expect(wait("Rate limit reached. Please try again in 1.5s.")).toBe(0);
  expect(wait("Rate limit reached. Please try again in 6m0s.")).toBe(6);
  // the last one is the one that stopped the run
  expect(wait("Rate limit, try again in 5m.\nUsage limit reached, resets in 4h.")).toBe(240);
  // no reset named at all: only the guess is left
  expect(statedReset("The suite passed in 4m 10s.\nYou've hit your usage limit.")).toBeNull();
  expect(statedReset("Usage limit reached. Try again later.")).toBeNull();
});

test("what the run says of other things is not the account's reset", () => {
  const now = at("2027-01-01T10:00:00Z");
  // no time beside the limit: the guess of an hour
  for (const text of [
    "Renewed the cookie so it resets after 30 days.\nAPI Error: 429 Too Many Requests",
    "The budget resets on Jan 20, 2027.\nCredit balance is too low",
    "You've hit your usage limit.\n[exit 1] hook: cache resets in 30 days",
    "You've hit your usage limit.\nSee the usage page.\nThe cache resets in 30 days.",
  ]) { expect(statedReset(text, now)).toBeNull(); expect(resetTime(text, now).getTime() - now.getTime()).toBe(60 * MIN); }
  expect(reads("You've hit your limit · resets 3pm (UTC)\n[exit 1] hook: cache resets in 30 days", "2027-01-01T10:00:00Z")).toBe("2027-01-01T15:00");
  expect(reads("The cookie resets after 30 days.\nYou've hit your limit · resets 3pm (UTC)\nThe cookie resets after 20 days.", "2027-01-01T10:00:00Z")).toBe("2027-01-01T15:00");
  // the time may stand on the line below, and a program that repeats the refusal may leave it out
  expect(wait("Usage limit reached.\n\nResets in 4h 10m.", now)).toBe(250);
  expect(wait("ERROR: You've hit your usage limit, try again in 3h.\n\n[exit 1] request failed: 429 Too Many Requests", now)).toBe(180);
  // further off than any limit lasts
  for (const far of ["in 99999999 days", "in 90 days", "on Jan 1, 2028", "at 2031-01-01T00:00:00Z"]) expect(statedReset(`Usage limit reached, resets ${far}.`, now)).toBeNull();
  expect(wait("Monthly limit reached, resets in 30 days.", now)).toBe(30 * 24 * 60);
});

test("the time is found above and below what a CLI adds to its refusal, and in its own words on that line", () => {
  const now = at("2027-01-02T10:00:00Z"), HOUR = 60;
  const table: [string, number | null][] = [
    ["Claude usage limit reached. Your limit will reset at 3pm (UTC).\n\n • /upgrade to increase your usage limit.", 5 * HOUR],
    ["You've hit your weekly limit · resets Jan 5, 4pm (UTC)\n/extra-usage to request more credits", 78 * HOUR],
    ["Individual quota reached. Resets in 2h6m7s.\nUpgrade for a higher quota.", 126],
    ["Quota reached.\nResets in 2h.\nUpgrade for a higher quota.", 2 * HOUR],
    ["ERROR: You've hit your usage limit, try again in 3h.\nERROR: turn failed: usage limit", 3 * HOUR],
    ["You've hit your usage limit, try again in 3h.\nVisit the usage page\nto purchase more credits.", 3 * HOUR],
    ["429 rate limit. Quota refreshes in 5h", 5 * HOUR],
    ["Usage limit reached. You can continue in 4h 10m", 250],
    // of two times the one nearest to the end, and none from further up
    ["Rate limit, try again in 5m.\nUsage limit reached, resets in 4h.\nUpgrade for a higher limit.", 4 * HOUR],
    ["The rate limit of the shop resets in 9h.\nI test that now.\nIt works.\nAPI Error: 429 Too Many Requests", null],
    // other things that take their time
    ["Renewed the cookie so it resets after 30 days.\nAPI Error: 429 Too Many Requests", null],
    ["Built in 2m. Usage limit reached.", null],
    ["The suite passed in 4m.\nUsage limit reached.\nThe build ended in 3m.", null],
  ];
  for (const [text, minutes] of table) expect([text, wait(text, now)]).toEqual([text, minutes]);
  const local = statedReset("You've hit your usage limit. Try again at Jan 5th, 2027 9:05 AM.\nVisit https://example.com/usage to purchase more credits.", new Date(2027, 0, 2, 10, 0))!;
  expect([local.getMonth(), local.getDate(), local.getHours(), local.getMinutes()]).toEqual([0, 5, 9, 7]);
});

test("a date: across New Year, with and without the year, a time or a zone", () => {
  // Claude Code names the year only when it is another one
  expect(reads("You've hit your weekly limit · resets Jan 3, 5am (Asia/Shanghai)", "2026-12-30T12:00:00Z")).toBe("2027-01-02T21:00");
  expect(reads("You've hit your weekly limit · resets Jan 3, 2027, 5am (Asia/Shanghai)", "2026-12-30T12:00:00Z")).toBe("2027-01-02T21:00");
  // New Year has begun in the zone that is named, or not yet
  expect(reads("resets Jan 3, 5am (Asia/Shanghai)", "2026-12-31T20:00:00Z")).toBe("2027-01-02T21:00");
  expect(reads("resets Jan 2, 11:30pm (America/Los_Angeles)", "2027-01-01T05:00:00Z")).toBe("2027-01-03T07:30");
  // one that has just gone is now, not next year
  expect(wait("resets Dec 31, 11:50pm (UTC)", at("2027-01-01T00:05:00Z"))).toBe(0);
  expect(statedReset("resets Dec 20, 5pm (UTC)", at("2027-01-01T00:05:00Z"))).toBeNull();
  // a limit for the month has no time of day
  expect(reads("You've hit your monthly spend limit · resets Feb 1 (UTC)", "2027-01-20T12:00:00Z")).toBe("2027-02-01T00:00");
  expect(reads("resets Feb 1, 2027 (UTC)", "2026-12-31T12:00:00Z")).toBe("2027-02-01T00:00");
  // Codex writes this machine's clock
  const local = statedReset("You've hit your usage limit. Visit https://example.com/usage or try again at Jan 2nd, 2027 12:05 AM.", new Date(2026, 11, 31, 23, 0))!;
  expect([local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes()]).toEqual([2027, 0, 2, 0, 7]);
  // API gateways
  expect(reads("429: quota exhausted, resets at 2027-01-03T05:00:00Z", "2027-01-01T10:00:00Z")).toBe("2027-01-03T05:00");
  expect(reads("429: quota exhausted, resets at 2027-01-03 05:00:00+08:00", "2027-01-01T10:00:00Z")).toBe("2027-01-02T21:00");
  // older versions of Claude Code
  expect(reads(`Claude AI usage limit reached|${at("2027-01-01T15:00:00Z").getTime() / 1000}`, "2027-01-01T10:00:00Z")).toBe("2027-01-01T15:00");
});

test("a time of day: past midnight, just gone, in the zone that stands beside it", () => {
  expect(reads("You've hit your session limit · resets 12:30am (Asia/Shanghai)", "2027-01-01T15:50:00Z")).toBe("2027-01-01T16:30");
  expect(reads("You've hit your session limit · resets 12am (UTC)", "2026-12-31T22:00:00Z")).toBe("2027-01-01T00:00");
  // ten to midnight, read at ten past: it has just gone, and is not a day away
  expect(wait("You've hit your session limit · resets 11:50pm (UTC)", at("2027-01-02T00:10:00Z"))).toBe(0);
  // an earlier "(a/b)" is a folder, no zone
  expect(reads("Moved the helper (backend/src).\nYou've hit your session limit · resets 7:20pm (Asia/Singapore)", "2027-01-01T09:00:00Z")).toBe("2027-01-01T11:20");
  expect(reads("resets 3pm (Etc/GMT+8)", "2027-01-01T20:00:00Z")).toBe("2027-01-01T23:00");
  expect(reads("resets 3pm (America/Argentina/Buenos_Aires)", "2027-01-01T10:00:00Z")).toBe("2027-01-01T18:00");
  // the last of two counts
  expect(reads("resets 1pm (UTC)\nresets 4pm (UTC)", "2027-01-01T10:00:00Z")).toBe("2027-01-01T16:00");
});

test("a reset on the other side of a change to or from summer time", () => {
  // New York is UTC-4 when the limit is hit and UTC-5 at the reset, and the other way round in spring
  expect(reads("resets Nov 9, 5am (America/New_York)", "2026-10-30T12:00:00Z")).toBe("2026-11-09T10:00");
  expect(reads("resets Mar 16, 5am (America/New_York)", "2027-03-12T12:00:00Z")).toBe("2027-03-16T09:00");
});

test("the notice that no account is left names the day of a later reset", async () => {
  const dir = join(HOME_DIR, "accounts"), state = join(dir, "state.json"), said: string[] = [];
  mkdirSync(dir, { recursive: true }); mkdirSync(P("journal"), { recursive: true });
  writeFileSync(state, JSON.stringify({ seq: 0, accounts: {} }));
  const which = spyOn(Bun, "which").mockImplementation((c: string) => (c === "codex" ? "/fake/codex" : null));
  const notify = spyOn(notifications, "notify").mockImplementation((async (t: string) => { said.push(t); return []; }) as any);
  const account = { cli: "codex", name: "one", dir: join(dir, "codex-one") }, output = "You've hit your usage limit. Try again in 3 days 1 hour.";
  try {
    await reportFailure(account, "quota", output, { owner: { language: "en" }, clis: { preference: ["codex"] }, accounts: [account] } as any);
    const day = resetTime(output).getDate(), paused = said.find((t) => t.includes("codex-one"))!;
    expect(paused).toMatch(new RegExp(`\\b${day}\\b.*\\d{1,2}:\\d{2}`));
  } finally { which.mockRestore(); notify.mockRestore(); rmSync(state, { force: true }); }
});
