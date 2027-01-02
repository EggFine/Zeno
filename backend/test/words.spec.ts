/** One word for one thing: the words the app gave up must not come back into what it shows. The list says what to write instead. */
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
const files = ["App.tsx", ...readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" }).map((f) => `src/${f.replaceAll("\\", "/")}`).filter((f) => /\.tsx?$/.test(f))];
/** What the app no longer says in Chinese, and what it says for it. */
const ZH: [RegExp, string][] = [
  [/机器(?!人)/, "电脑（负责调度的那台叫主机）"], [/拍板|决策/, "等你决定"], [/\bAgents?\b/, "成员"], [/审查/, "评审"], [/聊天记录|和团队说话/, "会话"], [/Pull Requests?/, "PR"],
  [/新增|新建/, "添加"], [/账号与连接/, "账号"], [/允许名单/, "IP 白名单"], [/Squash 合并/, "合并"], [/心跳/, "最近在线"], [/运行中|没做成/, "进行中、失败"], [/[0-9}](?:分钟|小时|天)前/, "数字和字之间留空格"],
];
/** The words people search the settings by: the old ones keep finding what they found. */
const searched = /^\s*(?:parallel|rules|github|discord|version|members|commands|routines|storage|slack|claude|mcp|account|notify|licenses): "/;

test("the app says the same thing with the same word", () => {
  const back = files.flatMap((file) => readFileSync(join(root, file), "utf8").split("\n").flatMap((line, i) => {
    if (searched.test(line) || /^\s*(?:\/\/|\/?\*)/.test(line)) return [];
    return [...line.matchAll(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)].map((m) => m[0]).filter((text) => /[\u4e00-\u9fff]/.test(text)).flatMap((text) => {
      // what a pull request or a report in the demo says is its author's
      const hit = ZH.find(([old]) => old.test(text));
      return hit && !(file.endsWith("demo.ts") && text.length > 60) ? [`${file}:${i + 1}: ${text.slice(0, 90)} → ${hit[1]}`] : [];
    });
  }));
  expect(back).toEqual([]);
});

test("in English a computer is a computer, and who works is a member", () => {
  // L("…", …), L(`…`, …), and a long text on a line of its own; not inside ${…}, and not what a pull request in the demo or a license says
  const old = /\b(?:[Mm]achines?|an agent|[Aa]gents? (?:is|are|on|has|have)|[Ee]very agent)\b/;
  const back = files.filter((f) => !f.endsWith("demo.ts") && !f.endsWith("licenses.ts") && !f.startsWith("src/ui/")).flatMap((file) => readFileSync(join(root, file), "utf8").split("\n").flatMap((line, i) => {
    if (searched.test(line) || /^\s*(?:\/\/|\/?\*)/.test(line)) return [];
    const texts = [...line.matchAll(/\bL\(\s*("(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)/g)].map((m) => m[1]!);
    const alone = /^\s*(?:hint=\{L\()?("(?:[^"\\]|\\.)*"),\s*$/.exec(line);
    return [...texts, ...(alone ? [alone[1]!] : [])].filter((text) => old.test(text.replace(/\$\{[^}]*\}/g, ""))).map((text) => `${file}:${i + 1}: ${text.slice(0, 90)}`);
  }));
  expect(back).toEqual([]);
});
