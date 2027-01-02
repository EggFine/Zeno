// "Load more" in Tasks while the list moves: a task changes between the first page and the next one.
import { expect, test } from "nsh/test";
import { open } from "./open";
import { pageAsked, taskPage } from "../src/state/task-pages";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
type Task = { id: string; title: string; agent: string; state: string; updated: string };

for (const [name, answer] of [
  ["a server that goes by the last row", (all: Task[], q: Map<string, string>) => taskPage(all, pageAsked(q))],
  ["an older server, which goes by position", (all: Task[], q: Map<string, string>) => ({ tasks: all.slice(Number(q.get("offset")), Number(q.get("offset")) + Number(q.get("limit"))), total: all.length })],
] as const) test(`${name}: a task that changed between two pages is listed once, and none is left out`, async () => {
  let all: Task[] = Array.from({ length: 130 }, (_, i) => ({ id: `T-${1000 + i}`, title: `Task number ${i}.`, agent: "lead", state: "done", updated: at(-i - 1) }));
  const touch = (i: number) => { const t = all.find((x) => x.id === `T-${1000 + i}`)!; all = [{ ...t, updated: at(0) }, ...all.filter((x) => x !== t)]; };
  const app = await open("../App.tsx", { storage: { "hub.url": URL, "hub.token": "tok" }, width: 1200, height: 12_000, platform: "macos", network: {
    [`GET ${URL}/api/feed`]: { body: { events: [] } }, [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
    [`GET ${URL}/api/tasks?*`]: (r: { url: string }) => ({ body: answer(all, new Map(r.url.split("?")[1]!.split("&").map((kv) => kv.split("=").map(decodeURIComponent) as [string, string]))) }),
  } });
  const listed = () => Array.from({ length: 130 }, (_, i) => app.count(`text:Task number ${i}.`));
  await app.press("id:page-tasks-open");
  await app.waitFor("Load more (80 left)");
  touch(75); // one that is not shown yet
  await app.press("id:task-more");
  await app.waitUntil(() => app.count("id:task-row") > 50);
  touch(20); // one that is
  await app.waitFor("id:task-more");
  await app.press("id:task-more");
  await app.waitFor("id:task-more", { state: "gone" });
  const rows = listed();
  expect({ rows: app.count("id:task-row"), twice: rows.flatMap((n, i) => (n > 1 ? [i] : [])), missing: rows.flatMap((n, i) => (n ? [] : [i])) }).toEqual({ rows: 130, twice: [], missing: [] });
});
