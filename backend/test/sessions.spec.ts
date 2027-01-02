// Learn digest: only the owner's own words get in, and secrets never do.
import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveProposals, supersedeProposed } from "../src/autonomy";
import { closeTask } from "../src/cli";
import { P, writeDoc } from "../src/core";
import { collect, ownerText, readClaude, readCodex, redact } from "../src/sessions";

// Fake values, assembled so the source never holds anything key-shaped.
const body = (n: number) => "aB3".repeat(n).slice(0, n);
const googleNew = "AQ." + body(50);
const googleOld = "AIza" + body(35);

const jsonl = (rows: unknown[]) => {
  const f = join(mkdtempSync(join(tmpdir(), "zeno-sessions-")), "s.jsonl");
  writeFileSync(f, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return f;
};
const codexMsg = (role: string, text: string) => ({ type: "response_item", timestamp: "2026-11-01T00:00:00Z", payload: { type: "message", role, content: [{ text }] } });
const claudeUser = (content: string) => ({ type: "user", timestamp: "2026-11-01T00:00:00Z", message: { content } });

test("redact: token families are removed", () => {
  for (const s of [googleNew, googleOld, "github_pat_" + body(30), "glpat-" + body(20), "npm_" + body(36), "hf_" + body(30), "sk_live_" + body(24), "rk_test_" + body(24), "ASIA" + "ABCDEFGHIJ234567", "ya29." + body(40), "GOCSPX-" + body(24)])
    expect(redact(`the key ${s} here`)).toBe("the key [REDACTED] here");
});

test("redact: assignments keep the name and drop the value", () => {
  expect(redact('"apiKey": "' + body(12) + '"')).toBe('"apiKey": [REDACTED]');
  expect(redact("API_KEY：" + body(12))).toBe("API_KEY：[REDACTED]");
  expect(redact("password='two words'")).toBe("password=[REDACTED]");
  expect(redact("token: [REDACTED]")).toBe("token: [REDACTED]");
  expect(redact('"password": "a\\"b c"')).toBe('"password": [REDACTED]');
});

test("redact: a huge unbroken run stays fast", () => {
  for (const s of ["x".repeat(300_000), "a.".repeat(150_000)]) {
    const start = performance.now();
    expect(redact(s)).toBe("[REDACTED]");
    expect(performance.now() - start).toBeLessThan(2000);
  }
});

test("redact: credentials in headers and URLs", () => {
  expect(redact("Authorization: Bearer " + body(40))).not.toContain(body(40));
  expect(redact("postgres://admin:" + body(12) + "@db.example.com/x")).not.toContain(body(12));
});

test("ownerText: a pasted CLI login URL drops its challenge", () => {
  const challenge = body(12) + "-" + body(11);
  const text = `Open this URL to log in:\n\n    https://auth.example.test/login?cli=${challenge}\n\n    Copy this code on the sign-in page:\n\n把登录提示写清楚`;
  expect(ownerText(text)).toBe(text.replace(challenge, "[REDACTED]"));
  expect(redact(`[Sign in](https://auth.example.test/login?lang=zh&cli=${challenge}&flow=manual)`)).toBe(
    "[Sign in](https://auth.example.test/login?lang=zh&cli=[REDACTED]&flow=manual)",
  );
  expect(redact(`Open **https://[::1]:8443/login?next=/docs?cli=install&cli=${challenge}**. Then sign in.`)).toBe(
    "Open **https://[::1]:8443/login?next=/docs?cli=install&cli=[REDACTED]**. Then sign in.",
  );
  expect(redact(`Open https://auth.example.test/login?cli=${challenge}. Then sign in.`)).toBe(
    "Open https://auth.example.test/login?cli=[REDACTED]. Then sign in.",
  );
  expect(redact("https://docs.example.test/guide?cli=install")).toBe("https://docs.example.test/guide?cli=install");
});

test("redact: a password, token or key called by its name goes, in Chinese too", () => {
  const P = "Zx9" + "kQw7" + "LmN", long = P.repeat(60); // over the 200 characters a value is judged by
  const mustGo: [text: string, secret: string][] = [
    ...[`密码是 ${P}`, `密码是${P}，别外传`, `口令：${P}`, `密钥为 ${P}`, `密鑰為 ${P}`, `私钥是 ${P}`, `令牌 = ${P}`, `密码改成 ${P} 了`, `密码现在是「${P}」`, `密码还是 ${P}`, `密码应该是 ${P}`, `密码用 ${P}`,
      `密码给你：${P}`, `密码（家里）：${P}`, `密码（${P}）`, `密码是　${P}`, `密码是\n${P}`, `新密码：\n${P}`, `密码：${" ".repeat(300)}${P}`, `账号 \`me\`，密码 \`${P}\``, `"密码": "${P}"`, `**密码**：${P}`, `token 是 ${P}`,
      `API key 为 ${P}`, `the password is ${P}`, `passwords: ${P}`, `\`password\` is ${P}`, `\`token\` 是 \`${P}\``, `“密码”是 ${P}`, `“密码”是“${P}”`, `密码是 “${P} 忘了引号`].map((s): [string, string] => [s, P]),
    ...[`密码是 ${long} 完`, `密码是“${long}”`, `密钥：「${long}」`, `密码是 “${long} 忘了引号`, `密码是${"\n".repeat(90)}${long}`].map((s): [string, string] => [s, P]),
    ["密钥：X7K9-2MQ4-PL8T-W3ZN", "W3ZN"], ["令牌：482913", "482913"], ["密钥：482913-113355-998877", "998877"], ["密钥：qwfpgjluyarstdhn", "qwfp"],
    ["密码 home-2024", "home"], ["the password is home-2024", "home"], ["密码 zeno_2026!", "2026"], ["密码123456", "123456"], ["验证码是 482913", "482913"], ["密码是 482913 月底前有效", "482913"],
    ["密码是 letmein，别外传", "letmein"], ["密码改成 letmein 了", "letmein"], ["密码是：letmein 请改掉", "letmein"], ["token 密码是 letmein", "letmein"],
    ["口令是「芝麻开门」", "芝麻"], ["口令是：「芝麻开门」", "芝麻"], ["口令：芝麻开门，别外传", "芝麻"], ["密码：“芝麻开门”", "芝麻"], ["密码是「芝麻开门」", "芝麻"],
  ];
  for (const [text, secret] of mustGo) {
    expect(redact(text)).not.toContain(secret);
    expect(redact(text)).toContain("[REDACTED]");
  }
  expect(redact(`账号 me，密码是 ${P}，地址不变`)).toBe("账号 me，密码是 [REDACTED]，地址不变"); // the name and the rest stay
  expect(redact(`密码是“${long}”，地址不变`)).toBe("密码是[REDACTED]，地址不变");
});

test("redact: a sentence about passwords and keys stays as it is", () => {
  for (const s of ["密码是什么？", "忘记密码怎么办", "密码错误了，再试一次", "密码是空的", "密码：怎么改？", "口令：怎么改？", "验证码：没收到", "验证码 6 位", "密钥 rotation 要自动", "密钥是 2048 位的", "密码是 sha256 加密的", "密码是 null",
    "token 是 GitHub 的", "token 是 OAuth", "每天 token 是 200000", "token 是 1,234,567", "token 是 120.5k", "token 是 95.5%", "token 是 claude-opus-5 用掉的", "token gpt-5.6-sol 用了多少", "tokens: 怎么算",
    "密码 2026 年改过", "密码 2027-01-01 改过", "密码 10000 人用过", "验证码 2000 元", "密码 v1.0.1 版", "密码：8-64 位", "密码长度：8-64", "密码错误：ECONNREFUSED", "密钥文件：id_ed25519", "密钥：2027-01-01 到期",
    "密钥在 ~/.ssh/id_ed25519", "密码是 https://example.com/a1b2c3d4 里那个", "the password is wrong", "密钥：GitHub Actions 里的", "令牌：Cloudflare 后台生成",
    "密码用 1Password 管理", "密码用 OAuth2", "密码用 HMAC-SHA256 签", "密码用 Keychain 存", "密码用 Turnstile 挡",
    "把“口令”改成“访问密码”", "把「验证码」改成「动态密码」", "把 token 改成“令牌用量”", "密码改成“至少 12 位”", "password-reset-v2", "password.spec.ts:45", "PasswordInput2.tsx"]) expect(redact(s)).toBe(s);
});

test("redact: a long text full of names, or a long run after one, stays fast", () => {
  const K = 100_000;
  for (const s of ["密码是 " + "!".repeat(K) + "a", "token " + ")".repeat(K) + "a", "token,".repeat(K / 6), "密码“".repeat(K / 3), "密码 ".repeat(K), "密码" + "就".repeat(K), "密码\"".repeat(K / 3), "密码：“".repeat(K / 4), "密码：“" + "a1".repeat(K)]) {
    const t0 = performance.now();
    redact(s);
    expect(performance.now() - t0).toBeLessThan(1000);
  }
});

test("redact: ordinary text is left alone", () => {
  for (const s of ["see the FAQ.md section", "AQ. is short", "AWS regions", "https://github.com/o/r/pull/1", "AIza is a prefix"]) expect(redact(s)).toBe(s);
});

test("ownerText: machine-written turns are dropped", () => {
  for (const s of [
    "The following is the Codex agent history whose request action you are assessing.",
    '<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>',
    "<turn_aborted>\nThe user interrupted the previous turn on purpose.\n</turn_aborted>",
    '<artifact-content-authored-by-others x="1"/>\nThis session is being continued from a previous conversation.',
    '<in-app-browser-context source="ambient-ui-state">\nsupplied state\n</in-app-browser-context>',
  ]) expect(ownerText(s)).toBeNull();
  expect(ownerText("改成图标，别留文字")).toBe("改成图标，别留文字");
});

test("ownerText: wrappers are removed and the owner's words kept", () => {
  expect(ownerText('<in-app-browser-context source="x">state</in-app-browser-context>\n把按钮对齐')).toBe("把按钮对齐");
  expect(ownerText("# Files mentioned by the user:\n\n## a.jpg: /tmp/a.jpg\n\n## My request for Codex:\n这张图的边距不对\n")).toBe("这张图的边距不对");
});

test("ownerText: a secret across the length cap is redacted, not cut", () => {
  expect(ownerText("x".repeat(1490) + " " + googleNew)).not.toContain(googleNew.slice(0, 12));
});

test("readers: fleet planner and medic sessions are dropped whole", () => {
  for (const p of ["You place tasks for an AI agent fleet running on several machines.", "You are the Zeno MEDIC on this machine. Something is broken; fix it."]) {
    expect(readCodex(jsonl([codexMsg("user", p), codexMsg("user", "should not appear")]))).toEqual([]);
    expect(readClaude(jsonl([claudeUser(p), claudeUser("should not appear")]), "proj")).toEqual([]);
  }
});

test("readers: the previous AI message is redacted before it is shortened", () => {
  const turns = readCodex(jsonl([codexMsg("assistant", googleNew + " " + "y".repeat(380)), codexMsg("user", "继续做这个功能")]));
  expect(turns).toHaveLength(1);
  expect(turns[0].prev).not.toContain(googleNew.slice(-20));
});

test("collect: a session file that changes only re-sends turns newer than the last read", () => {
  const dir = mkdtempSync(join(tmpdir(), "zeno-learn-"));
  const f = join(dir, "claude", "-home-me-proj", "s.jsonl");
  mkdirSync(join(f, ".."), { recursive: true });
  const cfg = { learn: { claude_dir: join(dir, "claude"), codex_dir: join(dir, "codex") } } as any;
  const ago = (min: number) => new Date(Date.now() - min * 60_000);
  const age = (min: number) => utimesSync(f, ago(min), ago(min));
  writeFileSync(f, JSON.stringify(claudeUser("把按钮对齐")) + "\n");
  age(30);
  expect(collect(cfg).turns).toBe(1);
  appendFileSync(f, JSON.stringify({ type: "system", subtype: "compact_boundary", timestamp: ago(25).toISOString() }) + "\n");
  age(25);
  expect(collect(cfg).turns).toBe(0);
  appendFileSync(f, JSON.stringify({ ...claudeUser("改成图标"), timestamp: ago(20).toISOString() }) + "\n");
  age(20);
  const r = collect(cfg);
  expect(r.turns).toBe(1);
  expect(readFileSync(r.file!, "utf8")).not.toContain("把按钮对齐");
});

test("collect: only what the owner turned down counts as declined, not what Zeno replaced by itself", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zeno-learn-")), created = new Date().toISOString();
  const clean = () => { for (const d of ["tasks", "decisions"]) rmSync(P(d), { recursive: true, force: true }); };
  clean();
  mkdirSync(P("journal"), { recursive: true });
  const proposed = (id: string, title: string, source = "routine:tidy-docs") => writeDoc(P("tasks", "proposed", `${id}.md`), { id, title, agent: "writer", source, created }, "x");
  try {
    proposed("T-0001", "Tidy the docs, first copy");
    proposed("T-0002", "Tidy the docs, second copy");
    expect(supersedeProposed("tidy-docs", "T-0002")).toEqual(["T-0001"]); // the next round is due
    proposed("T-0003", "Rewrite the intro", "followup:T-0009");
    writeDoc(P("decisions", "open", "P-0001.md"), { id: "P-0001", kind: "proposals", items: "T-0002,T-0003", created }, "x");
    expect(resolveProposals("P-0001", "1", "owner(chat)")).toBe(true);
    const queued = (id: string, title: string, extra: Record<string, string>) => writeDoc(P("tasks", "inbox", `${id}.md`), { id, title, agent: "lead", created, ...extra }, "x");
    queued("T-0004", "Draw a logo", { source: "owner@chat", children: "T-0005,T-0006" });
    queued("T-0005", "Pick the colors", { parent: "T-0004" });
    queued("T-0006", "Make ten sketches", { parent: "T-0004" });
    expect(await closeTask("pc", "T-0006")).toBe("cancelled"); // this step they did not want
    expect(await closeTask("pc", "T-0004")).toBe("cancelled"); // and then none of it: the other step goes with it
    const { file } = collect({ learn: { claude_dir: join(dir, "claude"), codex_dir: join(dir, "codex") } } as any, { full: true });
    expect(readFileSync(file!, "utf8").split("\n").filter((l) => l.startsWith("- [hub-rejected]") || l.startsWith("- [hub-cancelled]"))).toEqual([
      "- [hub-rejected] owner declined proposed task: Rewrite the intro (writer)",
      "- [hub-cancelled] owner cancelled task: Draw a logo (lead)",
      "- [hub-cancelled] owner cancelled task: Make ten sketches (lead)",
    ]);
  } finally { clean(); }
});
