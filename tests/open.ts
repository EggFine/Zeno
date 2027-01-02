import { open as openApp } from "nsh/test";

/** What a test does to a view it names. */
const ACTS = ["press", "rightClick", "longPress", "type", "clear", "submit", "paste", "compose", "hover", "scroll", "drag", "dragAndHold", "dropFiles"] as const;

/** The app once it has drawn. nsh's own `open` can answer before the first paint, its steps act on what is there at that moment, and
 *  what a page shows of the server comes later still: on a busy machine a test pressed what was not there yet. Here each step waits
 *  for the view it names, and when that never comes the step itself fails and says what is on screen. */
export const open: typeof openApp = async (entry, options) => {
  const app = await openApp(entry, options), steps = app as unknown as Record<string, (on: string, ...more: unknown[]) => Promise<void>>;
  for (const act of ACTS) {
    const go = steps[act]!.bind(app);
    steps[act] = async (on, ...more) => { await app.waitFor(on).catch(() => {}); return go(on, ...more); };
  }
  await app.waitUntil(() => app.texts().length > 0);
  return app;
};
