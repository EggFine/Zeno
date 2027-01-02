import { expect, test } from "bun:test";
import { answerOf, isPick, picksOf } from "../../src/state/answers";

const ev = (text: string, ref?: string) => ({ id: text, ts: "2026-11-06T05:56:00Z", kind: "owner", from: "owner", text, ref }) as any;

test("answerOf reads the owner's latest answer to a card", () => {
  expect(answerOf([ev("D-0116 A")], "D-0116")).toBe("A");
  expect(answerOf([ev("D-0116 A"), ev("D-0116 B")], "D-0116")).toBe("B");
  expect(answerOf([ev("改一下命名", "D-0117")], "D-0117")).toBe("改一下命名");
  expect(answerOf([ev("D-0115 A")], "D-0116")).toBeNull();
});

test("a pick from a proposals card is the numbers of its items, all or none; anything else is words", () => {
  for (const pick of ["2", "1, 3", "1，3", " 2 ", "all", "None", "all.", "1,7"]) expect([pick, isPick(pick, 3)]).toEqual([pick, true]);
  for (const words of ["what is 2 about?", "1 no 2 yes", "just the docs one", "allow the first", "", ",", ",1", "all but 2", "all right, but what does 2 remove?", "All?", "None of these are clear, what is 2 about?",
    "none yet", "all 里的 2 是什么？", "do 1 but what about 2?", "1,3: skip the rest", "7", "0", "12"]) expect([words, isPick(words, 3)]).toEqual([words, false]);
  expect([isPick("7"), isPick("2026")]).toEqual([true, false]); // how many items there are is not known
});

test("picksOf reads the lines a pick takes, with or without the owner's words after a colon", () => {
  const picks = (answer: string) => { const p = picksOf(answer, 3); return p && [...p]; };
  expect([picks("all"), picks("none"), picks("3,1"), picks("1,3: skip the rest"), picks("All: the small ones first"), picks("none：下周再说")]).toEqual([[1, 2, 3], [], [3, 1], [1, 3], [1, 2, 3], []]);
  for (const all of ["all of them", "all, thanks", "All of the above, please.", "全部", "都要。"]) expect([all, picks(all)]).toEqual([all, [1, 2, 3]]);
  for (const none of ["none of these", "none for now", "None, thank you!", "都不要", "不要。"]) expect([none, picks(none)]).toEqual([none, []]);
  for (const some of ["1、3", "1和3", "1,3.", " 1 3。"]) expect([some, picks(some)]).toEqual([some, [1, 3]]);
  for (const words of ["不要第 2 个", "全部里的 2 是什么？", "都要问一下吗", "1. 3 is fine too", "all of them but 2", "不要：2", "全部：除了 2", "不要：下周再说"]) expect([words, picks(words)]).toEqual([words, undefined]);
  expect([picks("2, 12"), picks("12"), picks("12: that one"), picks("all except 2"), picks("none of them, or 2?")]).toEqual([[2], undefined, undefined, undefined, undefined]);
});
