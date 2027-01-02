/** Settings → Open source licenses: every part is listed, and one opens to the full text its license asks us to carry. */
import { expect, test } from "nsh/test";
import { open } from "./open";
import { LICENSES } from "../src/state/licenses";

const URL = "http://hub.test:8787";
const NETWORK = {
  [`GET ${URL}/api/feed`]: { body: { events: [] } },
  [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
  [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
  [`GET ${URL}/api/settings`]: { status: 500 },
};

for (const [layout, size] of [
  ["wide", { width: 1200, height: 800, platform: "macos" }],
  ["phone", { width: 390, height: 844, platform: "ios" }],
] as const) {
  test(`${layout}: the licenses page lists each part and opens one text at a time`, async () => {
    const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok" }, network: NETWORK, ...size });
    if (layout === "wide") { await app.waitFor("id:user-menu"); await app.press("id:user-menu"); await app.press("id:settings"); await app.press("id:settings-tab-licenses"); }
    else { await app.press("id:page-team-open"); await app.press("id:settings-section-licenses"); }
    await app.waitFor("id:license-0");
    for (let i = 0; i < LICENSES.length; i++) expect(app.count(`id:license-${i}`)).toBe(1);
    expect(app.count("id:license-text")).toBe(0);
    await app.press("id:license-0");
    await app.waitFor("id:license-text");
    await app.press("id:license-1");
    expect(app.count("id:license-text")).toBe(1);
    await app.press("id:license-1");
    expect(app.count("id:license-text")).toBe(0);
    app.dispose();
  });
}
