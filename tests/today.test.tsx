/** The layout: today's page takes one thing at a time, the pages in the column at the left, the conversation at the right. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";
const ts = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const card = (ref: string, min: number, question: string, options: string[], over = {}) => ({ id: ref, ts: ts(min), from: "hub", kind: "decision", ref, text: question, options, ...over });
const host = { host: "studio", caps: ["os:macos"], primary: true, seen: ts(0), busy: 1, stats: { loadRatio: 0.3, cores: 8, memFreePct: 40, diskFreeGB: 90, diskFreePct: 50 }, clis: ["claude"], accounts: [{ cli: "claude", name: "default", state: "ok" }], running: [], recent: [] };
const active = { id: "T-0007", title: "Draft the post", agent: "dev", host: "studio", state: "active", started: ts(5), activity: { at: ts(0), step: "Write: post.md", steps: 3, plan: [{ text: "Outline", state: "done" }, { text: "Draft", state: "active" }, { text: "Check links", state: "todo" }] } };
const WIDE = { width: 1280, height: 820, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;

function start(o: { events?: any[]; decisions?: any[]; status?: any; net?: any; size?: typeof WIDE | typeof PHONE; posts?: any[] } = {}) {
  const status = { tasks: {}, active: [active], decisions: o.decisions ?? [], recent: [], hosts: [host], ...o.status };
  return open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, ...(o.size ?? WIDE),
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: o.events ?? [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } }, [`GET ${URL}/api/status`]: { body: status },
      [`GET ${URL}/api/settings`]: { status: 500 }, [`GET ${URL}/api/tasks?*`]: { body: { tasks: [], total: 0 } },
      [`GET ${URL}/api/tasks/get?*`]: { body: { ...active, request: "Write a launch post", runs: [] } },
      [`POST ${URL}/api/messages`]: (r: any) => { const m = JSON.parse(r.body); o.posts?.push(m); return { body: { id: `o${m.client_id}`, ts: ts(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, client_id: m.client_id } }; },
      ...o.net,
    },
  } as any);
}
const first = card("D-0001", 30, "Upgrade now?\n\nIt changes the lock file.\n\nRecommended: B", ["A: Later", "B: Upgrade"]);
const second = card("D-0002", 20, "Which name?\n\nBoth are free. Recommended: A", ["A: Zeno", "B: Zenon"], {});
/** A card takes no answer in its first moment on the page. */
const settled = (app: { wait: (ms: number) => Promise<unknown> }) => app.wait(450);
const open2 = [{ id: "D-0001", kind: "decision", question: "Upgrade now?", held: true }, { id: "D-0002", kind: "decision", question: "Which name?", task: "T-0007", held: true }];

test("the newest thing comes first; the others are a press away, round and round, by button and by key", async () => {
  const app = await start({ events: [first, second], decisions: open2 });
  await app.waitFor("id:ask-card-D-0002");
  expect([app.texts("id:focus-nth")[0], app.texts("id:page-today-count")[0]]).toEqual(["1 of 2", "2"]);
  expect(app.count("id:ask-card-D-0001")).toBe(0);
  expect(app.shows("id:focus-body >> text:Both are free.")).toBe(true); // which one is recommended, its option says
  await app.press("id:focus-next");
  await app.waitFor("id:ask-card-D-0001");
  expect([app.texts("id:focus-nth")[0], app.texts("id:focus-title")[0]]).toEqual(["2 of 2", "Upgrade now?"]);
  expect(app.shows("id:focus-body >> text:It changes the lock file.")).toBe(true);
  expect(app.shows("text:/Recommended: B/")).toBe(false); // its option says so
  await app.keyboard.press("j"); await app.waitFor("id:ask-card-D-0002");
  await app.keyboard.press("k"); await app.waitFor("id:ask-card-D-0001");
});

test("number keys answer the card on the page, and only there", async () => {
  const posts: any[] = [], app = await start({ events: [first, second], decisions: open2, posts });
  await app.waitFor("id:ask-card-D-0002");
  await app.press("id:page-tasks-open"); await app.waitFor("id:task-search");
  await app.keyboard.press("1"); await app.wait(200);
  expect(posts).toEqual([]);
  // j first brings the card back to the screen
  await app.keyboard.press("j"); await app.waitFor("id:ask-card-D-0002"); await settled(app);
  await app.keyboard.press("2");
  await app.waitUntil(() => posts.length === 1);
  expect(posts[0]).toMatchObject({ text: "D-0002 B" });
  await app.waitFor("id:ask-card-D-0001");
});

test("a card's task is a press away; another idea goes to the conversation as a reply", async () => {
  const posts: any[] = [], app = await start({ events: [first, second], decisions: open2, posts });
  await app.waitFor("id:ask-task-D-0002"); await app.press("id:ask-task-D-0002"); await app.waitFor("id:task-page");
  await app.press("label:Back to Today");
  await app.press("id:other-D-0002");
  await app.type("id:composer", "Ask the designer"); await app.submit("id:composer");
  await app.waitUntil(() => posts.length === 1);
  expect(posts[0]).toMatchObject({ text: "Ask the designer", reply_to: "D-0002" });
});

test("a question older than what this device holds still shows, and can be answered in words or left to the team", async () => {
  const posts: any[] = [], app = await start({ decisions: [open2[0]], posts });
  await app.waitFor("id:ask-card-D-0001");
  expect(app.texts("id:focus-title")[0]).toBe("Upgrade now?");
  expect(app.count("id:opt-D-0001-A")).toBe(0);
  await settled(app); await app.press("id:ignore-D-0001");
  await app.waitUntil(() => posts.length === 1);
  await app.waitFor("id:all-clear");
});

test("a card answered in other words leaves the page though its message stays; one that just came waits for no list", async () => {
  const app = await start({ events: [first, card("D-0009", 1, "Just asked?", ["A: Yes", "B: No"])], decisions: [] });
  await app.waitFor("id:ask-card-D-0009");
  expect([app.count("id:focus-nth"), app.texts("id:page-today-count")[0]]).toEqual([0, "1"]);
});

test("the column: each page is one press away and marked; settings and reports take the whole width", async () => {
  const app = await start({ events: [first], decisions: [open2[0]] });
  await app.waitFor("id:today");
  expect(app.count("id:tabs")).toBe(0);
  for (const [page, sign, beside] of [["tasks", "id:task-search", true], ["prs", "id:prs-page", true], ["reports", "id:reports-empty", false], ["search", "id:chat-search-field", true], ["team", "id:settings-nav", false], ["today", "id:ask-card-D-0001", true]] as const) {
    await app.press(`id:page-${page}-open`); await app.waitFor(sign);
    expect([page, app.accessibility(`id:page-${page}-open`)?.selected, app.shows("id:talk")]).toEqual([page, true, beside]);
  }
});

test("the conversation folds away for more room and comes back with what was typed", async () => {
  const app = await start({ events: [first] });
  await app.type("id:composer", "half a thought");
  await app.keyboard.press("mod+b");
  await app.waitUntil(() => !app.shows("id:talk"));
  await app.press("id:talk-show");
  await app.waitFor("id:talk");
  expect(app.value("id:composer")).toBe("half a thought");
  // mod+k brings it back too, ready to type
  await app.keyboard.press("mod+b"); await app.waitUntil(() => !app.shows("id:talk"));
  await app.keyboard.press("mod+k"); await app.waitFor("id:talk >> id:composer");
});

test("while a task is open its own talk takes the column; the team's is back with the next page", async () => {
  const posts: any[] = [], app = await start({ events: [first, { id: "m1", ts: ts(3), from: "dev@studio", kind: "notice", ref: "T-0007", thread: true, text: "The outline is ready" }], posts });
  await app.press("id:doing-T-0007");
  await app.waitFor("id:task-talk >> text:The outline is ready");
  expect([app.count("id:composer"), app.texts("id:talk-title")[0], app.texts("id:task-step")[0]]).toEqual([0, "About this task", "Step 2 of 3"]);
  await app.keyboard.press("mod+k"); // the box at hand is the task's
  await app.type("id:task-composer", "Shorter, please"); await app.press("id:task-send");
  await app.waitUntil(() => posts.length === 1);
  expect(posts[0]).toMatchObject({ text: "Shorter, please", reply_to: "T-0007", thread: true });
  await app.press("id:page-today-open");
  await app.waitFor("id:talk >> id:composer");
  expect(app.texts("id:talk-title")[0]).toBe("Talk to the team");
});

test("the conversation's head narrows it to a channel and back", async () => {
  const channel = { slug: "launch", name: "Launch", goal: "Ship it", status: "active", last_activity: ts(2), created: ts(900), stale: false, count: 1, refs: [], items: [] };
  const app = await start({ events: [{ id: "a1", ts: ts(4), from: "dev@studio", kind: "notice", text: "For everyone" }], net: {
    [`GET ${URL}/api/channels`]: { body: { channels: [channel] } }, [`GET ${URL}/api/channels?*`]: { body: { channels: [channel] } },
    [`GET ${URL}/api/channels/feed?*`]: { body: { events: [{ id: "c1", ts: ts(2), from: "dev@studio", kind: "notice", channel: "launch", text: "Only about the launch" }] } },
  } });
  await app.waitFor("text:For everyone");
  await app.press("id:channel-picker"); await app.waitFor("id:channel-launch"); await app.press("id:channel-launch");
  await app.waitFor("text:Only about the launch");
  expect([app.texts("id:talk-title")[0], app.shows("text:For everyone")]).toEqual(["# Launch", false]);
  await app.press("id:channel-picker"); await app.press("id:channel-main");
  await app.waitFor("text:For everyone");
});

test("phone: four tabs, the numbers on them, and the way from a question in the chat to its answer", async () => {
  const posts: any[] = [], app = await start({ events: [first], decisions: [open2[0]], size: PHONE, posts });
  await app.waitFor("id:ask-card-D-0001");
  expect([app.count("id:rail"), app.texts("id:page-today-count")[0]]).toEqual([0, "1"]);
  await app.press("id:page-chat-open"); await app.waitFor("id:go-D-0001");
  expect(app.accessibility("id:page-today-open")?.selected).toBe(false);
  await app.press("id:go-D-0001"); await app.waitFor("id:page-today");
  expect(app.accessibility("id:page-today-open")?.selected).toBe(true);
  await settled(app); await app.press("id:opt-D-0001-B");
  await app.waitUntil(() => posts.length === 1, { timeout: 8000 });
  await app.waitUntil(() => app.count("id:page-today-count") === 0);
  await app.press("id:page-chat-open"); await app.waitFor("id:replied-D-0001");
  expect(app.texts("id:replied-D-0001")[0]).toMatch(/Upgrade/);
  // what was decided can be read again
  await app.press("id:ask-open-D-0001"); await app.waitFor("id:ask-record-D-0001");
});

test("without the conversation on screen, whose message box says so, today tells of a lost connection", async () => {
  const down = { status: 503, body: {} }, net = { [`GET ${URL}/api/feed`]: down, [`GET ${URL}/api/feed?*`]: down, [`GET ${URL}/api/status`]: down };
  // with nothing read yet the page is about that alone, and says it once
  const phone = await start({ size: PHONE, net });
  await phone.waitFor("text:/The server has a problem/", { timeout: 15000 });
  expect(phone.count("id:today-connection")).toBe(0);
  phone.dispose();
  // with the team on the page, a line over it says so
  let up = true;
  const live = (path: string, body: unknown) => ({ [`GET ${URL}/api/${path}`]: () => (up ? { body } : down) });
  const wide = await start({ net: { ...live("feed", { events: [] }), ...live("feed?*", { events: [] }), ...live("status", { tasks: {}, active: [active], decisions: [], recent: [], hosts: [host] }) } });
  await wide.waitFor("id:doing-T-0007");
  up = false;
  await wide.waitFor("text:/Can’t reach|The server has a problem/", { timeout: 20000 });
  expect(wide.count("id:today-connection")).toBe(0); // the message box beside it says so
  await wide.keyboard.press("mod+b");
  await wide.waitFor("id:today-connection", { timeout: 20000 });
});

test("phone: an address that is not on the allow-list is named, to be copied", async () => {
  const app = await start({ size: PHONE, net: Object.fromEntries(["feed", "feed?*", "status"].map((p) => [`GET ${URL}/api/${p}`, { status: 403, body: { error: "ip_blocked", ip: "203.0.113.9" } }])) });
  await app.waitFor("id:today-connection", { timeout: 15000 });
  expect(app.shows("text:/203\\.0\\.113\\.9/")).toBe(true);
});

test("a task's Done and Cancel are in reach at every width, once: in the page beside its talk, else in the bar", async () => {
  const said = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, ts: ts(60 * 26 - i), from: "dev@studio", kind: "notice", ref: "T-0007", thread: true, text: `Said ${i}` }));
  const app = await start({ events: said });
  await app.waitFor("id:doing-T-0007");
  await app.press("id:doing-T-0007"); await app.waitFor("id:task-talk");
  const both = () => [app.count("id:finish-task"), app.count("id:cancel-task")];
  expect(both()).toEqual([1, 1]);
  // without room beside the page, or with the conversation folded away, the talk is in the page and opens at its end
  await app.setViewport(900, 820); await app.waitFor("id:page-title-folded");
  expect(both()).toEqual([1, 1]);
  await app.scroll("id:task-page", -20000); await app.waitUntil(() => !app.shows("id:page-title-folded"));
  expect(both()).toEqual([1, 1]);
  await app.setViewport(1280, 820); await app.waitFor("id:task-talk");
  await app.keyboard.press("mod+b"); await app.waitUntil(() => !app.shows("id:talk"));
  expect(both()).toEqual([1, 1]);
});

test("an answer can be taken back where it was given; the card that takes its place takes no answer at first", async () => {
  const posts: any[] = [], app = await start({ events: [first, second], decisions: open2, posts });
  await app.waitFor("id:ask-card-D-0002"); await settled(app);
  await app.press("id:opt-D-0002-A"); await app.waitFor("id:ask-card-D-0001");
  await app.press("id:opt-D-0001-A"); // the second press of a double one
  expect([app.count("id:ask-card-D-0001"), app.texts("id:today-undo")[0]]).toEqual([1, "Chose “Zeno”Undo"]);
  await app.press("id:today-undo-press"); await app.waitFor("id:ask-card-D-0002");
  await app.waitUntil(() => app.count("id:today-undo") === 0); // it fades
  expect(posts).toEqual([]);
  await settled(app); await app.press("id:opt-D-0002-B"); await app.waitFor("id:today-undo");
  await app.waitUntil(() => posts.length === 1, { timeout: 8000 });
  expect(posts[0]).toMatchObject({ text: "D-0002 B" });
  await app.waitUntil(() => app.count("id:today-undo") === 0);
});

test("an answer that does not get through brings its card back to the front, to send again or answer otherwise", async () => {
  let down = true;
  const posts: any[] = [], app = await start({ events: [first, second], decisions: open2, net: {
    [`POST ${URL}/api/messages`]: (r: any) => { if (down) return { status: 503, body: {} }; const m = JSON.parse(r.body); posts.push(m); return { body: { id: `o${m.client_id}`, ts: ts(0), from: "owner", kind: "owner", text: m.text, client_id: m.client_id } }; },
  } });
  await app.press("id:focus-next"); await app.waitFor("id:ask-card-D-0001"); await settled(app);
  await app.press("id:opt-D-0001-B"); await app.waitFor("id:ask-card-D-0002");
  expect([app.count("id:replied-D-0001"), app.texts("id:going-D-0001")[0]]).toEqual([0, "Chose “Upgrade”, sending"]); // the conversation beside it
  await app.waitFor("id:unsent-D-0001", { timeout: 8000 });
  expect([app.texts("id:focus-nth")[0], app.texts("id:page-today-count")[0], app.count("id:going-D-0001")]).toEqual(["1 of 2", "2", 0]);
  expect(app.shows("text:Not sent: Upgrade")).toBe(true);
  down = false;
  await app.press("id:resend-D-0001"); await app.waitUntil(() => posts.length === 1);
  expect(posts[0]).toMatchObject({ text: "D-0001 B" });
  await app.waitFor("id:replied-D-0001");
});

test("another answer takes the place of one that did not get through", async () => {
  let down = true;
  const posts: any[] = [], app = await start({ events: [first], decisions: [open2[0]], net: {
    [`POST ${URL}/api/messages`]: (r: any) => { if (down) return { status: 503, body: {} }; const m = JSON.parse(r.body); posts.push(m); return { body: { id: `o${m.client_id}`, ts: ts(0), from: "owner", kind: "owner", text: m.text, client_id: m.client_id } }; },
  } });
  await app.waitFor("id:ask-card-D-0001"); await settled(app);
  await app.press("id:opt-D-0001-B"); await app.waitFor("id:unsent-D-0001", { timeout: 8000 });
  down = false;
  await settled(app); await app.press("id:opt-D-0001-A");
  await app.waitUntil(() => posts.length === 1, { timeout: 8000 });
  await app.wait(300);
  expect(posts.map((p) => p.text)).toEqual(["D-0001 A"]);
  expect(app.count("text:/Couldn’t send/")).toBe(0);
});

test("words of one's own take the place of an answer that did not get through too; a bare letter is for the card it was typed at", async () => {
  let down = true;
  const posts: any[] = [], app = await start({ events: [first, second], decisions: open2, net: {
    [`POST ${URL}/api/messages`]: (r: any) => { if (down) return { status: 503, body: {} }; const m = JSON.parse(r.body); posts.push(m); return { body: { id: `o${m.client_id}`, ts: ts(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, client_id: m.client_id } }; },
  } });
  await app.waitFor("id:ask-card-D-0002"); await app.press("id:opt-D-0002-A"); await app.waitFor("id:ask-card-D-0001");
  await app.type("id:composer", "B"); // begun on D-0001, before D-0002 comes back in front of it
  await app.waitFor("id:unsent-D-0002", { timeout: 8000 });
  down = false;
  await app.press("id:send"); await app.waitUntil(() => posts.length === 1, { timeout: 8000 });
  expect(posts[0]).toMatchObject({ text: "B", reply_to: "D-0001" });
  await app.press("id:other-D-0002"); await app.type("id:composer", "Call it something else");
  await app.press("id:send"); await app.waitUntil(() => posts.length === 2, { timeout: 8000 });
  await app.wait(300);
  expect(posts.map((p) => p.text)).toEqual(["B", "Call it something else"]);
  expect(app.count("text:/Couldn’t send/")).toBe(0);
});

test("a letter left in the box goes to the card on the page once the one it was typed at is gone or passed by", async () => {
  const posts: any[] = [], app = await start({ events: [first, second], decisions: open2, posts });
  await app.waitFor("id:ask-card-D-0002"); await app.type("id:composer", "B");
  await app.press("id:focus-next"); await app.waitFor("id:ask-card-D-0001");
  await app.press("id:send"); await app.waitUntil(() => posts.length === 1, { timeout: 8000 });
  expect(posts[0]).toMatchObject({ text: "B", reply_to: "D-0001" });
});

test("it opens on what this device showed last, and on quiet places where that is nothing: never on the welcome of an empty team", async () => {
  const slow = (body: unknown) => ({ body, delay: 1500 }), status = { tasks: {}, active: [active], decisions: [open2[1]], recent: [], hosts: [host] };
  const net = { [`GET ${URL}/api/feed`]: slow({ events: [second] }), [`GET ${URL}/api/status`]: slow(status) };
  const app = await start({ net });
  await app.waitFor("id:today-reading");
  expect(app.count("id:welcome")).toBe(0);
  await app.waitFor("id:ask-card-D-0002");
  await app.waitUntil(() => app.count("id:today-reading") === 0);
  expect(app.count("id:welcome")).toBe(0);
  await app.waitUntil(() => !!app.storage()[`hub.today:${URL}`], { timeout: 8000 });
  const saved = app.storage()[`hub.today:${URL}`]!;
  app.dispose();
  const again = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", [`hub.today:${URL}`]: saved }, ...WIDE, network: {} } as any);
  await again.waitFor("id:opt-D-0002-A"); // the whole card, with nothing from the server
  expect([again.shows("id:doing-T-0007"), again.count("id:welcome")]).toEqual([true, 0]);
});

test("a choice shows its short name and under it all of what it does; one without a name stays as it is written", async () => {
  const named = card("D-0003", 5, "Merge the fix?\n\nRecommended: A", ["A: Merge, publish (recommended) — merge https://github.com/acme/app/pull/12 and publish 1.2.0; it cannot be taken back", "B: Not yet"]);
  const plain = card("D-0004", 1, "Which server?\n\nRecommended: B", ["A: Keep the old server until the new certificate has been tested — about two days", "B: The new one"]);
  const posts: any[] = [], app = await start({ events: [named, plain], decisions: [{ id: "D-0003", kind: "decision", question: "Merge the fix?", held: true }, { id: "D-0004", kind: "decision", question: "Which server?", held: true }], posts, size: PHONE });
  await app.waitFor("id:ask-card-D-0004");
  const lines = (ref: string, texts: string[]) => expect(texts.filter((t) => !app.shows(`id:opt-${ref} >> text:/^${t.replace(/[.#()]/g, "\\$&")}$/`))).toEqual([]);
  lines("D-0004-A", ["Keep the old server until the new certificate has been tested — about two days"]);
  await app.press("id:focus-next"); await app.waitFor("id:ask-card-D-0003"); await settled(app);
  lines("D-0003-A", ["Merge, publish", "merge app#12 and publish 1.2.0; it cannot be taken back", "Recommended"]);
  lines("D-0003-B", ["Not yet"]);
  await app.press("id:opt-D-0003-A"); await app.waitFor("id:today-undo");
  expect(app.shows("id:today-undo >> text:Chose “Merge, publish”")).toBe(true);
  await app.waitUntil(() => posts.length === 1, { timeout: 8000 });
  expect(posts[0]).toMatchObject({ text: "D-0003 A" });
});
