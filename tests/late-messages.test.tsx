// What came in while the app was away. A message with an earlier time than the newest there was lands above it: it stays unread until it
// was on screen itself. What came in together is told in one notification, and what one answer does not hold is fetched bit by bit.
import { expect, test } from "nsh/test";
import { open } from "./open";
import { isRead, markRead, type MessageReadState, readElsewhere, unreadEvents } from "../src/state/read";

const URL = "http://hub.test:8787";
type Event = { id: string; ts: string; from: string; kind: string; text: string; ref?: string; options?: string[]; channel?: string };
const at = (min: number, n = 0) => new Date(Date.now() + min * 60_000 + n).toISOString();
const notice = (id: string, min: number, more: Partial<Event> = {}): Event => ({ id, ts: at(min), from: "lead@pc", kind: "notice", text: `Message ${id}`, ...more });

/** A server as the Worker answers, `most` messages at a time. Lines of `log` come in only by catching up: no socket opens in a test. */
function server(log: Event[], most = 300) {
  const asked: string[] = [];
  let current: object = {};
  const feed = (r: { url: string }): object => {
    if (self.down) return { status: 503, body: {} };
    const q = new URLSearchParams(r.url.split("?")[1] ?? ""), after = q.get("after"), since = q.get("since") ?? "", before = Number(q.get("before"));
    asked.push(r.url.split("?")[1] ?? "");
    if (after && before) { const from = Math.max(Number(after), before - 1 - most); return { body: { events: log.slice(from, before - 1), ...(from > Number(after) ? { more: from + 1 } : {}) } }; }
    const seq = log.length, late = after ? log.slice(Math.max(Number(after), seq - most)) : [];
    const inTime = log.filter((e) => e.ts > since).sort((a, b) => (a.ts < b.ts ? -1 : 1)).slice(-most);
    return { body: { events: log.filter((e) => late.includes(e) || inTime.includes(e)), seq, ...(after && seq - Number(after) > most ? { more: seq - most + 1 } : {}) } };
  };
  const self = { down: false, log, asked, prefs: (p: object) => { current = { notify_prefs: p }; }, network: {
    [`GET ${URL}/api/feed`]: feed, [`GET ${URL}/api/feed?*`]: feed,
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [{ host: "pc", caps: [], primary: true, clis: ["claude"], accounts: [{ cli: "claude", name: "work", state: "ok" }] }] } },
    [`GET ${URL}/api/settings`]: () => ({ body: { current, effective: { agents: [], routines: [], max_parallel: 2 }, options: { clis: [], autonomy: [] } } }),
  } };
  return self;
}
type Shown = { id: string; title: string; body: string };
async function start(s: ReturnType<typeof server>, o: { storage?: Record<string, string>; height?: number } = {}) {
  const shown: Shown[] = [], closed: string[] = [];
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", ...o.storage }, network: s.network as any, width: 1200, height: o.height ?? 800, platform: "macos",
    modules: { nsh: { "host.available": false /* an installed app, no web page */, "Notifications.permission": () => "granted", "Notifications.show": (n: Shown) => { shown.push(n); return true; }, "Notifications.close": (id: string) => { closed.push(id); }, "Notifications.setBadge": () => {} } } });
  return { app, shown, closed };
}
type App = Awaited<ReturnType<typeof start>>["app"];
const record = (app: App): Partial<MessageReadState> => JSON.parse(app.storage()[`hub.read:${URL}`] ?? "{}");
/** The count beside the conversation's name. */
const unread = (app: App) => (app.count("id:channel-unread") ? app.texts("id:channel-unread").join("") : "");
const long = (n: number, from: number) => Array.from({ length: n }, (_, i) => notice(`old-${i}`, from + i));

test("the read record: what came in late is unread until it was seen itself", () => {
  const late = notice("late", -60), later = notice("later", -10), mine = { ...notice("mine", -5), kind: "owner" };
  const all: MessageReadState = { through: at(-1), ids: [], late: ["late"] };
  expect(unreadEvents([late, later, mine], all).map((e) => e.id)).toEqual(["late"]);
  expect([isRead(late, all), isRead(later, all)]).toEqual([false, true]);
  expect(markRead(all, [late, later])).toBe(all); // what is read below it says nothing of it
  const seen = markRead(all, [late], true);
  expect([isRead(late, seen), seen.late, unreadEvents([late], seen)]).toEqual([true, [], []]);
});

test("read on another device: the owner wrote there after it, or about it", () => {
  const e = notice("a", -60), card = notice("b", -60, { ref: "D-0001" }), said = (o: Partial<Event>) => ({ ...notice("o", -5), kind: "owner", ...o });
  expect([readElsewhere(e, [said({})]), readElsewhere(e, [said({ channel: "web" })]), readElsewhere(e, [said({ ref: "D-0001" })]), readElsewhere(e, [notice("n", -5)]), readElsewhere(e, [])]).toEqual([true, false, false, false, false]);
  expect([readElsewhere(card, [said({ ref: "D-0001" })]), readElsewhere({ ...e, channel: "web" }, [said({ channel: "web" })])]).toEqual([true, true]);
});

test("a message that came in late is unread, though the conversation is open at its end, until it is scrolled to", async () => {
  const s = server(long(40, -400)), { app } = await start(s);
  await app.waitFor("text:Message old-39");
  await app.waitUntil(() => record(app).ids?.length === 40);
  s.log.push(notice("late", -395), notice("new", -1));
  await app.waitFor("text:Message new", { timeout: 15_000 });
  await app.waitUntil(() => !!record(app).ids?.includes("new")); // at the end, what stands there is read
  expect([unread(app), record(app).late]).toEqual(["1", ["late"]]);
  await app.scroll("id:timeline", -20_000);
  await app.waitFor("text:Message late");
  await app.waitUntil(() => unread(app) === "");
});

test("a message that came in late and stands on screen is read there", async () => {
  const s = server([notice("one", -30), notice("two", -20)]), { app } = await start(s);
  await app.waitFor("text:Message two");
  s.log.push(notice("late", -25));
  await app.waitFor("text:Message late", { timeout: 15_000 });
  await app.waitUntil(() => !!record(app).ids?.includes("late"));
  expect(unread(app)).toBe("");
});

test("late messages above the screen stay unread while the end is on it", async () => {
  const s = server(long(40, -400)), { app } = await start(s);
  await app.waitFor("text:Message old-39");
  await app.waitUntil(() => record(app).ids?.length === 40);
  await app.wait(1000); // the list has told what stands on screen
  // as many as fill the places that were on screen, and now stand above it
  s.log.push(...Array.from({ length: 10 }, (_, i) => ({ ...notice(`late-${i}`, 0), ts: new Date(Date.parse(s.log[24]!.ts) + 10_000 + i * 1000).toISOString() })));
  await app.waitUntil(() => record(app).late?.length === 10, { timeout: 15_000 });
  await app.wait(2500);
  expect([unread(app), record(app).late?.length]).toEqual(["10", 10]);
  await app.scroll("id:timeline", -700);
  await app.waitUntil(() => (record(app).late?.length ?? 10) < 10);
});

test("a late message in a channel is read on screen there, also when the channel has as many rows as the view before", async () => {
  const channel = { slug: "web", name: "Web", goal: "g", status: "active", created: at(-900), last_activity: at(-5), stale: false, count: 0, items: [], refs: [] };
  const s = server([...Array.from({ length: 4 }, (_, i) => notice(`main-${i}`, -60 + i)), notice("w1", -50, { channel: "web" }), notice("w3", -30, { channel: "web" })]);
  Object.assign(s.network, { [`GET ${URL}/api/channels`]: { body: { channels: [channel] } }, [`GET ${URL}/api/channels/feed?*`]: () => ({ body: { events: s.log.filter((e) => e.channel === "web") } }) });
  const { app } = await start(s);
  await app.waitFor("text:Message main-3");
  await app.waitUntil(() => (record(app).ids?.length ?? 0) >= 4);
  s.log.push(notice("w2", -40, { channel: "web" }));
  await app.waitUntil(() => !!record(app).late?.includes("w2"), { timeout: 15_000 });
  await app.press("id:channel-picker"); await app.press("id:channel-web");
  await app.waitFor("text:Message w2");
  await app.waitUntil(() => !!record(app).ids?.includes("w2"));
});

test("everything marked as read while the server is out of reach: what comes late after that is unread, what was there is not", async () => {
  const s = server(long(40, -400)), { app } = await start(s);
  await app.waitFor("text:Message old-39");
  await app.waitUntil(() => record(app).ids?.length === 40);
  await app.press("id:toggle-read-old-39");
  await app.waitFor("id:channel-unread");
  s.down = true;
  await app.press("id:channel-picker"); await app.press("id:read-all");
  await app.waitUntil(() => !!record(app).through);
  const storage = app.storage();
  app.dispose();
  s.down = false;
  s.log.push(notice("late", -395));
  const again = (await start(s, { storage })).app;
  await again.waitUntil(() => unread(again) === "1");
  expect(record(again).late).toEqual(["late"]);
});

test("a message from before everything was marked as read, but sent on only while the app was closed, is unread", async () => {
  const s = server(long(40, -400)), { app } = await start(s);
  await app.waitFor("text:Message old-39");
  await app.waitUntil(() => record(app).ids?.length === 40);
  await app.press("id:toggle-read-old-39");
  await app.waitFor("id:channel-unread");
  await app.press("id:channel-picker"); await app.press("id:read-all");
  await app.waitUntil(() => record(app).seq === 40);
  const storage = app.storage();
  app.dispose();
  s.log.push(notice("late", -395));
  const again = (await start(s, { storage })).app;
  await again.waitUntil(() => unread(again) === "1");
});

test("what came in while the app was not in front makes one notification, without what was answered or read elsewhere; an open card has its own", async () => {
  const s = server([notice("one", -30)]), { app, shown, closed } = await start(s);
  await app.waitFor("text:Message one");
  await app.setLifecycle("background");
  const card = (ref: string, min: number): Event => ({ ...notice(ref, min, { ref }), kind: "decision", text: `Ship ${ref}?`, options: ["A: Yes", "B: No"] });
  s.log.push(notice("read", -45), { ...notice("o1", -3), from: "owner", kind: "owner", text: "Thanks" }, card("D-0001", -44), { ...notice("o2", -2), from: "owner", kind: "owner", text: "D-0001 A", ref: "D-0001" },
    notice("late", -40), card("D-0002", -39), notice("new", -1));
  await app.waitUntil(() => shown.length > 1, { timeout: 15_000 });
  await app.wait(4000); // another look at the server has been
  expect(shown.map(({ id, title, body }) => [id, title, body])).toEqual([["zeno:many", "2 new messages", "Message new"], ["D-0002", "Needs your call", "Ship D-0002?"]]);
  s.log.push({ ...notice("o3", -1), from: "owner", kind: "owner", text: "D-0002 B", ref: "D-0002" }); // answered on another device
  await app.waitUntil(() => closed.includes("D-0002"), { timeout: 15_000 });
  expect(closed).toEqual(["D-0002"]);
  s.log.push(notice("late2", -41)); // one by itself, late too
  await app.waitUntil(() => shown.length > 2, { timeout: 15_000 });
  expect(shown[2]).toMatchObject({ id: "zeno:notice", title: "Zeno", body: "Message late2" });
  await app.setLifecycle("active");
  await app.waitUntil(() => closed.includes("zeno:many"));
});

test("no notification while the app is in front, of a kind the owner turned off, or of what the owner said", async () => {
  const s = server([notice("one", -30)]), { app, shown } = await start(s);
  await app.waitFor("text:Message one");
  s.log.push(notice("late", -40));
  await app.waitFor("text:Message late", { timeout: 15_000 });
  s.prefs({ kinds: { result: false } });
  await app.setLifecycle("background");
  s.log.push(notice("late2", -41), { ...notice("o1", -2), from: "owner", kind: "owner", text: "Hello" });
  await app.waitUntil(() => s.asked.at(-1)!.includes("after=4"), { timeout: 15_000 });
  await app.wait(1500);
  expect(shown).toEqual([]);
});

test("more than one answer holds came in: the rest is fetched step by step, once the app is in front", async () => {
  const s = server(long(5, -400), 10), { app, shown } = await start(s);
  await app.waitFor("text:Message old-4");
  await app.setLifecycle("background");
  s.log.push(...Array.from({ length: 34 }, (_, i) => notice(`gap-${i}`, -300 + i)));
  const parts = () => s.asked.filter((q) => q.includes("before="));
  await app.waitUntil(() => s.asked.at(-1)!.includes("after=39"), { timeout: 15_000 });
  await app.waitUntil(() => shown.length > 0);
  expect(shown.map((n) => n.title)).toEqual(["10+ new messages"]);
  expect(parts()).toEqual([]); // nobody looks: nothing more is asked for
  await app.setLifecycle("active");
  await app.waitUntil(() => parts().length === 3);
  await app.waitUntil(() => s.asked.length > 0 && !parts().slice(3).length);
  expect(parts()).toEqual(["after=5&before=30", "after=5&before=20", "after=5&before=10"]);
  await app.scroll("id:timeline", -40_000);
  for (const id of ["old-4", "gap-0"]) await app.waitFor(`text:Message ${id}`);
  await app.scroll("id:timeline", 1200);
  await app.waitFor("text:/Message gap-1[0-9]/");
});

test("the app leaves the front while the rest is fetched: what was told is not told again", async () => {
  const s = server(long(5, -400), 10), feed = (s.network as any)[`GET ${URL}/api/feed?*`];
  let parts = 0, away: () => Promise<unknown> = async () => {};
  (s.network as any)[`GET ${URL}/api/feed?*`] = async (r: { url: string }) => { if (r.url.includes("before=") && ++parts === 1) await away(); return feed(r); };
  const { app, shown } = await start(s);
  away = () => app.setLifecycle("background");
  await app.waitFor("text:Message old-4");
  await app.waitUntil(() => record(app).ids?.length === 5);
  await app.setLifecycle("background");
  s.log.push(...Array.from({ length: 34 }, (_, i) => notice(`gap-${i}`, -300 + i)));
  await app.waitUntil(() => shown.length > 0, { timeout: 15_000 });
  await app.setLifecycle("active");
  await app.waitUntil(() => parts > 0, { timeout: 15_000 });
  await app.wait(3000);
  expect(shown.map((n) => n.title)).toEqual(["10+ new messages"]);
  expect(unread(app)).toBe("20"); // the newest ten and the part that came
});
