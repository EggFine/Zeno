/** What the chat assistant says is a message like any other, and a task it made is a card that follows the task and opens it. */
import { expect, test } from "nsh/test";
import { openChat } from "./open-chat";
import { isHubLine } from "../src/state/hub";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const EVENTS = [
  { id: "e1", ts: at(9), from: "owner", kind: "owner", text: "How is the release going?" },
  { id: "e2", ts: at(8), from: "hub", kind: "system", assistant: true, text: "It waits for one review." },
  { id: "e3", ts: at(7), from: "hub", kind: "system", text: "Every machine is offline." },
  { id: "e4", ts: at(6), from: "hub", kind: "system", assistant: true, ref: "T-0900", text: "New task T-0900: Extend the components", task: { id: "T-0900", title: "Extend the components", agent: "lead" } },
  { id: "e5", ts: at(5), from: "hub", kind: "system", assistant: true, ref: "T-0901", text: "New task T-0901: Fix the icon", task: { id: "T-0901", title: "Fix the icon", agent: "lead" } },
];
const status = (state: string) => ({ tasks: {}, decisions: [], recent: [], hosts: [], active: [{ id: "T-0900", title: "Extend the components", agent: "lead", host: "studio", state, started: at(3) }] });
const network = (state = "active") => ({
  [`GET ${URL}/api/feed`]: { body: { events: EVENTS } },
  [`GET ${URL}/api/feed?*`]: { body: { events: EVENTS } },
  [`GET ${URL}/api/status`]: { body: status(state) },
  [`GET ${URL}/api/settings`]: { status: 500 },
});
const STORAGE = { "hub.url": URL, "hub.token": "tok" };

for (const [layout, size] of [["wide", { width: 1200, height: 900, platform: "macos" }], ["phone", { width: 390, height: 844, platform: "ios" }]] as const) {
  test(`${layout}: an answer is a message with a sender; the hub's own line stays a line`, async () => {
    const app = await openChat("../App.tsx", { storage: STORAGE, network: network(), ...size });
    await app.waitFor("text:It waits for one review.");
    expect(app.count("id:msg-e2")).toBe(1);
    expect(app.count("id:msg-e3")).toBe(0);
    expect(app.shows("text:Every machine is offline.")).toBe(true);
    app.dispose();
  });

  test(`${layout}: a new task is a card with who has it and how it goes; pressing it opens the task`, async () => {
    const app = await openChat("../App.tsx", { storage: STORAGE, network: network(), ...size });
    await app.waitFor("id:new-task-T-0900");
    const detail = app.texts("id:new-task-detail-T-0900").join(" ");
    expect(detail).toContain("studio");
    expect(detail).toContain("In progress");
    expect(app.texts("id:new-task-detail-T-0901").join(" ")).toContain("Queued"); // made a moment ago, not in the status yet
    expect(app.shows("text:New task T-0900: Extend the components")).toBe(false);
    await app.press("id:new-task-T-0900");
    await app.waitFor("id:task-page");
    app.dispose();
  });
}

test("which lines are the hub's own", () => {
  expect(isHubLine({ from: "hub", kind: "system" })).toBe(true);
  expect(isHubLine({ from: "hub", kind: "system", assistant: true })).toBe(false);
  expect(isHubLine({ from: "hub", kind: "notice" })).toBe(false);
  expect(isHubLine({ from: "lead@studio", kind: "system" })).toBe(false);
});
