// The Worker's text language: HUB_LANG (copied from [owner] language by `zeno cloud deploy`); "en" gives English,
// anything else Simplified Chinese. The env never changes within an isolate, so setting it per entry point is safe.
let en = false;
export const setLang = (lang?: string) => { en = /^en/i.test(lang ?? ""); };
export const L = (english: string, zh: string): string => (en ? english : zh);

/** The time of an alert on the owner's own clock (the zone their notification settings carry), UTC until one is known. */
export function alertTime(tz?: string, now = new Date()): string {
  const show = (timeZone: string) => now.toLocaleString(L("en-GB", "zh-CN"), { timeZone, hour12: false });
  let zone = tz || "UTC", at: string;
  try { at = show(zone); } catch { zone = "UTC"; at = show(zone); }
  return L(`Time: ${at} (${zone})`, `时间：${at}（${zone}）`);
}
