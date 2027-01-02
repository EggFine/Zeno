// A button does not end what an input method composes. Whatever the app then puts in the field (nothing, after Send)
// takes the place of the composed word at once, so the word does not stay there and go out with the next message.
import { describe, expect, test } from "nsh/test";
import { open } from "./open";

/** The app in the in-app demo. */
async function demo() {
  const app = await open("../App.tsx", { network: {}, storage: { "hub.lang": "zh" }, width: 1200, height: 820, platform: "macos" });
  await app.waitFor("id:try-demo");
  await app.press("id:try-demo");
  await app.waitFor("id:composer");
  return app;
}
type App = Awaited<ReturnType<typeof demo>>;

// The framework's `value` leaves out what is being composed, but the box is measured with it: a word of several lines
// makes it taller, and Return ends the word rather than sends.
const LONG = "ni hao ".repeat(60);

/** Sends a message with a word still composed after it: the box is back at the height it has when empty. */
async function sendComposing(app: App, box: string, send: string) {
  const height = () => app.layout(box)!.height;
  await app.type(box, "字");
  const line = height();
  await app.compose(box, LONG);
  await app.waitUntil(() => height() > line * 1.5);
  await app.press(send);
  expect(app.value(box)).toBe("");
  await app.waitUntil(() => height() <= line);
}

describe("a word still being composed", () => {
  test("is gone from the chat's box once the message is sent, and stays gone when it is taken back", async () => {
    const app = await demo();
    await app.type("id:composer", "第一条");
    await app.compose("id:composer", "ni hao");
    await app.press("id:send");
    expect(app.value("id:composer")).toBe("");
    await app.press("text:撤回");
    expect(app.value("id:composer")).toBe("第一条");
    await app.submit("id:composer");
    expect(app.value("id:composer")).toBe(""); // Return sent it: no word was left to end
  });

  test("is gone from a task's box once it is sent", async () => {
    const app = await demo();
    await app.press("id:page-tasks-open");
    await app.press("text:每周依赖检查");
    await app.waitFor("id:task-composer");
    await sendComposing(app, "id:task-composer", "id:task-send");
  });

  test("is gone from a PR's box once it is sent", async () => {
    const app = await demo();
    await app.press("id:page-prs-open");
    await app.waitFor("id:pr-composer-input");
    await sendComposing(app, "id:pr-composer-input", "id:pr-composer-send");
  });

  test("is gone from a search field that is cleared", async () => {
    const app = await open("./fixtures/composing.tsx", { width: 400, height: 200, platform: "ios" });
    await app.type("id:search", "依赖");
    await app.compose("id:search", "jian cha");
    await app.press("id:search-clear");
    expect(app.value("id:search")).toBe("");
    await app.submit("id:search");
    await app.waitFor("text:searched 1");
  });

  test("is gone from a field whose text is discarded", async () => {
    const app = await open("./fixtures/composing.tsx", { width: 400, height: 260, platform: "ios" });
    await app.type("id:name", "依赖");
    await app.compose("id:name", "jian cha");
    await app.press("id:name-discard");
    expect(app.value("id:name")).toBe("");
    await app.submit("id:name");
    await app.waitFor("text:named 1");
  });

  test("stays as long as only the owner writes", async () => {
    const app = await open("./fixtures/composing.tsx", { width: 400, height: 200, platform: "ios" });
    await app.type("id:search", "依赖");
    await app.compose("id:search", "jian");
    await app.compose("id:search", "jian cha");
    await app.submit("id:search"); // ends the word, as an input method does on Return
    expect(app.value("id:search")).toBe("依赖jian cha");
    expect(app.shows("text:searched 0")).toBe(true);
  });
});
