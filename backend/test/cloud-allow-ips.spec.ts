// The allow-list an owner saves in the app goes to the primary, which applies it; until then the Worker runs on the old one.
import { expect, mock, test } from "bun:test";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

test("going back to the list in force reaches the primary while another one is on its way there", async () => {
  const kv = new Map<string, any>(), inbox: string[] = [], noop = () => {};
  const self = Object.assign(Object.create(Hub.prototype), {
    env: { HUB_ALLOW_IPS: "203.0.113.7" }, mem: new Map(), ctx: { getWebSockets: () => [] },
    sql: { exec: () => { kv.delete("allow_pending"); return { toArray: () => [] }; } },
    get: (k: string) => kv.get(k) ?? null, set: (k: string, v: unknown) => void kv.set(k, v),
    who: async () => ({ email: "me" }), recentMachineIps: () => [], origin: () => [], alert: noop, touchHost: noop, level: () => "ok",
    toInbox: (it: { value: string }) => void inbox.push(it.value),
  });
  const save = async (...entries: string[]) => (await Hub.prototype.handle.call(self, new Request("https://hub.test/api/allow-ips", { method: "PUT", headers: { "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify({ entries }) }))).json();
  await save("203.0.113.7"); // in force already
  expect(inbox).toEqual([]);
  expect((await save("203.0.113.7", "192.0.2.44")).pending.value).toBe("203.0.113.7,192.0.2.44");
  expect((await save("203.0.113.7")).pending).toBeNull();
  expect(inbox).toEqual(["203.0.113.7,192.0.2.44", "203.0.113.7"]); // the primary takes them in order: the address is off again
  kv.set("allow_pending", { value: "192.0.2.55", at: 1, error: "not applied" }); // that one never took effect: nothing to undo
  await save("203.0.113.7");
  expect(inbox.length).toBe(2);
});
