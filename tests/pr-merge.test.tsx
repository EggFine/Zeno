/** What a press of Merge sends to the host, and what the app says about how it went. */
import { expect, open, test } from "nsh/test";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const pr = (number: number, title: string) => ({
  id: `acme/web#${number}`, repo: "acme/web", number, url: `https://github.com/acme/web/pull/${number}`, title, body: "", excerpt: "", author: "ann", isDraft: false,
  createdAt: at(80), updatedAt: at(20), baseRef: "main", headRef: "fix", headSha: "aaaa", additions: 1, deletions: 1, changedFiles: 1, mergeable: "MERGEABLE",
  allowedMethods: ["squash"], reviewStatus: "approved", reviewSource: "github", reviewStale: false, staleRcDays: 0, risks: { apiChange: false, perfRegression: false },
  unresolvedThreads: 0, ci: { state: "none", total: 0, passed: 0, failed: 0, pending: 0, checks: [] }, involvesMe: true, detailFetchedAt: at(1),
});

/** The app on the page of PR 7, with the confirmation of its merge open. `list` is what the hub has; `posts` what was sent. */
async function confirming(list: Record<string, unknown>) {
  const posts: Record<string, unknown>[] = [];
  const app = await open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, locale: "en-US", width: 1280, height: 860, platform: "macos",
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: [] } },
      [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [], hosts: [] } },
      [`GET ${URL}/api/settings`]: { status: 500 },
      [`GET ${URL}/api/prs`]: () => ({ body: JSON.parse(JSON.stringify(list)) }),
      [`POST ${URL}/api/prs/refresh`]: { body: { ok: true } }, // the app then asks for the list again
      [`POST ${URL}/api/prs/merge`]: (r: { body?: string | null }) => { posts.push(JSON.parse(r.body!)); return { body: { ok: true, queued: true, opId: "merge:1" } }; },
    },
  } as any);
  await app.waitFor("id:page-prs-open");
  await app.press("id:page-prs-open");
  await app.waitFor("id:pr-row-acme-web-7");
  await app.press("id:pr-row-acme-web-7");
  await app.waitFor("id:pr-merge-btn");
  await app.press("id:pr-merge-btn");
  await app.waitFor("id:pr-merge-subject-input");
  return { app, posts };
}
const listed = (title = "Fix login") => ({ items: [pr(7, title), pr(8, "Faster search")], repos: ["acme/web"], updatedAt: at(1), repoUpdatedAt: { "acme/web": at(9).slice(0, 19) + "Z" }, ops: [] as object[] });

test("merging leaves a title with `code` in it alone, and sends the words the owner put there instead", async () => {
  const { app, posts } = await confirming(listed("Fix `Row::paint` on arm"));
  await app.press("id:pr-merge-confirm-btn");
  await app.waitUntil(() => posts.length === 1);
  expect(posts[0].subject).toBe("Fix `Row::paint` on arm (#7)");
  expect("title" in posts[0]).toBe(false);

  const edited = await confirming(listed("Fix `Row::paint` on arm"));
  await edited.app.clear("id:pr-merge-subject-input");
  await edited.app.type("id:pr-merge-subject-input", "Fix Row::paint on arm (#7)");
  await edited.app.press("id:pr-merge-confirm-btn");
  await edited.app.waitUntil(() => edited.posts.length === 1);
  expect([edited.posts[0].subject, edited.posts[0].title]).toEqual(["Fix Row::paint on arm (#7)", "Fix Row::paint on arm"]);
});

test("a merge says when the list was read that the owner looked at", async () => {
  const list = listed(), { app, posts } = await confirming(list);
  await app.press("id:pr-merge-confirm-btn");
  await app.waitUntil(() => posts.length === 1);
  expect(posts[0]).toMatchObject({ headSha: "aaaa", baseRef: "main", ledgerSeen: "", seenAt: list.repoUpdatedAt["acme/web"] });
});

test("a PR that leaves the list before the host has answered is not called merged", async () => {
  const list = listed(), { app, posts } = await confirming(list);
  await app.press("id:pr-merge-confirm-btn");
  await app.waitUntil(() => posts.length === 1);
  const op = { id: "merge:1", prId: "acme/web#7", kind: "merge", at: at(0) };
  const refresh = async (change: () => void, shown: string) => { change(); await app.press("id:prs-refresh"); await app.waitFor(shown); };
  // somebody closed it: gone, and the host is still at it
  await refresh(() => { list.items.shift(); list.items[0].title = "Faster search now"; list.ops = [{ ...op, state: "running" }]; }, "text:Faster search now");
  expect(app.shows("text:Merged acme/web#7")).toBe(false);
  await refresh(() => { list.ops = [{ ...op, state: "error", message: "The PR was closed without being merged." }]; }, "text:The PR was closed without being merged.");
});
