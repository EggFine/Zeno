import { open } from "nsh/test";

/** The app opened at its conversation: a phone shows it on a tab of its own, a wide window always beside the page. */
export const openChat: typeof open = async (path, options) => {
  const app = await open(path, options);
  await app.waitUntil(() => app.count("id:page-chat-open") + app.count("id:talk") > 0);
  if (app.count("id:page-chat-open")) await app.press("id:page-chat-open");
  return app;
};
