// A sign-in link that nobody used runs out after half an hour. By then the owner may have signed in on the machine itself
// (`claude /login`, `codex login`): the account works again, and the end of the link says nothing about it.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Account, pendingLoginIds, reportFailure, retryLogins, usable } from "../src/accounts";
import { HOME_DIR, P } from "../src/core";
import * as notifications from "../src/notify";

const DIR = join(HOME_DIR, "accounts"), STATE = join(DIR, "state.json");
const spies: { mockRestore(): void }[] = [], said: string[] = [];
let endLink: (code: number) => void = () => {}, links = 0;
const linkEnds = async (code: number) => { endLink(code); await Bun.sleep(20); };
/** What the owner was told of the link. */
const told = () => said.filter((t) => /L-\d{4}/.test(t));
const state = (a: Account) => JSON.parse(readFileSync(STATE, "utf8")).accounts[`${a.cli}-${a.name}`];

beforeEach(() => {
  mkdirSync(DIR, { recursive: true }); mkdirSync(P("journal"), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ seq: 0, accounts: {} }));
  said.length = links = 0;
  spies.push(spyOn(Bun, "which").mockImplementation((c: string) => `/fake/${c}`),
    spyOn(notifications, "notify").mockImplementation((async (text: string) => { said.push(text); return []; }) as any),
    spyOn(Bun, "spawn").mockImplementation((() => {
      links++;
      const empty = () => new ReadableStream({ start: (c) => c.close() });
      return { stdout: empty(), stderr: empty(), exited: new Promise<number>((done) => { endLink = done; }) };
    }) as any));
});
afterEach(async () => { if (pendingLoginIds().size) await linkEnds(1); for (const s of spies.splice(0)) s.mockRestore(); rmSync(STATE, { force: true }); });

for (const [cli, file] of [["codex", "auth.json"], ["claude", ".credentials.json"]] as const) {
  const account = (): Account => ({ cli, name: "mine", dir: mkdtempSync(join(DIR, "mine-")), auth: "oauth" });
  const config = (a: Account) => ({ clis: { preference: [cli] }, accounts: [a] }) as any;
  const signIn = (a: Account, at: number) => { writeFileSync(join(a.dir, file), "{}"); utimesSync(join(a.dir, file), at / 1000, at / 1000); };

  test(`${cli}: an unused link that runs out leaves an account alone that is signed in by now`, async () => {
    const a = account(), cfg = config(a);
    signIn(a, Date.now() - 86_400_000);
    await reportFailure(a, "auth", "401 Unauthorized", cfg);
    expect([usable(a), pendingLoginIds().size]).toEqual([false, 1]);
    signIn(a, Date.now());
    expect(usable(a)).toBe(true);
    await linkEnds(143);
    expect([usable(a), pendingLoginIds().size]).toEqual([true, 0]);
    expect(told()).toEqual([]); // no link follows, so none is announced
    await retryLogins(cfg);
    expect(links).toBe(1);
    // a limit it runs into while another link is still open stays as well
    await reportFailure(a, "auth", "401 Unauthorized", cfg);
    signIn(a, Date.now() + 60_000);
    expect([usable(a), links]).toEqual([true, 2]);
    await reportFailure(a, "quota", "You've hit your usage limit, try again in 3h", cfg);
    await linkEnds(143);
    expect(usable(a)).toBe(false);
    expect(Date.parse(state(a).cooldown_until)).toBeGreaterThan(Date.now() + 2 * 3600_000);
  });

  test(`${cli}: a sign-in nobody has looked at yet counts when the link runs out`, async () => {
    const a = account();
    signIn(a, Date.now() - 86_400_000);
    await reportFailure(a, "auth", "401 Unauthorized", config(a));
    signIn(a, Date.now());
    await linkEnds(143);
    expect([usable(a), told()]).toEqual([true, []]);
  });

  test(`${cli}: without a sign-in the account stays parked, and a later one is noticed`, async () => {
    const a = account();
    signIn(a, Date.now() - 86_400_000);
    await reportFailure(a, "auth", "401 Unauthorized", config(a));
    await linkEnds(143);
    expect([usable(a), state(a).login_fails]).toEqual([false, 1]);
    signIn(a, Date.now());
    expect(usable(a)).toBe(true);
  });
}
