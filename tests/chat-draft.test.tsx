// The chat's own box: what Undo puts back into it.
import { expect, open, test } from "nsh/test";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const start = (network: object = {}) => open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.lang": "en" }, width: 1200, height: 800, platform: "macos", network: {
  [`GET ${URL}/api/feed`]: { body: { events: [{ id: "e1", ts: at(-1), from: "lead@studio", kind: "notice", text: "Hello" }] } },
  [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
  ...network,
} } as never);

test("Undo puts a message back above what was typed since", async () => {
  const app = await start();
  await app.waitFor("text:Hello");
  await app.type("id:composer", "Release it today");
  await app.submit("id:composer");
  await app.waitFor("id:recall-send");
  await app.type("id:composer", "And tell the customers");
  await app.press("id:recall-send");
  await app.waitUntil(() => !app.shows("id:recall-send"));
  expect(app.value("id:composer")).toBe("Release it today\nAnd tell the customers");
});
