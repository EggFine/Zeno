import { describe, expect, open as openApp, test } from "nsh/test";
import { createDemoHub, isDemo } from "../src/state/demo";

const open = async (...args: Parameters<typeof openApp>) => { const app = await openApp(...args); await app.waitUntil(() => app.texts().length > 0); return app; }; // the first paint can come after open returns

describe("demo server", () => {
  test("demo addresses are recognised, real ones are not", () => {
    expect(isDemo("http://demo")).toBe(true);
    expect(isDemo("demo")).toBe(true);
    expect(isDemo("https://demo.example.com")).toBe(false);
    expect(isDemo("https://zeno.acme.workers.dev")).toBe(false);
  });

  test("signs in with any code and a message becomes a finished task", async () => {
    const hub = createDemoHub({ pace: 0 });
    expect((await hub.handle("POST", "/api/auth/start", { email: "x@y.z" })).data).toEqual({ ok: true, delivery: "demo" });
    expect((await hub.handle("POST", "/api/auth/verify", { code: "ANYTHING", totp: "123456" })).status).toBe(200);
    const frames: string[] = [];
    hub.connect((f) => frames.push(f));
    const before = hub.status().tasks.done;
    await hub.handle("POST", "/api/messages", { text: "Check the website for broken links" });
    expect(hub.status().tasks.done).toBe(before + 1);
    const feed = (await hub.handle("GET", "/api/feed")).data as { events: { from: string; text: string }[] };
    expect(feed.events.some((e) => e.from === "lead@studio" && e.text.includes("214 links"))).toBe(true);
    expect(frames.some((f) => f.includes("$status"))).toBe(true);
  });

  test("a question is discussed where it is asked, and only an agreed step starts work", async () => {
    const hub = createDemoHub({ pace: 0 });
    const thread = async (id: string) => ((await hub.handle("GET", `/api/tasks/get?id=${id}`)).data as { state: string; events: { from: string; text: string; proposal?: string; thread?: boolean }[] });
    const sent = (await hub.handle("POST", "/api/prs/action", { repo: "longbridge/nsh", number: 8559, action: "custom", note: "Is this safe to merge?" })).data as { taskId: string };
    const talk = await thread(sent.taskId);
    expect(talk.state).toBe("discussion");
    expect(talk.events.map((e) => e.from)).toEqual(["owner", "hub"]);
    await hub.handle("POST", "/api/messages", { text: talk.events[1].proposal, reply_to: sent.taskId, thread: true, act: true });
    expect((await thread(sent.taskId)).state).toBe("done");

    // in the main chat: one answer, kept with the general discussion, and no new work
    const before = hub.status().tasks.done;
    for (const text of ["Is the cache worth it?", "And for search?"]) await hub.handle("POST", "/api/messages", { text });
    expect(hub.status().tasks.done).toBe(before);
    expect((await thread("T-0100")).events.filter((e) => e.proposal).length).toBe(2);
  });

  test("answering the open decision closes it", async () => {
    const hub = createDemoHub({ pace: 0 });
    expect(hub.status().decisions.map((d) => d.id)).toEqual(["D-0041", "P-0007"]);
    await hub.handle("POST", "/api/messages", { text: "D-0041 A", reply_to: "D-0041" });
    expect(hub.status().decisions.map((d) => d.id)).toEqual(["P-0007"]);
    await hub.handle("POST", "/api/messages", { text: "All right, but what is 2 about?", reply_to: "P-0007" }); // a question leaves the proposals open
    expect(hub.status().decisions.map((d) => d.id)).toEqual(["P-0007"]);
    await hub.handle("POST", "/api/messages", { text: "2", reply_to: "P-0007" });
    expect(hub.status().decisions).toEqual([]);
  });

  test("history, task detail, channels, files and settings answer", async () => {
    const hub = createDemoHub({ pace: 0 });
    const list = (await hub.handle("GET", "/api/tasks?limit=30&offset=0&q=login")).data as { tasks: { id: string }[]; total: number };
    expect(list.tasks.map((t) => t.id)).toEqual(["T-0116"]);
    const task = (await hub.handle("GET", "/api/tasks/get?id=T-0116")).data as { decisions: string[]; events: unknown[] };
    expect(task.decisions).toEqual(["D-0041"]);
    expect(task.events.length).toBeGreaterThan(0);
    const ch = (await hub.handle("GET", "/api/channels")).data as { channels: { slug: string }[] };
    expect(ch.channels.map((c) => c.slug)).toEqual(["website"]);
    expect((await hub.handle("GET", "/api/files/read?path=memory%2Fpreferences.md")).status).toBe(200);
    expect((await hub.handle("GET", "/media/demo-report.md")).text).toContain("PR #42");
    expect((await hub.handle("PUT", "/api/settings", { max_parallel: 2 })).status).toBe(200);
  });
});

describe("demo in the app", () => {
  test("the test account opens a working chat at once, without codes or any network", async () => {
    const app = await open("../App.tsx", { network: {} });
    await app.waitFor("Sign in to Zeno");
    await app.press("id:login-email");
    await app.type("id:email", "Demo@zeno.example");
    await app.press("id:send-code");
    await app.waitFor("id:today");
    await app.press("id:focus-next");
    await app.waitFor("text:/Merge PR #42/");
    expect(app.storage()["hub.url"]).toBe("http://demo");
    expect(app.storage()["hub.email"]).toBe("demo@zeno.example");
  });

  for (const platform of ["macos", "windows", "linux"] as const) {
    test(`${platform}: a decision card is a quiet panel of the theme's own color, in both appearances`, async () => {
      const app = await open("../App.tsx", { platform, width: 1200, height: 800, network: {}, storage: { "hub.url": "http://demo", "hub.token": "demo", "hub.email": "demo@zeno.example" } });
      await app.waitFor("id:focus-next");
      for (let i = 0; i < 6 && !app.shows("id:ask-card-D-0041"); i++) { await app.press("id:focus-next"); await app.wait(30); }
      for (const [scheme, card] of [["dark", "#191a1cff"], ["light", "#f5f5f6ff"]] as const) {
        await app.setColorScheme(scheme);
        await app.waitUntil(() => app.viewStyle("id:ask-card-D-0041")?.backgroundColor === card);
      }
    });
  }

  test("the visible Try the demo link opens the demo on every platform", async () => {
    const app = await open("../App.tsx", { network: {} });
    await app.waitFor("id:try-demo");
    await app.press("id:try-demo");
    await app.waitFor("id:today");
    expect(app.storage()["hub.url"]).toBe("http://demo");
  });

  test("the address demo signs in with the codes it shows", async () => {
    const app = await open("../App.tsx", { network: {} });
    await app.waitFor("Sign in to Zeno");
    await app.press("id:login-email");
    await app.clear("id:url");
    await app.type("id:url", "demo");
    await app.type("id:email", "review@example.com");
    await app.press("id:send-code");
    await app.waitFor("text:/Demo server: enter DEMO2026/");
    await app.type("id:totp", "000000");
    await app.type("id:code", "DEMO2026");
    await app.waitFor("id:today");
  });

  test("an iPad upright and turned: the PR list stays above the open one, and what was typed about it stays too", async () => {
    const storage = { "hub.url": "http://demo", "hub.token": "demo", "hub.email": "demo@zeno.example", "hub.notifyAsked": "1" };
    const app = await open("../App.tsx", { network: {}, storage, width: 744, height: 1133, platform: "ios" });
    await app.waitFor("id:today");
    await app.press("id:page-prs-open");
    await app.waitFor("id:pr-row-acme-mobile-8625");
    await app.press("id:pr-row-acme-mobile-8625");
    await app.waitFor("id:pr-detail-scroll");
    expect(app.shows("id:pr-row-acme-mobile-8625")).toBe(true);
    // upright there is no room beside the page: the talk about the PR is a tab of it
    expect(app.shows("id:talk")).toBe(false);
    expect(app.shows("id:pr-tab-chat")).toBe(true);
    await app.type("id:pr-composer-input", "Check the side panel too");
    await app.setViewport(1133, 744);
    await app.waitFor("id:talk >> id:pr-composer-input");
    expect(app.shows("id:pr-tab-chat")).toBe(false);
    expect(app.value("id:pr-composer-input")).toBe("Check the side panel too");
    await app.clear("id:pr-composer-input");
    await app.type("id:pr-composer-input", "Check the top panel");
    await app.setViewport(744, 1133);
    await app.waitUntil(() => !app.shows("id:talk"));
    expect(app.value("id:pr-composer-input")).toBe("Check the top panel");

    // merged beside its talk, it leaves the list
    await app.setViewport(1133, 744);
    await app.waitFor("id:pr-merge-btn");
    await app.press("id:pr-merge-btn");
    await app.waitFor("id:pr-merge-confirm-btn");
    await app.press("id:pr-merge-confirm-btn");
    await app.waitUntil(() => !app.shows("id:pr-row-acme-mobile-8625"));
    expect(app.shows("id:prs-list-column")).toBe(true);
  });

  test("a phone turned on its side and back keeps the PR page that was open", async () => {
    const storage = { "hub.url": "http://demo", "hub.token": "demo", "hub.email": "demo@zeno.example", "hub.notifyAsked": "1" };
    const app = await open("../App.tsx", { network: {}, storage, width: 430, height: 932, platform: "ios" });
    await app.waitFor("id:today-prs");
    await app.press("id:today-prs");
    await app.waitFor("id:pr-row-acme-mobile-8625");
    await app.press("id:pr-row-acme-mobile-8625");
    await app.waitFor("id:page-pr");
    await app.type("id:pr-composer-input", "Check the side panel too");
    await app.setViewport(932, 430);
    await app.waitFor("id:pr-composer-input");
    expect(app.value("id:pr-composer-input")).toBe("Check the side panel too");
    await app.setViewport(430, 932);
    await app.waitFor("id:page-pr");
    expect(app.value("id:pr-composer-input")).toBe("Check the side panel too");
  });

  test("in a desktop window narrow as a phone the PR shortcuts leave a task opened from a PR alone", async () => {
    const storage = { "hub.url": "http://demo", "hub.token": "demo", "hub.email": "demo@zeno.example", "hub.notifyAsked": "1" };
    const app = await open("../App.tsx", { network: {}, storage, width: 700, height: 800, platform: "macos" });
    await app.waitFor("id:today");
    await app.press("id:today-prs");
    await app.waitFor("id:prs-filter-changes");
    await app.press("id:prs-filter-changes");
    await app.waitFor("id:pr-row-acme-mobile-8559");
    await app.keyboard.press("alt+j");
    await app.waitFor("id:page-pr");
    await app.press("label:Back to PR");
    await app.waitFor("id:prs-filter-ready");
    await app.press("id:prs-filter-ready");
    await app.waitFor("id:pr-row-acme-mobile-8625");
    await app.press("id:pr-row-acme-mobile-8625");
    await app.waitFor("id:pr-tab-details");
    await app.press("id:pr-tab-details");
    await app.waitFor("id:pr-linked-task-T-0116");
    await app.press("id:pr-linked-task-T-0116");
    await app.waitFor("id:page-task");
    await app.keyboard.press("alt+j");
    await app.wait(300);
    expect(app.shows("id:page-pr")).toBe(false);
    expect(app.shows("id:page-task")).toBe(true);
  });

  test("a press on the conversation ends typing, so the single-key shortcuts act on it", async () => {
    const storage = { "hub.url": "http://demo", "hub.token": "demo", "hub.email": "demo@zeno.example", "hub.notifyAsked": "1" };
    const app = await open("../App.tsx", { network: {}, storage, width: 1100, height: 800, platform: "linux" });
    await app.waitFor("text:/Merge PR #42/");
    await app.type("id:composer", "Hold on");
    await app.drag("id:timeline", { x: 1, y: 0 }, { hold: 0 }); // a click: nothing there is pressable
    await app.keyboard.press("shift+/");
    await app.waitFor("text:Focus the message box");
    expect(app.value("id:composer")).toBe("Hold on");
  });
});
