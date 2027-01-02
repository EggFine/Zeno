import { expect, mock, test } from "bun:test";
import { badgeCount } from "../../src/state/badge";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
// The Worker has its own runtime types; Bun supplies the bindings above.
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

const status = (decisions: { id: string; kind: string; held: boolean }[]) => ({ decisions });

test("the badge counts the hub's open cards, not the ask events still in the feed", () => {
  // D-0004 answered from the chat: the hub closed it, but its ask event stays in the feed and no owner message names it
  expect(badgeCount(status([]), new Set(), 1)).toBe(0);
});

test("a card answered in this app leaves the badge before the hub's status catches up", () => {
  const open = status([{ id: "D-0001", kind: "decision", held: true }]);
  expect(badgeCount(open, new Set(), 1)).toBe(1);
  expect(badgeCount(open, new Set(["D-0001"]), 0)).toBe(0);
});

test("proposals count even while unheld; decisions only once held", () => {
  const s = status([
    { id: "P-0002", kind: "proposals", held: false },
    { id: "D-0003", kind: "decision", held: false },
    { id: "D-0004", kind: "menu", held: true },
  ]);
  expect(badgeCount(s, new Set(), 0)).toBe(2);
});

test("before the dashboard arrives the feed's asks are all there is", () => {
  expect(badgeCount(null, new Set(), 2)).toBe(2);
});

/** The number the Worker puts in the push of `ev`. */
const inPush = (s: unknown, ev: object): number =>
  Hub.prototype.notification.call({ get: (k: string) => k === "status" ? s : undefined }, { from: "lead@mac", text: "x", ...ev }).payload.badge;

test("a push counts the same cards as the app", () => {
  const card = (id: string, kind: string, held: boolean) => ({ id, kind, held });
  for (const [cards, n] of [
    [[], 0],
    [[card("D-0001", "decision", true)], 1],
    [[card("D-0001", "decision", false)], 0], // the judge still reads it
    [[card("P-0002", "proposals", false), card("D-0003", "decision", false), card("D-0004", "menu", true)], 2],
  ] as const) {
    const s = status([...cards]);
    expect(badgeCount(s, new Set(), 0)).toBe(n);
    expect(inPush(s, { kind: "notice", ref: "T-0001" })).toBe(n);
  }
});

test("the push of a new card counts it once, whether or not the dashboard has it yet", () => {
  const ev = { kind: "decision", ref: "D-0005" };
  expect(inPush(null, ev)).toBe(1);
  expect(inPush(status([{ id: "D-0005", kind: "decision", held: false }]), ev)).toBe(1);
  expect(inPush(status([{ id: "D-0005", kind: "decision", held: true }]), ev)).toBe(1);
  expect(inPush(status([{ id: "D-0001", kind: "decision", held: true }]), ev)).toBe(2);
});
