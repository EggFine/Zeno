// How much of each AI subscription is used (backend/src/quota.ts): what the CLIs answer, when they are asked, and what a reading must not do.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accountsInfo, refreshQuotas, usable, allAccounts } from "../src/accounts";
import { HOME_DIR, hostName } from "../src/core";
import { agyQuota, claudeQuota, codexQuota, converse, keepQuota, keptQuotas, quotaDue, quotaOf } from "../src/quota";
import { _resetSecretCache, sharedSecrets } from "../src/secrets";
import { mergeQuota, quotaName, quotaNow } from "../../src/state/quota";

const WEEK = 10080, MIN = 60_000, HOUR = 60 * MIN;

test("Claude's answer: the week, the five hours once they have begun, and a model's own limit once it is used", () => {
  const week = { utilization: 93, resets_at: "2027-01-01T20:00:00+00:00" };
  const scoped = (name: string, percent: number) => ({ kind: "weekly_scoped", percent, resets_at: week.resets_at, scope: { model: { id: null, display_name: name } } });
  const resets = "2027-01-01T20:00:00.000Z";
  // as Claude Code 2.1.358 sends it
  expect(claudeQuota({ rate_limits_available: true, rate_limits: { five_hour: null, seven_day: week, seven_day_opus: null, limits: [{ kind: "weekly_all", percent: 93, resets_at: week.resets_at, scope: null }, scoped("Fable", 0)] } }))
    .toEqual([{ mins: WEEK, used: 93, resets }]);
  expect(claudeQuota({ rate_limits: { five_hour: { utilization: 12.4, resets_at: null }, seven_day: week, limits: [scoped("Fable", 41)], seven_day_opus: { utilization: 5 } } }))
    .toEqual([{ mins: 300, used: 12 }, { mins: WEEK, used: 93, resets }, { mins: WEEK, model: "Fable", used: 41, resets }]);
  expect(claudeQuota({ rate_limits: { seven_day: week, seven_day_opus: { utilization: 60, resets_at: week.resets_at } } })[1]).toEqual({ mins: WEEK, model: "Opus", used: 60, resets });
  for (const none of [null, undefined, "no", {}, { rate_limits_available: false, rate_limits: { seven_day: week } }, { rate_limits: { seven_day: { utilization: "93" }, limits: {} } }]) expect(claudeQuota(none)).toEqual([]);
});

test("Codex's and Antigravity's answers", () => {
  // as Codex 0.180.0 sends it: one window on this plan
  expect(codexQuota({ rateLimits: { limitId: "codex", primary: { usedPercent: 4, windowDurationMins: WEEK, resetsAt: 1799384432 }, secondary: null, planType: "pro" } })).toEqual([{ mins: WEEK, used: 4, resets: "2027-01-08T05:00:32.000Z" }]);
  expect(codexQuota({ rateLimits: { primary: { usedPercent: 130, windowDurationMins: 300 }, secondary: { usedPercent: 7, windowDurationMins: WEEK } } })).toEqual([{ mins: 300, used: 100 }, { mins: WEEK, used: 7 }]);
  for (const none of [null, {}, { rateLimits: { primary: { usedPercent: 4 } } }]) expect(codexQuota(none)).toEqual([]);
  expect(agyQuota({ command: { data: { groups: [{ name: "Gemini models", buckets: [{ window: "5h", remaining_fraction: 0.25, reset_time: "2027-01-01T20:00:00Z" }, { window: "daily", remaining_fraction: 1 }] }, { name: "Claude and GPT models", buckets: [{ window: "weekly", remaining_fraction: 1 }] }] } } }))
    .toEqual([{ mins: 300, model: "Gemini", used: 75, resets: "2027-01-01T20:00:00.000Z" }, { mins: WEEK, model: "Claude and GPT", used: 0 }]);
  expect(agyQuota({ status: "ERROR" })).toEqual([]);
});

test("a CLI is asked and ended; one that is silent, ends early or cannot start gives nothing", async () => {
  const dir = join(HOME_DIR, "fake"), cli = (name: string, code: string) => { mkdirSync(dir, { recursive: true }); const f = join(dir, `${name}.ts`); writeFileSync(f, code); return [process.execPath, "--no-install", f]; };
  const second = (m: any) => (m.id === 2 ? m.result : undefined);
  const talks = cli("talks", `console.log("not json"); for await (const l of console) { const m = JSON.parse(l); console.log(JSON.stringify({ id: m.id, result: process.env.WHO + m.id })); }`);
  expect(await converse(talks, { WHO: "me" }, [{ id: 1 }, { id: 2 }], second)).toBe("me2");
  expect(await converse(cli("prints", `console.log(JSON.stringify({ a: 1 }, null, 2))`), {}, [], (m) => m)).toEqual({ a: 1 });
  expect(await converse(cli("ends", `process.exit(3)`), {}, [{ id: 2 }], second)).toBeNull();
  const pid = join(dir, "pid"), started = Date.now();
  expect(await converse(cli("silent", `require("node:fs").writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setInterval(() => {}, 1000); process.on("SIGTERM", () => {});`), {}, [{ id: 2 }], second, 3000)).toBeNull();
  expect(Date.now() - started).toBeLessThan(30_000);
  await Bun.sleep(200);
  expect(() => process.kill(Number(readFileSync(pid, "utf8")), 0)).toThrow(); // it does not stay behind
});

test("asked every quarter of an hour, at once after a reset or another sign-in, and an hour after no answer", () => {
  const t = Date.parse("2027-01-01T12:00:00Z"), resets = new Date(t + 5 * MIN).toISOString();
  const k = { login: "a", asked: t, read: t, windows: [{ mins: 300, used: 80, resets }] };
  expect([quotaDue(undefined, "a", t), quotaDue(k, "b", t + MIN), quotaDue(k, "a", t + 4 * MIN), quotaDue(k, "a", t + 6 * MIN), quotaDue({ ...k, asked: t + 6 * MIN, read: t + 6 * MIN }, "a", t + 7 * MIN)]).toEqual([true, true, false, true, false]);
  const plain = { login: "a", asked: t, read: t, windows: [{ mins: WEEK, used: 1 }] };
  expect([quotaDue(plain, "a", t + 14 * MIN), quotaDue(plain, "a", t + 15 * MIN), quotaDue(plain, "a", t - MIN)]).toEqual([false, true, true]); // the last: the clock went back
  const silent = { login: "a", asked: t };
  expect([quotaDue(silent, "a", t + 59 * MIN), quotaDue(silent, "a", t + 60 * MIN)]).toEqual([false, true]);
});

test("an account that does not tell keeps its last reading for three hours, another sign-in's is dropped", () => {
  const t = Date.now(), w = [{ mins: WEEK, used: 50 }];
  keepQuota("claude-default", "a", w, t);
  keepQuota("claude-default", "a", [], t + HOUR);
  expect(quotaOf(keptQuotas()["claude-default"], "a", t + 2 * HOUR)).toEqual(w);
  expect(quotaOf(keptQuotas()["claude-default"], "a", t + 3 * HOUR)).toBeUndefined();
  expect(quotaOf(keptQuotas()["claude-default"], "b", t)).toBeUndefined();
  keepQuota("claude-default", "b", [], t + HOUR);
  expect(keptQuotas()["claude-default"]!.windows).toBeUndefined();
  writeFileSync(join(HOME_DIR, "accounts", "quota.json"), "{ broken");
  expect(keptQuotas()).toEqual({});
});

test("names, windows that have started over, and one account read by several computers", () => {
  expect([300, 1440, WEEK, 43200, 20160].map((mins) => quotaName({ mins }, true))).toEqual(["5 小时额度", "每日额度", "每周额度", "每月额度", "14 天额度"]);
  expect([quotaName({ mins: 300 }, false), quotaName({ mins: WEEK, model: "Opus" }, false)]).toEqual(["5-hour limit", "Weekly limit, Opus"]);
  const t = Date.parse("2027-01-01T12:00:00Z"), at = (m: number) => new Date(t + m * MIN).toISOString();
  const over = { mins: 300, used: 90, resets: at(-1) }, week = { mins: WEEK, used: 50, resets: at(600) };
  expect(quotaNow([over, week], t)).toEqual([week]);
  expect(quotaNow(undefined, t)).toEqual([]);
  const behind = { ...week, used: 40, resets: at(600.5) }, next = { mins: WEEK, used: 3, resets: at(9000) };
  expect(mergeQuota([[behind], undefined, [over, week]], t)).toEqual([week]);
  expect(mergeQuota([[week], [next], [{ mins: 300, used: 1 }]], t)).toEqual([{ mins: 300, used: 1 }, next]);
});

// ------------------------------------------------------------------ this machine's accounts
const posix = process.platform !== "win32"; // the fake CLI is a shell script
const DIR = join(HOME_DIR, "accounts"), STATE = join(DIR, "state.json"), BIN = join(HOME_DIR, "bin"), HOME2 = join(HOME_DIR, "work");
const LOGIN = join(HOME2, ".credentials.json"), saved = process.env.PATH;
const cfg = (pref: Record<string, unknown> = {}) => ({ host: { name: "h" }, server: { token: "t" }, cloud: { url: "http://hub.test" }, clis: { preference: ["claude"] },
  accounts: [{ cli: "claude", name: "work", dir: HOME2 }], claude_accounts: pref }) as any;
const info = (c = cfg()) => Object.fromEntries(accountsInfo(c).map((a) => [a.name, a]));
beforeEach(async () => {
  for (const d of [DIR, BIN, HOME2]) mkdirSync(d, { recursive: true });
  rmSync(STATE, { force: true }); rmSync(join(DIR, "quota.json"), { force: true });
  writeFileSync(join(BIN, "claude"), "#!/bin/sh\nexit 1\n"); chmodSync(join(BIN, "claude"), 0o755);
  writeFileSync(LOGIN, "{}"); utimesSync(LOGIN, 1_700_000_000, 1_700_000_000);
  process.env.PATH = BIN;
  _resetSecretCache();
  await sharedSecrets(cfg(), (async () => Response.json({ values: { CLAUDE_ACCOUNT_GW_API_KEY: "k1" } })) as any);
});
afterEach(() => { process.env.PATH = saved; _resetSecretCache(); });

test.if(posix)("only subscriptions in use are asked, one at a time, and their numbers go out with the accounts", async () => {
  const asked: string[] = [], w = [{ mins: WEEK, used: 50 }];
  // whoever runs the tests may have a sign-in of their own here, which is asked too
  const ask = async (_: string, env: Record<string, string>) => { if (env.CLAUDE_CONFIG_DIR) asked.push(env.CLAUDE_CONFIG_DIR); await Bun.sleep(5); return w; };
  await Promise.all([refreshQuotas(cfg(), ask), refreshQuotas(cfg(), ask)]);
  await refreshQuotas(cfg(), ask); // not due again
  expect(asked).toEqual([HOME2]); // the API key has no quota to read
  expect([info().work!.quota, info().gw!.quota]).toEqual([w, undefined]);
  expect(info(cfg({ work: { enabled: false } })).work!.quota).toBeUndefined();
  rmSync(join(DIR, "quota.json"));
  await refreshQuotas(cfg({ work: { enabled: false } }), ask);
  writeFileSync(STATE, JSON.stringify({ seq: 0, accounts: { "claude-work": { needs_login: true } } }));
  await refreshQuotas(cfg(), ask);
  expect(asked).toHaveLength(1);
});

test.if(posix)("a login the CLI renews while it answers does not put a parked account back to work, the owner's own does", async () => {
  const c = cfg(), work = () => allAccounts(c, "claude").find((a) => a.name === "work")!;
  const until = new Date(Date.now() + 8 * HOUR).toISOString(), park = (cred: number) => writeFileSync(STATE, JSON.stringify({ seq: 0, accounts: { "claude-work": { cooldown_until: until, cred } } }));
  const renews = async () => { writeFileSync(LOGIN, `{"renewed":1}`); return [{ mins: WEEK, used: 100 }]; };
  park(statSync(LOGIN).mtimeMs);
  await refreshQuotas(c, renews);
  expect([usable(work()), info(c).work!.state, info(c).work!.quota?.[0]?.used]).toEqual([false, "cooldown", 100]);
  // signed in again before the question: that one counts
  rmSync(join(DIR, "quota.json"));
  park(statSync(LOGIN).mtimeMs - 5000);
  await refreshQuotas(c, renews);
  expect(usable(work())).toBe(true);
});
