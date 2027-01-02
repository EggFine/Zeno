/** Analytics headless: off by default, so opening pages and leaving the app sends nothing and makes no install id. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";

test("no usage statistics are sent, in use or in the background", async () => {
  const app = await open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok" },
    width: 1200, height: 800, platform: "macos",
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: [] } },
      [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
      [`GET ${URL}/api/settings`]: { status: 500 },
    },
  });
  await app.press("id:user-menu");
  await app.press("id:settings");
  await app.waitFor("id:settings-tab-account");
  await app.setLifecycle("background");
  await new Promise((done) => setTimeout(done, 200));

  // The client makes this id before its first request, so without it nothing was prepared or sent.
  expect(app.storage()["nsmetry.uid"]).toBeUndefined();
  app.dispose();
});
