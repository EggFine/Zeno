// What a phone's pull request pages and the first page without a connection hold to.
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test";

const store = (lang = "en") => ({ "hub.lang": lang, "hub.url": "http://demo", "hub.token": "demo", "hub.theme": "light" });
async function prs(width: number, lang?: string) {
  const app = await open("../App.tsx", { network: {}, storage: store(lang), width, height: 760 } as never);
  await app.waitFor("id:today-prs"); await app.press("id:today-prs"); await app.waitFor("id:pr-row-acme-mobile-8625");
  return app;
}
const right = (b: { x: number; width: number }) => b.x + b.width;

test("phone: the PR list keeps the side inset of the other pages", async () => {
  const app = await prs(390), filter = app.layout("id:prs-filter-ready")!;
  // 16, and the groove's own edge round the first one
  expect(filter.x).toBeGreaterThan(15.9); expect(filter.x).toBeLessThan(20);
  expect(app.layout("id:pr-row-acme-mobile-8625 >> text:/android: Skip/")!.x).toBe(40);
});

test("phone: what a PR's row warns of is said in words", async () => {
  const app = await prs(390);
  await app.press("id:prs-filter-conflicts"); await app.waitFor("id:pr-row-acme-mobile-8631");
  expect(app.shows("id:pr-row-acme-mobile-8631 >> text:Conflicts")).toBe(true);
});

test("phone: a long verdict never lies under the buttons beside it", async () => {
  for (const width of [360, 390]) {
    const app = await prs(width);
    await app.press("id:pr-row-acme-mobile-8625"); await app.waitFor("id:pr-action-bar");
    const said = app.layout("text:Approved, tests still running")!, bar = app.layout("id:pr-action-bar")!;
    expect(right(said) <= bar.x || said.y + said.height <= bar.y).toBe(true);
    expect(right(bar)).toBeLessThan(width + 1);
    app.dispose();
  }
});

test("phone: with no connection and nothing read, the page says so once", async () => {
  const down = { status: 503, body: {} };
  const app = await open("../App.tsx", { network: { [`GET ${URL}/api/feed`]: down, [`GET ${URL}/api/feed?*`]: down, [`GET ${URL}/api/status`]: down }, storage: { ...store(), "hub.url": URL, "hub.token": "t" }, width: 390, height: 760 } as never);
  await app.waitFor("text:/The server has a problem/", { timeout: 15000 });
  expect(app.count("id:today-connection")).toBe(0);
});

const CARD = { id: "D-0001", ts: "2026-03-04T05:06:00Z", from: "hub", kind: "decision", ref: "D-0001", text: "Publish the docs?\n\nRecommended: A", options: ["A: Publish now — build the docs, upload them and tell the people who asked for them that they are there", "B: Not yet — keep them as they are"] };
const AT_WORK = { id: "T-0001", title: "Move the four weekly checks of the public site into one, with a single report", agent: "lead", host: "studio", state: "active", activity: { at: "2026-03-04T05:06:00Z", step: "Read", steps: 1, plan: [{ text: "Read", state: "active" }, { text: "Write", state: "todo" }] } };
const STATUS = {
  tasks: {}, active: [AT_WORK], decisions: [{ id: "D-0001", kind: "decision", question: "Publish the docs?", held: true }], recent: [],
  hosts: [{ host: "studio", caps: [], primary: true, seen: "2026-03-04T05:06:00Z", busy: 1, clis: ["claude"], accounts: [{ cli: "claude", name: "default", state: "ok" }], running: [], recent: [] }],
};
async function today(width: number) {
  const app = await open("../App.tsx", { network: { [`GET ${URL}/api/feed`]: { body: { events: [CARD] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] }, delay: 500 }, [`GET ${URL}/api/status`]: { body: STATUS } }, storage: { ...store(), "hub.url": URL, "hub.token": "t" }, width, height: 900 } as never);
  await app.waitFor("id:opt-D-0001-A-rest"); await app.waitFor("id:doing-T-0001");
  return app;
}

test("phone: what a recommended choice does has the width of its card, not what the note beside its name leaves", async () => {
  const app = await today(390);
  const rest = app.layout("id:opt-D-0001-A-rest")!, note = app.layout("id:opt-D-0001-A-note")!, other = app.layout("id:opt-D-0001-B-rest")!;
  expect(right(rest)).toBeGreaterThan(note.x);
  expect(rest.y).toBeGreaterThan(note.y + note.height - 1);
  expect(rest.x).toBe(other.x);
});

test("a long task title takes a second line on a phone, and one line where there is room", async () => {
  const title = "id:doing-T-0001 >> text:/^Move the four weekly checks/";
  const phone = await today(360);
  expect(phone.layout(title)!.height).toBe(42);
  phone.dispose();
  const desk = await today(1280);
  expect(desk.layout(title)!.height).toBe(21);
});

test("phone on its side: a page's title starts where its column does", async () => {
  const app = await open("../App.tsx", { network: {}, storage: store(), width: 844, height: 390, platform: "web" } as never);
  await app.waitFor("id:focus-title");
  expect(app.layout("id:page-title")!.x).toBe(58); // half of what 844 leaves beside 760, and the page's 16
});
