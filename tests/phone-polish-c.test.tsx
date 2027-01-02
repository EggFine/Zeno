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
