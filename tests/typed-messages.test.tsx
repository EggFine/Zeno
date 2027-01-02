/** What the app sends from the places where the owner types. The hub tells their own words by these fields
 *  (`typedInApp` in backend/src/server.ts), and backend/test/typed-messages.spec.ts posts these very bodies. */
import { expect, test } from "nsh/test";
import { open } from "./open";
import { createDemoHub } from "../src/state/demo";
import bodies from "./fixtures/typed-messages.json";

const URL = "http://hub.test:8787", now = new Date().toISOString();
const app = async (posted: any[]) => {
  const prs = (await createDemoHub().handle("GET", "/api/prs")).data;
  const task = { id: "T-0005", title: "Import the rows", agent: "lead", state: "blocked", created: now, updated: now };
  return open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1", "hub.lang": "en" }, width: 1280, height: 860, platform: "macos", network: {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [task], hosts: [] } },
    [`GET ${URL}/api/settings`]: { status: 500 }, [`GET ${URL}/api/prs`]: { body: prs }, [`GET ${URL}/api/prs/detail?*`]: { status: 500 },
    [`GET ${URL}/api/tasks?*`]: { body: { tasks: [task], total: 1 } }, [`GET ${URL}/api/tasks/get?*`]: { body: { ...task, request: "Import the rows", runs: [], decisions: [], events: [] } },
    [`POST ${URL}/api/messages`]: ({ body }: { body: string }) => { const said = JSON.parse(body); posted.push(said); return { body: { id: `s${posted.length}`, ts: now, from: "owner", kind: "owner", ...said } }; },
  } } as never);
};

test("every message has an id, a task's page and a PR's page say that it was written there", async () => {
  const posted: any[] = [], a = await app(posted);
  await a.waitFor("id:composer"); await a.type("id:composer", bodies.chat.text); await a.press("id:send");
  await a.waitUntil(() => posted.length === 1);
  const sent = (i: number) => ({ ...posted[i], client_id: typeof posted[i].client_id });
  expect(sent(0)).toEqual({ ...bodies.chat, client_id: "string" });
  await a.press("id:page-tasks-open"); await a.waitFor("text:Import the rows"); await a.press("text:Import the rows");
  await a.waitFor("id:task-composer"); await a.type("id:task-composer", bodies.task.text); await a.press("id:task-send");
  await a.waitUntil(() => posted.length === 2);
  expect(sent(1)).toEqual({ ...bodies.task, client_id: "string" });
  await a.press("id:page-prs-open"); await a.waitFor("id:pr-row-acme-mobile-8625"); await a.press("id:pr-row-acme-mobile-8625");
  await a.waitFor("id:pr-composer-input"); await a.type("id:pr-composer-input", bodies.pr.text); await a.press("id:pr-composer-send");
  await a.waitUntil(() => posted.length === 3);
  expect(sent(2)).toEqual({ ...bodies.pr, client_id: "string" });
  expect(new Set(posted.map((p) => p.client_id)).size).toBe(3);
});
