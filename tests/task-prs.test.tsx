/** A task and its pull requests: each page leads to the other, and a pull request shows its task's whole conversation. */
import { expect, test } from "nsh/test";
import { open } from "./open";

const URL = "http://hub.test:8787";
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const merged = (n: number) => `acme/web#${n}`;
const done = { id: "T-0005", title: "Fix the login page", agent: "lead", state: "done", created: at(90), updated: at(10), finished: at(10), prs: [merged(12)] };
const pr = {
  id: "acme/web#7", repo: "acme/web", number: 7, url: "https://github.com/acme/web/pull/7", title: "Fix login", body: "", excerpt: "", author: "me", isDraft: false,
  createdAt: at(80), updatedAt: at(20), baseRef: "main", headRef: "agent/T-0005-login", headSha: "aaaa", additions: 1, deletions: 1, changedFiles: 1, mergeable: "MERGEABLE",
  allowedMethods: ["squash"], reviewStatus: "approved", reviewSource: "github", reviewStale: false, staleRcDays: 0, risks: { apiChange: false, perfRegression: false },
  unresolvedThreads: 0, ci: { state: "none", total: 0, passed: 0, failed: 0, pending: 0, checks: [] }, involvesMe: true, detailFetchedAt: at(1),
  linkedTasks: [{ id: "T-0005", title: done.title, state: "done", agent: "lead" }],
};
const WIDE = { width: 1280, height: 860, platform: "macos" } as const, PHONE = { width: 390, height: 844, platform: "ios" } as const;
type App = Awaited<ReturnType<typeof open>>;
const go = async (app: App, ...at: string[]) => { for (const x of at) { await app.waitFor(x); await app.press(x); } };
const start = (o: { size?: typeof WIDE | typeof PHONE; task?: Record<string, unknown>; pr?: Record<string, unknown>; said?: unknown[]; network?: Record<string, unknown> } = {}) => {
  const task = { ...done, ...o.task };
  return open("../App.tsx", {
    storage: { "hub.url": URL, "hub.token": "tok", "hub.notifyAsked": "1" }, locale: "en-US", ...(o.size ?? WIDE),
    network: {
      [`GET ${URL}/api/feed`]: { body: { events: [] } },
      [`GET ${URL}/api/feed?*`]: { body: { events: [] } },
      [`GET ${URL}/api/status`]: { body: { tasks: {}, active: [], decisions: [], recent: [task], hosts: [] } },
      [`GET ${URL}/api/settings`]: { status: 500 },
      [`GET ${URL}/api/prs`]: { body: { items: [{ ...pr, ...o.pr }], repos: ["acme/web"], updatedAt: at(1), ops: [] } },
      [`GET ${URL}/api/tasks?*`]: { body: { tasks: [task], total: 1 } },
      [`GET ${URL}/api/tasks/get?*`]: { body: { ...task, request: "Please fix the login page", runs: [{ ts: at(12), host: "studio", cli: "claude", status: "done", summary: "The login page works again." }], decisions: [], events: [
        { id: "x1", ts: at(40), from: "lead@studio", kind: "notice", ref: "T-0005", thread: true, text: "Found the cause.", attachments: ["/media/1731000000000-report.md", "/media/1731000000000-trace.log"] },
        { id: "x2", ts: at(30), from: "owner", kind: "owner", ref: "T-0005", thread: true, text: "", attachments: ["/media/1731000000000-login.pdf"] },
        ...(o.said ?? []),
      ] } },
      ...o.network,
    },
  } as any);
};

for (const [name, size] of [["wide", WIDE], ["phone", PHONE]] as const) {
  test(`${name}: a task's page lists its pull requests, the open one that names it and the merged one it reported`, async () => {
    const app = await start({ size });
    await go(app, "id:page-tasks-open", name === "wide" ? "text:Fix the login page" : "id:tab-page-2 >> text:Fix the login page"); // a phone keeps Today mounted beside it, which names it too
    await app.waitFor("id:task-prs");
    await app.waitFor("id:msg-pr-open-web#7");
    await app.waitFor("id:task-pr-acme/web#12");
    expect(app.count("id:task-prs-more")).toBe(0);
    // the open one leads to its page
    await app.press("id:msg-pr-open-web#7");
    await app.waitFor("id:pr-detail-title");
  });

  test(`${name}: a pull request shows its task's whole conversation: the request, what was said, the files and the result`, async () => {
    const app = await start({ size });
    await go(app, name === "wide" ? "id:page-prs-open" : "text:1 ready", "text:Fix login"); // what Today says of them, once they are there
    if (app.count("id:pr-tab-chat")) await app.press("id:pr-tab-chat");
    await app.waitFor("id:pr-chat-task-title");
    await app.waitFor("text:Please fix the login page");
    await app.waitFor("text:Found the cause.");
    await app.waitFor("text:report"); // in the reader
    await app.waitFor("text:trace.log");
    await app.waitFor("text:login.pdf"); // sent without a word
    await app.waitFor("text:The login page works again.");
  });
}

test("a task with many merged pull requests shows the newest, the rest a press away", async () => {
  const app = await start({ task: { prs: Array.from({ length: 30 }, (_, i) => merged(i + 101)) } });
  await go(app, "id:page-tasks-open", "text:Fix the login page");
  await app.waitFor("id:task-pr-acme/web#130");
  expect(app.count("id:task-pr-acme/web#101")).toBe(0);
  expect(app.texts("id:task-prs-more")).toEqual(["Show 22 more"]);
  await app.press("id:task-prs-more");
  await app.waitFor("id:task-pr-acme/web#101");
  expect(app.count("id:task-prs-more")).toBe(0);
});

test("a task without pull requests has no such part", async () => {
  const app = await start({ task: { id: "T-0006", title: "Sum up the week", prs: [] } });
  await go(app, "id:page-tasks-open", "text:Sum up the week");
  await app.waitFor("id:task-title");
  expect(app.count("id:task-prs")).toBe(0);
});

/** Sends "Is it safe?" about the pull request; the server turns it down once `fail` is called. */
async function failingMessage(to: string, linkedTasks: readonly unknown[]) {
  let fail!: () => void, asked = 0;
  const held = new Promise<void>((done) => (fail = done));
  const app = await start({ pr: { linkedTasks }, network: { [`POST ${URL}/api/${to}`]: async () => { asked++; await held; return { status: 500, body: { error: "down" } }; } } });
  await go(app, "id:page-prs-open", "text:Fix login");
  await app.waitFor("id:pr-composer-input");
  await app.type("id:pr-composer-input", "Is it safe?");
  await app.press("id:pr-composer-send");
  await app.waitUntil(() => asked === 1);
  return { app, fail };
}

for (const [name, to, linkedTasks] of [["in its task's conversation", "messages", pr.linkedTasks], ["before it has a task", "prs/action", []]] as const)
  test(`a message about a pull request that could not be sent (${name}) comes back above what was typed since`, async () => {
    const { app, fail } = await failingMessage(to, linkedTasks);
    await app.type("id:pr-composer-input", "And fast?");
    fail();
    await app.waitUntil(() => app.value("id:pr-composer-input") !== "And fast?");
    expect(app.value("id:pr-composer-input")).toBe("Is it safe?\nAnd fast?");
  });

test("a message about a pull request that could not be sent comes back also where the page was left and opened again", async () => {
  const { app, fail } = await failingMessage("messages", pr.linkedTasks);
  await go(app, "id:page-tasks-open");
  await app.waitUntil(() => !app.shows("id:pr-composer-input"));
  await go(app, "id:page-prs-open", "text:Fix login");
  await app.waitFor("id:pr-composer-input");
  await app.type("id:pr-composer-input", "And fast?");
  fail();
  await app.waitUntil(() => app.value("id:pr-composer-input") !== "And fast?");
  expect(app.value("id:pr-composer-input")).toBe("Is it safe?\nAnd fast?");
});

for (const [name, to, linkedTasks] of [["in its task's conversation", "messages", pr.linkedTasks], ["before it has a task", "prs/action", []]] as const)
  test(`a message about a pull request sent again after a lost reply (${name}) is the same one, the next is another`, async () => {
    const posts: any[] = [];
    const app = await start({ pr: { linkedTasks }, network: { [`POST ${URL}/api/${to}`]: (r: any) => {
      const m = JSON.parse(r.body);
      posts.push(m);
      if (posts.length === 1) return { error: "response lost" };
      return { body: to === "messages" ? { id: `o${posts.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, thread: true, client_id: m.client_id } : { ok: true, queued: true } };
    } } });
    await go(app, "id:page-prs-open", "text:Fix login");
    await app.waitFor("id:pr-composer-input");
    const send = async (n: number) => { await app.press("id:pr-composer-send"); await app.waitUntil(() => posts.length === n); };
    await app.type("id:pr-composer-input", "Is it safe?");
    await send(1);
    await app.waitUntil(() => app.value("id:pr-composer-input") === "Is it safe?");
    await send(2);
    await app.waitUntil(() => app.value("id:pr-composer-input") === "");
    await app.type("id:pr-composer-input", "Is it safe?");
    await send(3);
    const ids = posts.map((m) => m.client_id);
    expect([typeof ids[0], ids[1] === ids[0], ids[2] === ids[0]]).toEqual(["string", true, false]);
  });

test("words that could not be sent to one task go to the other one when that is picked, as a new message", async () => {
  const posts: any[] = [];
  const app = await start({ pr: { linkedTasks: [...pr.linkedTasks, { id: "T-0009", title: "Second look", state: "done", agent: "lead" }] }, network: { [`POST ${URL}/api/messages`]: (r: any) => {
    const m = JSON.parse(r.body);
    posts.push(m);
    return posts.length === 1 ? { status: 500, body: {} } : { body: { id: `o${posts.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, thread: true, client_id: m.client_id } };
  } } });
  await go(app, "id:page-prs-open", "text:Fix login");
  await app.waitFor("id:pr-composer-input");
  await app.type("id:pr-composer-input", "Is it safe?");
  await app.press("id:pr-composer-send");
  await app.waitUntil(() => posts.length === 1 && app.value("id:pr-composer-input") === "Is it safe?");
  await go(app, "id:pr-chat-task-T-0009", "id:pr-composer-send");
  await app.waitUntil(() => posts.length === 2);
  expect([posts.map((m) => m.reply_to), posts[1].client_id === posts[0].client_id]).toEqual([["T-0005", "T-0009"], false]);
});

test("an agreed step leaves what was being written about the pull request as it was", async () => {
  const posts: any[] = [];
  const app = await start({
    said: [{ id: "x3", ts: at(5), from: "lead@studio", kind: "notice", ref: "T-0005", thread: true, re: "x2", text: "A retry would help.", proposal: "Add a retry." }],
    network: { [`POST ${URL}/api/messages`]: (r: any) => { const m = JSON.parse(r.body); posts.push(m); return { body: { id: `o${posts.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, thread: true, client_id: m.client_id } }; } },
  });
  await go(app, "id:page-prs-open", "text:Fix login");
  await app.waitFor("id:pr-composer-input");
  await app.type("id:pr-composer-input", "Is it safe?");
  await go(app, "id:pr-act", "id:pr-act-hint >> text:Cancel");
  expect(app.value("id:pr-composer-input")).toBe("Is it safe?");
  await app.press("id:pr-act");
  await app.waitFor("id:pr-act-hint");
  await app.press("id:pr-composer-send");
  await app.waitUntil(() => posts.length === 1);
  expect([posts[0].text, posts[0].act]).toEqual(["Add a retry.", true]);
  expect([app.value("id:pr-composer-input"), app.shows("id:pr-act-hint")]).toEqual(["Is it safe?", false]);
});

const second = { ...pr, id: "acme/web#8", number: 8, title: "Other thing", headRef: "other", linkedTasks: [] };
for (const [name, linkedTasks] of [["in its task's conversation", pr.linkedTasks], ["before it has a task", []]] as const)
  test(`a reply that comes once another pull request is open (${name}) does not turn that one's words to the first one's task`, async () => {
    const said: any[] = [], orders: any[] = [];
    let reply!: () => void;
    const held = new Promise<void>((done) => (reply = done)), first = () => said.length + orders.length === 1;
    const app = await start({ network: {
      [`GET ${URL}/api/prs`]: { body: { items: [{ ...pr, linkedTasks }, second], repos: ["acme/web"], updatedAt: at(1), ops: [] } },
      [`POST ${URL}/api/messages`]: async (r: any) => { const m = JSON.parse(r.body); said.push(m); if (first()) await held; return { body: { id: `o${said.length}`, ts: at(0), from: "owner", kind: "owner", text: m.text, ref: m.reply_to, thread: true, client_id: m.client_id } }; },
      [`POST ${URL}/api/prs/action`]: async (r: any) => { const m = JSON.parse(r.body); orders.push(m); if (first()) await held; return { body: { ok: true, taskId: `T-00${m.number}` } }; },
    } });
    await go(app, "id:page-prs-open", "text:Fix login");
    await app.waitFor("id:pr-composer-input");
    await app.type("id:pr-composer-input", "Is it safe?");
    await app.press("id:pr-composer-send");
    await app.waitUntil(first);
    await app.press("text:Other thing");
    await app.waitUntil(() => app.texts("id:pr-detail-title")[0] === "Other thing");
    reply();
    await app.waitUntil(() => !app.shows("id:pr-thinking"));
    await app.type("id:pr-composer-input", "And this one?");
    await app.press("id:pr-composer-send");
    await app.waitUntil(() => said.length + orders.length === 2);
    expect([orders.at(-1)?.number, orders.at(-1)?.note]).toEqual([8, "And this one?"]);
    await app.waitFor("text:/T-008/"); // its own task is the one talked with from here
  });

test("a message about a pull request that could not be sent after its page was left is told of", async () => {
  const { app, fail } = await failingMessage("messages", pr.linkedTasks);
  await go(app, "id:page-tasks-open");
  await app.waitUntil(() => !app.shows("id:pr-composer-input"));
  fail();
  await app.waitFor("text:/Couldn’t send what you said about acme/");
});

test("an agreed step keeps its hint on every page of the pull request, and emptied on one it is a question again on all", async () => {
  const posts: any[] = [];
  const app = await start({
    said: [{ id: "x3", ts: at(5), from: "lead@studio", kind: "notice", ref: "T-0005", thread: true, re: "x2", text: "A retry would help.", proposal: "Add a retry." }],
    network: { [`POST ${URL}/api/messages`]: (r: any) => { posts.push(JSON.parse(r.body)); return { status: 500, body: {} }; } },
  });
  await go(app, "id:page-prs-open", "text:Fix login", "id:pr-act");
  await app.waitFor("id:pr-act-hint");
  await go(app, "text:Open task", "id:msg-pr-open-web#7");
  await app.waitUntil(() => app.value("id:pr-composer-input") === "Add a retry." && app.shows("id:pr-act-hint"));
  await app.clear("id:pr-composer-input");
  await app.waitUntil(() => !app.shows("id:pr-act-hint"));
  await app.back(); await app.waitFor("id:task-prs");
  await app.back(); await app.waitFor("id:pr-act");
  expect(app.value("id:pr-composer-input")).toBe("");
  expect(app.shows("id:pr-act-hint")).toBe(false);
  await app.type("id:pr-composer-input", "Is it safe?");
  await app.press("id:pr-composer-send");
  await app.waitUntil(() => posts.length === 1);
  expect([posts[0].text, posts[0].act]).toEqual(["Is it safe?", undefined]);
});
