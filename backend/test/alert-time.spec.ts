import { expect, test } from "bun:test";
import { alertTime, setLang } from "../cloud/src/i18n";

test("a security alert tells the time on the owner's own clock, with its zone", () => {
  const at = new Date("2026-12-31T16:30:00Z");
  setLang("en");
  expect(alertTime("America/New_York", at)).toBe("Time: 31/12/2026, 11:30:00 (America/New_York)");
  expect(alertTime("", at)).toContain("(UTC)");
  expect(alertTime("Not/AZone", at)).toContain("16:30:00 (UTC)");
  setLang("zh");
  expect(alertTime("Asia/Shanghai", at)).toBe("时间：2027/1/1 00:30:00（Asia/Shanghai）");
});
