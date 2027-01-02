// A Claude account signed in through Zeno's link runs on the token that `claude setup-token` printed, and a token outranks the
// machine's own login. Out of quota the owner is told to run `claude /login` with another account: that one is used from then
// on. Claude Code also writes its login anew by itself, to renew it, which is no sign-in: then the token stays in use.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Account, accountEnv, loginOf, onAccounts, pendingLoginIds, reportFailure, startLogin, usable } from "../src/accounts";
import { HOME_DIR, P } from "../src/core";
import * as notifications from "../src/notify";
import { _resetSecretCache } from "../src/secrets";

const DIR = join(HOME_DIR, "accounts"), STATE = join(DIR, "state.json"), DAY = 86_400_000;
const spies: { mockRestore(): void }[] = [];
/** What the owner was told of a limit, and the words for a login that has to be somebody else's. */
const said: string[] = [], OTHER = /another account than|不同的账号/;
let a: Account, cfg: any, prints = "", links = 0, clock = 0;
const token = (): string | null => accountEnv(a).CLAUDE_CODE_OAUTH_TOKEN ?? null;
const limit = () => reportFailure(a, "quota", "You've hit your weekly limit, try again in 90h", cfg);
const refused = () => reportFailure(a, "auth", "API Error: 401 OAuth token has expired", cfg);
/** Claude Code writes its login, each time a minute later: the same account's when it renews it, nobody's for "". */
const write = (who: string) => {
  const f = join(a.dir, ".credentials.json"), at = (clock += 60_000) / 1000;
  writeFileSync(join(a.dir, ".claude.json"), JSON.stringify(who ? { oauthAccount: { accountUuid: who, emailAddress: `${who}@example.com`, organizationUuid: "org" } } : {}));
  writeFileSync(f, "{}"); utimesSync(f, at, at);
};
const viaLink = async (t: string) => { prints = `Your token: ${t}\n`; await startLogin(a, cfg); await Bun.sleep(20); prints = ""; };

beforeEach(async () => {
  _resetSecretCache();
  mkdirSync(DIR, { recursive: true }); mkdirSync(P("journal"), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ seq: 0, accounts: {} }));
  a = { cli: "claude", name: "mine", dir: mkdtempSync(join(DIR, "mine-")), auth: "oauth" };
  cfg = { clis: { preference: ["claude"] }, accounts: [a] };
  links = said.length = 0; clock = Date.now() - DAY;
  spies.push(spyOn(Bun, "which").mockImplementation((c: string) => `/fake/${c}`), spyOn(notifications, "notify").mockImplementation((async (t: string) => { if (/out of quota|额度用完了/.test(t)) said.push(t); return []; }) as any),
    spyOn(Bun, "spawn").mockImplementation(((_: string[], o: any) => {
      links++;
      if (o.terminal) queueMicrotask(() => o.terminal.data(null, Buffer.from(prints))); // macOS: the command runs in a terminal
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
  write(""); // claude /logout: the file may stay, for the logins of MCP servers
  expect(token()).toBe("sk-ant-oat01-first");
});

test("signing in again with an account whose login was refused counts, whoever was signed in before", async () => {
  await viaLink("sk-ant-oat01-first");
  await limit();
  write("ann");
  expect(usable(a)).toBe(true);
  await refused(); // back to the token, which is still used up
  await limit();
  expect<unknown>([usable(a), token()]).toEqual([false, "sk-ant-oat01-first"]);
  expect(said.at(-1)).not.toMatch(OTHER);
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
});

test("with somebody signed in beside the token, the notice asks for another account than that one", async () => {
  await viaLink("sk-ant-oat01-first");
  await limit();
  write("ann"); // signed in meanwhile: runs use it, and any other account may follow
  expect(usable(a)).toBe(true);
  await limit();
  expect(said.map((t) => [t.includes("claude /login"), OTHER.test(t)])).toEqual([[true, false], [true, false]]);
  await viaLink("sk-ant-oat01-second");
  await limit();
  expect(said.at(-1)).toMatch(OTHER);
});

test("a refused token does not give way where nobody is signed in", async () => {
  write("ann");
  await viaLink("sk-ant-oat01-first");
  await refused();
  write("");
  expect<unknown>([usable(a), token()]).toEqual([false, "sk-ant-oat01-first"]);
  write("ann");
  expect<unknown>([usable(a), token()]).toEqual([true, null]);
});

test("two runs refused at once on the machine's login do not use up the token nobody has tried", async () => {
  await viaLink("sk-ant-oat01-first");
  await limit();
  write("ann");
  expect(usable(a)).toBe(true);
  const login = loginOf(a), late = () => reportFailure(a, "auth", "API Error: 401 OAuth token has expired", cfg, login);
  await late(); await late();
  expect<unknown>([usable(a), token(), links]).toEqual([true, "sk-ant-oat01-first", 1]);
});

test("a limit that a run on the earlier login hits late does not park the login the owner has just made", async () => {
  await viaLink("sk-ant-oat01-first");
  const first = loginOf(a);
  expect(first).not.toContain("sk-ant");
  await limit();
  write("ann");
  expect(usable(a)).toBe(true);
  await reportFailure(a, "quota", "You've hit your weekly limit, try again in 90h", cfg, first);
  expect(usable(a)).toBe(true);
  // nor one on the machine's login before this one; its own limit counts
  const ann = loginOf(a);
  write("ben");
  await reportFailure(a, "quota", "You've hit your weekly limit, try again in 90h", cfg, ann);
  expect(usable(a)).toBe(true);
  await limit();
  expect(usable(a)).toBe(false);
});

test("a ruling that started before the owner signed in counts for the login it ran on", async () => {
  await viaLink("sk-ant-oat01-first");
  await onAccounts(cfg, "claude", async () => {
    await limit(); // another run is faster
    write("ann");
    expect(usable(a)).toBe(true);
    return { result: null, output: "You've hit your weekly limit, try again in 90h" };
  });
  expect(usable(a)).toBe(true);
});

test("Codex: a late limit of the account that was signed in before does not park the one there is now", async () => {
  a = { cli: "codex", name: "mine", dir: mkdtempSync(join(DIR, "codex-")), auth: "oauth" };
  cfg = { clis: { preference: ["codex"] }, accounts: [a] };
  const signIn = (who: string) => writeFileSync(join(a.dir, "auth.json"), JSON.stringify({ tokens: { id_token: `h.${Buffer.from(JSON.stringify({ email: `${who}@example.com` })).toString("base64url")}.s` } }));
  signIn("ann");
  const ann = loginOf(a);
  signIn("ben");
  await reportFailure(a, "quota", "You've hit your usage limit, try again in 90h", cfg, ann);
  expect(usable(a)).toBe(true);
  await limit();
  expect(usable(a)).toBe(false);
});

// On a Mac the default account's login is an item in the Keychain, and only .claude.json says whose it is.
test.skipIf(process.platform === "win32")("on a Mac, another sign-in takes over from the token, and renewing the same one does not", () => {
  const home = mkdtempSync(join(HOME_DIR, "mac-"));
  const proc = Bun.spawnSync([process.execPath, "--preload", "./test/preload.ts", "--eval", `
    Object.defineProperty(process, "platform", { value: "darwin" });
    const { accountEnv, reportFailure, startLogin, usable } = await import("./src/accounts"), { P } = await import("./src/core"), fs = await import("node:fs");
    fs.mkdirSync(P("journal"), { recursive: true });
    const a = { cli: "claude", name: "default", dir: "", default: true, auth: "oauth" }, cfg = { clis: { preference: ["claude"] }, notify: {} };
    let item = 0, looks = 0;
    Bun.which = (c) => "/fake/" + c;
    Bun.spawnSync = (cmd) => {
      if (cmd[0] !== "security") throw new Error("unexpected: " + cmd);
      looks++;
      const at = new Date(item).toISOString().replace(/[-:T]|[.].*/g, "");
      return item ? { exitCode: 0, stdout: '    "mdat"<timedate>=0x00  "' + at + 'Z"' } : { exitCode: 44, stdout: "" };
    };
    Bun.spawn = (_, o) => {
      queueMicrotask(() => o.terminal.data(null, Buffer.from("Your token: sk-ant-oat01-first ")));
      return { exited: Bun.sleep(5).then(() => 0) };
    };
    const write = (who) => {
      item = (item || Date.now()) + 60_000;
      fs.writeFileSync(process.env.HOME + "/.claude.json", JSON.stringify({ oauthAccount: { accountUuid: who } }));
    };
    const now = () => [usable(a), accountEnv(a).CLAUDE_CODE_OAUTH_TOKEN ?? null];
    const limit = () => reportFailure(a, "quota", "You've hit your weekly limit, try again in 90h", cfg);
    const out = [];
    await startLogin(a, cfg); await Bun.sleep(20);
    out.push(now());
    await limit(); out.push(now());
    write("ann"); out.push(now());
    await limit(); write("ann"); out.push(now());
    write("ben"); out.push(now());
    await startLogin(a, cfg); await Bun.sleep(20);
    await limit(); write("ben"); out.push(now());
    write("cleo"); out.push(now());
    console.log("RESULT " + JSON.stringify({ out, looked: looks > 0 }));
    process.exit(0); // the sign-in link's own half-hour timer is still running
  `], { cwd: join(import.meta.dir, ".."), env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" });
  const line = proc.stdout.toString().split("\n").find((l) => l.startsWith("RESULT "));
  expect(line ? JSON.parse(line.slice(7)) : proc.stderr.toString()).toEqual({
    out: [[true, "sk-ant-oat01-first"], [false, "sk-ant-oat01-first"], [true, null], [true, null], [true, null], [false, "sk-ant-oat01-first"], [true, null]],
    looked: true,
  });
});
