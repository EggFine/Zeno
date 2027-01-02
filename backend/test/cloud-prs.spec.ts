// What the owner presses and writes on a pull request goes through the Worker's inbox to the primary machine.
import { expect, mock, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { P } from "../src/core";
import { dispatchPrAction, resetPrCacheForTest, setPrDiscuss, setPrRunners } from "../src/prs";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

const pr = { repo: "acme/tables", number: 7, headSha: "a".repeat(40) };
/** The item that a call of the app leaves in the inbox. */
async function queued(path: string, body: object): Promise<any> {
  const inbox: any[] = [];
  const self = Object.assign(Object.create(Hub.prototype), { machineIps: new Map(), level: () => "ok", who: async () => ({ email: "me" }), toInbox: (it: any) => inbox.push(it) });
  const r: Response = await Hub.prototype.handle.call(self, new Request(`https://hub.test${path}`, { method: "POST", body: JSON.stringify(body) }));
  expect(r.status).toBe(200);
  return inbox[0];
}

test("a press of Merge says when the owner's list was read; an older app does not, and nonsense is dropped", async () => {
  for (const [path, more] of [["/api/prs/merge", {}], ["/api/prs/action", { action: "resolve_conflict_and_merge" }]] as const) {
    expect(await queued(path, { ...pr, ...more, seenAt: "2026-12-30T10:00:00Z" })).toMatchObject({ seenAt: "2026-12-30T10:00:00.000Z" });
    for (const seenAt of [undefined, 7, "soon"]) expect("seenAt" in await queued(path, { ...pr, ...more, seenAt })).toBe(false);
  }
});

test("the first words in a pull request's conversation arrive whole", async () => {
  resetPrCacheForTest();
  for (const d of ["tasks/inbox", "decisions/open", "journal"]) mkdirSync(P(d), { recursive: true });
  setPrRunners({ gh: async () => ({ code: 0, out: "{}", err: "" }) });
  let heard = "";
  setPrDiscuss(async ({ note }) => { heard = note; return "T-0001"; });
  try {
    const text = `${"Before this goes in, please look at every table again. ".repeat(120)}And keep the public API as it is.`;
    expect(await dispatchPrAction({}, await queued("/api/prs/action", { ...pr, action: "custom", note: text }))).toMatchObject({ ok: true });
    expect([heard.length, heard.slice(-34)]).toEqual([text.length, text.slice(-34)]);
  } finally { setPrDiscuss(null); setPrRunners({}); resetPrCacheForTest(); }
});
