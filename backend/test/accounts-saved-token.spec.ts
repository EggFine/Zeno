// A Claude account signed in through Zeno's link runs on the token that `claude setup-token` printed, and a token outranks the
// machine's own login. Out of quota the owner is told to run `claude /login` with another account: that one is used from then
// on. Claude Code also writes its login anew by itself, to renew it, which is no sign-in: then the token stays in use.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Account, accountEnv, pendingLoginIds, reportFailure, startLogin, usable } from "../src/accounts";
import { HOME_DIR, P } from "../src/core";
import * as notifications from "../src/notify";
import { _resetSecretCache } from "../src/secrets";

const DIR = join(HOME_DIR, "accounts"), STATE = join(DIR, "state.json"), DAY = 86_400_000;
const spies: { mockRestore(): void }[] = [];
let a: Account, cfg: any, prints = "", links = 0, clock = 0;
const token = (): string | null => accountEnv(a).CLAUDE_CODE_OAUTH_TOKEN ?? null;
const limit = () => reportFailure(a, "quota", "You've hit your weekly limit, try again in 90h", cfg);
const refused = () => reportFailure(a, "auth", "API Error: 401 OAuth token has expired", cfg);
/** Claude Code writes its login, each time a minute later: the same account's when it renews it. */
const write = (who: string) => {
  const f = join(a.dir, ".credentials.json"), at = (clock += 60_000) / 1000;
  writeFileSync(join(a.dir, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: who, emailAddress: `${who}@example.com`, organizationUuid: "org" } }));
  writeFileSync(f, "{}"); utimesSync(f, at, at);
};
const viaLink = async (t: string) => { prints = `Your token: ${t}\n`; await startLogin(a, cfg); await Bun.sleep(20); prints = ""; };

beforeEach(async () => {
  _resetSecretCache();
  mkdirSync(DIR, { recursive: true }); mkdirSync(P("journal"), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ seq: 0, accounts: {} }));
  a = { cli: "claude", name: "mine", dir: mkdtempSync(join(DIR, "mine-")), auth: "oauth" };
  cfg = { clis: { preference: ["claude"] }, accounts: [a] };
  links = 0; clock = Date.now() - DAY;
  spies.push(spyOn(Bun, "which").mockImplementation((c: string) => `/fake/${c}`), spyOn(notifications, "notify").mockResolvedValue([]),
    spyOn(Bun, "spawn").mockImplementation((() => {
      links++;
      return { stdout: new Response(prints).body, stderr: new Response("").body, exited: Bun.sleep(5).then(() => (prints ? 0 : 1)) };
    }) as any));
});
afterEach(async () => { while (pendingLoginIds().size) await Bun.sleep(5); for (const s of spies.splice(0)) s.mockRestore(); rmSync(STATE, { force: true }); });

test("out of quota, the account the owner signs in with is used, also where nobody was signed in before", async () => {
  await viaLink("sk-ant-oat01-first");
  expect(token()).toBe("sk-ant-oat01-first");
  await limit();
  expect(usable(a)).toBe(false);
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
  // the same for the one after that, and a token from a newer link counts again
  await limit();
  write("ben");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
  await viaLink("sk-ant-oat01-second");
  expect(token()).toBe("sk-ant-oat01-second");
  await limit();
  write("cleo");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
});

test("a login that Claude Code only renews neither replaces the token nor ends its limit", async () => {
  write("ann"); // the owner's own, beside Zeno's token
  await viaLink("sk-ant-oat01-first");
  await limit();
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([false, "sk-ant-oat01-first"]);
  write("ben");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
});

test("another sign-in while the token works changes nothing", async () => {
  await viaLink("sk-ant-oat01-first");
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([true, "sk-ant-oat01-first"]);
});

test("a limit from before the update does not say who was signed in: it ends as it did, and the token stays", async () => {
  await viaLink("sk-ant-oat01-first");
  write("ann");
  await limit();
  const s = JSON.parse(readFileSync(STATE, "utf8"));
  delete s.accounts["claude-mine"].who;
  writeFileSync(STATE, JSON.stringify(s));
  write("ben");
  expect<unknown>([usable(a), token()]).toEqual([true, "sk-ant-oat01-first"]);
});

test("a token that is refused gives way to a sign-in with the same account", async () => {
  write("ann");
  await viaLink("sk-ant-oat01-first");
  await refused();
  expect([usable(a), links]).toEqual([false, 2]);
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
});

test("the token is kept: it is used again once the machine's login is refused or gone", async () => {
  await viaLink("sk-ant-oat01-first");
  await limit();
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
  await refused();
  expect<unknown>([usable(a), token(), links]).toEqual([true, "sk-ant-oat01-first", 1]); // nobody has to sign in
  await refused();
  expect([usable(a), links]).toEqual([false, 2]); // now somebody has to
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
  rmSync(join(a.dir, ".credentials.json")); // claude /logout
  expect(token()).toBe("sk-ant-oat01-first");
});
