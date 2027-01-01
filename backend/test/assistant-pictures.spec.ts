// The chat assistant looks at the pictures a message came with, before it decides who gets the work.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FallbackModel, type Model, routeWithoutModel, think } from "../src/brain";
import { ATTACH_DIR, picturesIn, withAttachments } from "../src/server";

const dir = join(ATTACH_DIR, "pictures-spec"), png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
mkdirSync(dir, { recursive: true });
const file = (name: string, data: Buffer | string = png) => { writeFileSync(join(dir, name), data); return join(dir, name); };
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const store = { status: () => ({ hosts: [] }), list: () => [], read: () => null, act: async () => ({ ok: true, id: "T-0009" }) } as any;

test("only pictures that came with the message, of a type and size the model takes, and four at most", () => {
  const big = file("big.png", Buffer.concat([png, Buffer.alloc(3_800_000)]));
  const text = withAttachments("看看这个报错", [file("a.png"), file("notes.csv", "a,b\n"), big, join(dir, "gone.png")]);
  expect(picturesIn(text)).toEqual([{ type: "image/png", data: png.toString("base64") }]);
  expect(picturesIn(withAttachments("x", [1, 2, 3, 4, 5, 6].map((i) => file(`${i}.png`))))).toHaveLength(4);
  expect(picturesIn(`看 - ${join(dir, "a.png")}`)).toEqual([]); // a path typed in the message is words
  expect(picturesIn(withAttachments("x", [join(process.cwd(), "assets/icon/icon.png"), join(dir, "..", "..", "x.png")]))).toEqual([]);
});

test("it is shown them once, with the message, and told so", async () => {
  const turns: [string, number][] = [];
  const model: Model = { open: async () => ({ send: async (t, p) => { turns.push([t, p?.length ?? 0]); return turns.length === 1 ? "not json" : '{"calls": [], "reply": "是登录页的 500 错误"}'; }, close() {} }) };
  const out = await think({ text: "这是什么错？", pictures: [{ type: "image/png", data: "AA==" }] }, store, model, () => {});
  expect(out.reply).toBe("是登录页的 500 错误");
  expect(turns.map((t) => t[1])).toEqual([1, 0]);
  expect(turns[0]![0]).toContain("You see the picture the owner sent");
});

test("the next model is shown them too when the first one fails", async () => {
  const seen: number[] = [];
  const bad: Model = { open: async () => ({ send: async () => { throw new Error("quota"); }, close() {} }) };
  const good: Model = { open: async () => ({ send: async (_t, p) => { seen.push(p?.length ?? 0); return "ok"; }, close() {} }) };
  const c = await new FallbackModel([bad, good]).open("s");
  expect(await c.send("x", [{ type: "image/png", data: "AA==" }])).toBe("ok");
  expect(seen).toEqual([1]);
});

test("without an account the owner is told what to do, and where the message went", async () => {
  const none = await routeWithoutModel(store, { text: "你好", why: new Error("No Claude account available") });
  const busy = await routeWithoutModel(store, { text: "你好", why: new Error("model timeout") });
  expect([none.id, none.note.includes("T-0009"), busy.note.includes("T-0009")]).toEqual(["T-0009", true, true]);
  expect(none.note).toMatch(/AI 账号|AI accounts/);
  expect(none.note).not.toBe(busy.note);
});
