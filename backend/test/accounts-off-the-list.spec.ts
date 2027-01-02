// "One that is not on the list is not used" (Settings → Members): then it does not ask for a sign-in either. Who still uses it, in
// whatever way, keeps being asked for.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Account, pendingLoginIds, retryLogins } from "../src/accounts";
import { HOME_DIR, P, writeDoc } from "../src/core";
import * as notifications from "../src/notify";

const DIR = join(HOME_DIR, "accounts"), STATE = join(DIR, "state.json");
const spies: { mockRestore(): void }[] = [];
let account: Account, asked = 0, now = 0;
const signedOut = () => writeFileSync(STATE, JSON.stringify({ seq: 0, accounts: { "codex-old": { needs_login: true, login_tried: Date.now() - 86_400_000, login_fails: 1, cred: 0 } } }));
/** How many sign-ins a tick starts while Codex is signed out. */
const starts = async (settings: object, later = 0) => {
  now += later;
  signedOut(); asked = 0;
  await retryLogins({ accounts: [account], ...settings } as any);
  while (pendingLoginIds().size) await Bun.sleep(5);
  return asked;
};

beforeEach(() => {
  mkdirSync(DIR, { recursive: true }); mkdirSync(P("journal"), { recursive: true }); mkdirSync(P("tasks", "inbox"), { recursive: true });
  account = { cli: "codex", name: "old", dir: mkdtempSync(join(DIR, "old-")), auth: "oauth" };
  now = Math.max(now + 3600_000, Date.now());
  spies.push(spyOn(Date, "now").mockImplementation(() => now), spyOn(Bun, "which").mockImplementation((c: string) => `/fake/${c}`), spyOn(notifications, "notify").mockResolvedValue([]),
    spyOn(Bun, "spawn").mockImplementation((() => { asked++; return { stdout: new Response("").body, stderr: new Response("").body, exited: Bun.sleep(1).then(() => 1) }; }) as any));
});
afterEach(() => { for (const s of spies.splice(0)) s.mockRestore(); rmSync(STATE, { force: true }); });

const only = (...clis: string[]) => ({ clis: { preference: clis }, assistant: { clis } });

test("an AI that was taken off every list asks for no sign-in, and does again once it is back", async () => {
  expect(await starts(only("codex", "claude"))).toBe(1);
  expect(await starts(only("claude"))).toBe(0);
  expect(await starts(only("claude", "codex"))).toBe(1);
  expect(await starts({ clis: { preference: ["claude"] } })).toBe(0); // the assistant, without a list of its own, starts with Claude
  expect(await starts({})).toBe(1); // nobody chose: Claude, then Codex
});

test("one that a member, the assistant, Slack, Discord, the judge or a waiting task uses still asks", async () => {
  const lists = only("claude");
  mkdirSync(P("agents", "lead"), { recursive: true }); writeFileSync(P("agents", "lead", "profile.md"), "# Lead\n");
  expect(await starts({ ...lists, clis: { preference: ["claude"], agents: { lead: ["codex"] } } })).toBe(1);
  expect(await starts({ ...lists, clis: { preference: ["claude"], agents: { gone: ["codex"] } } })).toBe(0); // a member who was removed
  expect(await starts({ ...lists, assistant: { clis: ["codex"] } })).toBe(1);
  expect(await starts({ ...lists, slack: { cli: ["codex"] } })).toBe(1);
  expect(await starts({ ...lists, discord: { cli: "codex" } })).toBe(1);
  expect(await starts({ ...lists, judge: { cli: "codex" } })).toBe(0); // the order for every member decides who is asked
  const file = P("tasks", "inbox", "T-9801.md");
  writeDoc(file, { id: "T-9801", title: "Tidy the notes", agent: "lead", cli: "codex" }, "");
  const read = spyOn(fs, "readFileSync"), looked = () => read.mock.calls.filter(([f]) => f === file).length;
  try {
    expect([await starts(lists, 60_000), looked()]).toEqual([0, 0]); // the tasks were read a minute ago
    expect([await starts(lists, 600_000), looked()]).toEqual([1, 1]);
    expect(await starts({ clis: { preference: ["codex"] } })).toBe(1); // back on a list: at once
  } finally { read.mockRestore(); rmSync(file); }
  expect(await starts(lists, 600_000)).toBe(0);
});
