import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appModule, notices, PARTS } from "../../scripts/licenses";
import { LICENSES } from "../../src/state/licenses";

const ROOT = join(import.meta.dir, "../..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8").replace(/\r\n/g, "\n");

test("the notices are up to date: run `bun scripts/licenses.ts`", () => {
  expect(read("THIRD-PARTY-NOTICES.md")).toBe(notices());
  expect(read("src/state/licenses.ts")).toBe(appModule());
});

test("the apps carry Noop's notice in full, as its license asks", () => {
  const noop = LICENSES.find((l) => l.name === "Noop")!;
  expect(noop.text).toBe(read("LICENSE-MIT").trim());
  expect(noop.text).toContain("Copyright (c) 2026 Jason Lee");
  expect(noop.text).toContain("The above copyright notice and this permission notice shall be included in all");
  expect(LICENSES[0]).toMatchObject({ name: "Zeno", license: "AGPL-3.0", url: "https://github.com/EggFine/Zeno", text: read("LICENSE").trim() });
  for (const l of LICENSES) expect(l.text.length).toBeGreaterThan(500);
});

test("every package the apps are built with is listed", () => {
  const listed = PARTS.map((p) => `${p.name} ${p.use}`.toLowerCase()).join("\n");
  for (const name of Object.keys(JSON.parse(read("nsh.json")).dependencies)) {
    expect(listed).toContain(name === "nsh-icon-lucide" ? "lucide" : name);
  }
});
