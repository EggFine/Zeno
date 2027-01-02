/** Settings → Routines: when each runs next and ran last, by this device's clock, and a schedule that names its zone. */
import { expect, test } from "nsh/test";
import { open } from "./open";
import { zoneName } from "../src/state/schedule";

const URL = "http://hub.test:8787";
const at = (days: number, h: number) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h, 0).toISOString(); };
/** The primary's clock is eight hours behind this device's: UTC for a device in Shanghai. */
const offset = -new Date().getTimezoneOffset() - 480, ZONE = zoneName(offset);
const r = (name: string, o: object) => ({ name, title: name, every: "daily 01:00", agent: "lead", prompt: "Look.", enabled: true, ...o });
const routines = [
  r("watch", { last: at(-1, 9), next: at(1, 9), skipped: "nothing-new" }),
  r("off", { enabled: false, last: at(-1, 9) }),
  r("hourly", { every: "1h" }),
];
async function routinesPage(o: { width: number; height: number }, old = false) {
  let current: Record<string, any> = {};
  const view = () => ({ current, effective: { agents: [{ id: "lead", clis: ["claude"] }], autonomy: "assisted", max_parallel: 2, work: {}, routines: old ? routines.map(({ last: _, next: __, ...x }: any) => x) : routines, ...(old ? {} : { utc_offset: offset }) }, options: { clis: [], autonomy: [] } });
  const app = await open("../App.tsx", { storage: { "hub.lang": "en", "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, ...o, network: {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
    [`GET ${URL}/api/settings`]: () => ({ body: view() }),
    [`PUT ${URL}/api/settings`]: (q: any) => { current = { ...current, ...JSON.parse(q.body ?? "{}") }; return { body: view() }; },
  } } as any);
  const phone = o.width < 600;
  await app.waitFor(phone ? "id:page-team-open" : "id:user-menu");
  await app.press(phone ? "id:page-team-open" : "id:user-menu");
  if (!phone) await app.press("id:settings");
  const tab = phone ? "id:settings-section-routines" : "id:settings-tab-routines";
  await app.waitFor(tab); await app.press(tab);
  await app.waitFor(phone ? "id:routine-row-watch" : "id:routine-edit-watch");
  return app;
}

test("wide: next and last run, why nothing was started, and the zone of a clock time", async () => {
  const app = await routinesPage({ width: 1200, height: 760 });
  expect(app.shows("id:routine-times-watch >> text:Next tomorrow 09:00")).toBe(true);
  expect(app.shows("id:routine-times-watch >> text:Last yesterday 09:00, nothing new")).toBe(true);
  expect(app.shows("id:routine-times-off >> text:Last yesterday 09:00")).toBe(true);
  expect(app.count("id:routine-times-hourly")).toBe(0);
  expect(app.shows(`id:every-watch >> text:Daily 01:00 ${ZONE}`)).toBe(true);
  expect(app.shows("id:every-hourly >> text:Hourly")).toBe(true);
  // another schedule: the next run reported is of the old one
  await app.press("id:every-watch"); await app.press("id:every-watch-1h");
  await app.waitFor("id:every-watch >> text:Hourly");
  expect(app.count("id:routine-times-watch >> text:/^Next/")).toBe(0);
  expect(app.shows("id:routine-times-watch >> text:Last yesterday 09:00, nothing new")).toBe(true);
  // where the time is set, it says what that is here
  await app.press("id:routine-edit-off"); await app.waitFor("id:routine-here");
  expect(app.shows(`text:By ${ZONE}, so 09:00 on this device`)).toBe(true);
  await app.press("id:routine-when"); await app.press("id:routine-when-interval");
  expect(app.count("id:routine-here")).toBe(0);
});

test("phone: the row and the page of a routine say the same", async () => {
  const app = await routinesPage({ width: 390, height: 844 });
  expect(app.shows("id:routine-times-watch >> text:Next tomorrow 09:00")).toBe(true);
  expect(app.shows("id:routine-times-watch >> text:Last yesterday 09:00, nothing new")).toBe(true);
  await app.press("id:routine-row-watch"); await app.waitFor("id:phone-routine");
  expect(app.count("text:/Next tomorrow 09:00, Last yesterday 09:00, nothing new$/")).toBe(1);
  expect(app.shows(`text:Daily 01:00 ${ZONE}`)).toBe(true);
});

test("a server that does not send the times yet: the schedule alone, as before", async () => {
  const app = await routinesPage({ width: 1200, height: 760 }, true);
  expect(app.count("id:routine-times-watch")).toBe(0);
  expect(app.shows("id:every-watch >> text:Daily 01:00")).toBe(true);
});
