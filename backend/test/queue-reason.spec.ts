// What the owner reads when queued work does not start, and what a new team still needs.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codexSignedIn } from "../src/accounts";
import { heartbeat, P, setStalled } from "../src/core";
import { queueReason, setupMissing } from "../../src/state/queue";

const ok = { cli: "claude", name: "work", state: "ok" as const };
const host = (o: object = {}) => ({ host: "studio", caps: [], clis: ["claude"], accounts: [ok], ...o });
const waits = (...hosts: object[]) => ({ active: [], recent: [{ id: "T-0001", title: "x", agent: "lead", state: "inbox" }], hosts }) as any;
const zh = (s: any) => queueReason(s, true, () => "14:05");
afterAll(() => { setStalled(undefined); rmSync(P("fleet", "hosts"), { recursive: true, force: true }); });

test("nothing to say while nothing waits, or a machine is about to take it", () => {
  expect([zh(null), zh({ active: [], recent: [], hosts: [] }), zh(waits(host()))]).toEqual([null, null, null]);
  expect(zh(waits(host({ stall: "account" }), host({ host: "box" })))).toBeNull(); // the other one takes it
  expect(zh({ ...waits(), recent: [{ id: "T-0001", state: "nohost" }] })).toBeNull(); // says itself what it waits for
});

test("the reason is the one the owner can do something about, with the place to do it", () => {
  expect(zh(waits())!.text).toContain("没有在线的电脑");
  expect(zh(waits(host({ worker_disabled: true })))!.text).toContain("不接任务");
  expect(zh(waits(host({ stall: "account", clis: [], accounts: [] })))!.text).toContain("没有安装 Claude Code、Codex 或 Antigravity");
  expect(zh(waits(host({ stall: "account", accounts: [] })))).toEqual({ text: "没有可用的 AI 账号。添加一个就会开始。", fix: "accounts" });
  expect(zh(waits(host({ stall: "account", accounts: [{ ...ok, state: "login" }] })))!.text).toContain("需要登录");
  expect(zh(waits(host({ stall: "account", accounts: [{ ...ok, state: "cooldown", until: "2026-12-31T06:05:00Z" }] })))!.text).toContain("约 14:05 恢复");
  expect(zh(waits(host({ stall: "resources" }), host({ host: "box", stall: "clis" })))!.fix).toBe("accounts");
  for (const stall of ["account", "clis", "github", "resources", "owner", "woken", "bench", "exclusive", "claim"]) for (const lang of [true, false])
    expect(queueReason(waits(host({ stall })), lang, () => "14:05")!.text.length).toBeGreaterThan(8);
});

test("a new team is told what is missing, in order", () => {
  const of = (...hosts: object[]) => setupMissing({ hosts } as any);
  expect(setupMissing(null)).toEqual(["machine", "cli", "account"]);
  expect(of(host({ clis: ["gh"] }))).toEqual(["cli", "account"]);
  expect(of(host({ accounts: [{ ...ok, state: "login" }] }))).toEqual(["account"]);
  expect([of(host()), of(host({ accounts: [{ ...ok, state: "cooldown" }] })), of(host({ accounts: undefined }))]).toEqual([[], [], []]);
});

test("the heartbeat carries the reason, and drops it once work starts", () => {
  const beat = () => { heartbeat({ host: { name: "studio" } } as any, 0); return JSON.parse(readFileSync(P("fleet", "hosts", "studio.json"), "utf8")); };
  setStalled("account"); expect(beat().stall).toBe("account");
  setStalled(undefined); expect("stall" in beat()).toBe(false);
});

test("Codex without a login reads as signed out", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-home-")), a = { cli: "codex", name: "default", dir: "", default: true };
  expect(codexSignedIn(a, {}, home)).toBe(false);
  expect(codexSignedIn(a, { OPENAI_API_KEY: "sk-x" }, home)).toBe(true);
  mkdirSync(join(home, ".codex"));
  writeFileSync(join(home, ".codex", "config.toml"), 'cli_auth_credentials_store = "keyring"\n');
  expect(codexSignedIn(a, {}, home)).toBe(true); // cannot be looked into: not called signed out
  writeFileSync(join(home, ".codex", "config.toml"), ""); writeFileSync(join(home, ".codex", "auth.json"), "{}");
  expect(codexSignedIn(a, {}, home)).toBe(true);
});
