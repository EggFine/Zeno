/** What an approval is worth, where the owner decides on merging: one for an older commit, and one of somebody GitHub does not count. */
import { expect, open, test } from "nsh/test";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const said = (id: string, author: string, o: Record<string, unknown> = {}) => ({ id, kind: "review", author, state: "APPROVED", body: "", at: at(30), ...o });
const pr = (number: number, title: string, o: Record<string, unknown> = {}) => ({
  id: `acme/web#${number}`, repo: "acme/web", number, url: `https://github.com/acme/web/pull/${number}`, title, body: "", excerpt: "", author: "ann", isDraft: false,
  createdAt: at(80), updatedAt: at(20), baseRef: "main", headRef: "fix", headSha: "aaaa", additions: 1, deletions: 1, changedFiles: 1, mergeable: "MERGEABLE",
  allowedMethods: ["squash"], reviewStatus: "approved", reviewSource: "github", reviewStale: false, staleRcDays: 0, risks: { apiChange: false, perfRegression: false },
  unresolvedThreads: 0, ci: { state: "none", total: 0, passed: 0, failed: 0, pending: 0, checks: [] }, involvesMe: true, detailFetchedAt: at(1), ...o,
});
const items = [
  pr(7, "Fix login", { reviewStale: true }),
  // "maintainer" comes without the mark, as everybody does from an older backend
  pr(8, "Faster search", { discussions: [said("r1", "maintainer"), said("r2", "passer-by", { opinion: true }), said("r3", "critic", { state: "CHANGES_REQUESTED", opinion: true })] }),
];
const WIDE = { width: 1280, height: 860, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;

for (const [name, size] of [["wide", WIDE], ["phone", PHONE]] as const) {
  const start = async () => {
    const app = await open("../App.tsx", {
      storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, locale: "en-US", ...size,
      network: {
        [`GET ${URL}/api/feed`]: { body: { events: [] } },
        [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
        [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [{ id: "T-0005", title: "Fix the docs", agent: "lead", state: "done", created: at(90), updated: at(10), finished: at(10) }], hosts: [] } },
        [`GET ${URL}/api/settings`]: { status: 500 },
        [`GET ${URL}/api/prs`]: { body: { items, repos: ["acme/web"], updatedAt: at(1), ops: [] } },
      },
    } as any);
    if (name === "phone") await app.waitFor("text:2 ready"); // what Today says of them, once they are there
    const page = name === "wide" ? "id:page-prs-open" : "text:Pull Requests";
    await app.waitFor(page);
    await app.press(page);
    await app.waitFor("id:prs-filter-ready");
    await app.press("id:prs-filter-ready");
    await app.waitFor("id:pr-row-acme-web-7");
    return app;
  };

  test(`${name}: an approval for an older commit is marked in the list and before merging, and stays ready`, async () => {
    for (const [number, marked] of [[7, 1], [8, 0]] as const) {
      const app = await start(); // a phone shows one page at a time
      expect(app.count(`id:pr-row-pushed-${number}`)).toBe(marked);
      await app.press(`id:pr-row-acme-web-${number}`);
      await app.waitFor("id:pr-merge-btn");
      await app.press("id:pr-merge-btn");
      await app.waitFor("id:pr-merge-subject-input");
      expect(app.count("text:New commits were pushed after the approval. They are merged too.")).toBe(marked);
      expect(app.count("id:pr-merge-bypass-warn")).toBe(marked);
    }
  });

  test(`${name}: only the approval of somebody GitHub counts looks like one`, async () => {
    const app = await start();
    await app.press("id:pr-row-acme-web-8");
    await app.waitFor("id:pr-discussion-r2");
    const badge = (id: string) => app.texts(`id:pr-discussion-${id}`).join().match(/Approved|In favor \(opinion\)|Wants changes \(opinion\)|Changes requested/g);
    expect([badge("r1"), badge("r2"), badge("r3")]).toEqual([["Approved"], ["In favor (opinion)"], ["Wants changes (opinion)"]]);
  });
}
