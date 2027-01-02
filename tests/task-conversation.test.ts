import { describe, expect, test } from "nsh/test";
import { awaitingAnswer, awaitingReply, openProposal, settleThinking, unanswered } from "../src/state/discuss";
import { rows, sentAt, taskConversation, type TaskInfo, type HubEvent } from "../src/state/hub";

test("task request, intervening results and follow-ups share chronological order", () => {
  const task: TaskInfo = { id: "T-1004", title: "Thread", agent: "lead", created: "2026-11-08T01:00:00Z", request: "Original request", runs: [
    { ts: "2026-11-08T02:00:00Z", host: "linux", cli: "codex", status: "waiting", summary: "First result" },
    { ts: "2026-11-09T02:00:00Z", host: "linux", cli: "codex", status: "done", summary: "Final result" },
  ] };
  const events: HubEvent[] = [{ id: "followup", ts: "2026-11-09T09:00:00+08:00", from: "owner", kind: "owner", text: "Follow-up" },
    { id: "final", ts: "2026-11-09T02:00:00Z", from: "lead", kind: "notice", text: "Final result" }];
  expect(taskConversation(task, events).map((e) => e.text)).toEqual(["Original request", "First result", "Follow-up", "Final result"]);
  expect(events).toHaveLength(2);
});

test("shows a request's attached images as media, not host paths", () => {
  const request = "Images do not show\n\nAttached images from the owner (absolute paths on the primary host; open them to see; a .md is a long text the owner pasted, already included above):\n- /home/u/.zeno/attachments/k/1796-a-image.png\n- /home/u/.zeno/attachments/k/1797-b-image.png";
  const [e] = taskConversation({ id: "T-1", title: "t", agent: "lead", request, created: "2026-12-04T00:00:00Z" } as TaskInfo, []);
  expect(e.text).toBe("Images do not show");
  expect(e.attachments).toEqual(["/media/1796-a-image.png", "/media/1797-b-image.png"]);
});

test("a waiting notice already carrying a run's summary is not shown twice", () => {
  const task: TaskInfo = { id: "T-1005", title: "Parked", agent: "lead", created: "2026-11-08T01:00:00Z", runs: [
    { ts: "2026-11-08T02:00:00Z", host: "linux", cli: "codex", status: "waiting", summary: "Still reviewing" },
  ] };
  // what notify() posts for a parked run: the summary, then the waiting line; non-chat tasks also get the title first
  const events: HubEvent[] = [{ id: "notice", ts: "2026-11-08T02:00:01Z", from: "lead@linux", kind: "notice", ref: "T-1005", text: "Still reviewing\n等待: 下一轮评审" },
    { id: "titled", ts: "2026-11-08T03:00:00Z", from: "lead@linux", kind: "notice", ref: "T-1005", text: "Parked\nStill reviewing\n等待: 下一轮评审" }];
  expect(taskConversation(task, events).map((e) => e.id)).toEqual(["notice", "titled"]);
});

test("a message sent now sorts after everything shown, though the device's clock is behind", () => {
  const now = Date.parse("2026-12-23T01:00:00.000Z");
  expect(sentAt([], now)).toBe("2026-12-23T01:00:00.000Z");
  expect(sentAt([{ ts: "2026-12-23T00:59:00.000Z" }], now)).toBe("2026-12-23T01:00:00.000Z");
  expect(sentAt([{ ts: "2026-12-23T01:01:30.000Z" }, { ts: "bad" }], now)).toBe("2026-12-23T01:01:30.001Z");
});

test("the hub's copy of a message sent from here keeps its row, so nothing below it moves", () => {
  const mine: HubEvent = { id: "local:1", ts: "2026-12-23T01:00:00.000Z", from: "owner", kind: "owner", text: "Hello" };
  expect(rows([{ ...mine, id: "e1", client_id: "local:1" }]).map((r) => r.key)).toEqual(rows([mine]).map((r) => r.key));
});

test("what was discussed comes back from the task's file once the feed has dropped it, and only then", () => {
  const task: TaskInfo = { id: "T-1006", title: "Cache", agent: "dev", created: "2026-12-30T01:00:00Z", discussions: [
    { ts: "2026-12-30T02:00:00Z", question: "Is it safe?", answer: "Yes.", proposal: "Ship it" }, { ts: "2026-12-30T03:00:00Z", decision: "Ship it with a test" }] };
  expect(taskConversation(task, []).map((e) => [e.from, e.text, !!e.act])).toEqual([["owner", "Is it safe?", false], ["hub", "Yes.", false], ["owner", "Ship it with a test", true]]);
  const live: HubEvent[] = [{ id: "q", ts: "2026-12-30T01:59:00Z", from: "owner", kind: "owner", ref: "T-1006", thread: true, text: "Is it safe?" }, { id: "a", ts: "2026-12-30T02:00:00Z", from: "hub", kind: "notice", ref: "T-1006", thread: true, re: "q", text: "Yes." }];
  expect(taskConversation(task, live).map((e) => e.id)).toEqual(["q", "a", "talk:T-1006:1:q"]);
});

describe("waiting for an answer", () => {
  const at = (s: number) => new Date(Date.parse("2026-12-30T10:00:00Z") + s * 1000).toISOString();
  const now = Date.parse(at(60));
  const ask = (id: string, s: number): HubEvent => ({ id, ts: at(s), from: "owner", kind: "owner", ref: "T-1", thread: true, text: id });
  const reply = (re: string | undefined, s: number, more: Partial<HubEvent> = {}): HubEvent => ({ id: `r${s}`, ts: at(s), from: "hub", kind: "notice", ref: "T-1", thread: true, text: "ok", ...(re ? { re } : {}), ...more });

  test("lasts until that very message is answered, or for a while", () => {
    expect(awaitingAnswer([ask("a", 0)], now)?.id).toBe("a");
    expect(awaitingAnswer([ask("a", 0), ask("b", 5), reply("a", 9)], now)?.id).toBe("b"); // the first answer does not end the second wait
    expect(awaitingAnswer([ask("a", 0), reply("a", 9)], now)).toBe(undefined);
    expect(awaitingAnswer([ask("a", 0), reply(undefined, 9)], now)).toBe(undefined); // an older hub names no message
    expect(awaitingAnswer([ask("a", 0)], now + 6 * 60_000)).toBe(undefined);
    expect(awaitingAnswer([ask("a", 0)], now, "T-2")).toBe(undefined);
    // asked in the main chat: the task's file brings the question back under another id than the answer names
    const task: TaskInfo = { id: "T-1", title: "", agent: "lead", discussions: [{ ts: at(9), question: "why?", answer: "ok" }] };
    expect(awaitingAnswer(taskConversation(task, [reply("main-chat-event", 9, { thread: undefined })]), now)).toBe(undefined);
  });

  test("is over when the hub could not handle it, no machine is there, or it took too long, until an answer or another message", () => {
    const late = now + 6 * 60_000, lost = reply("a", 1, { failed: true });
    expect(unanswered([ask("a", 0)], now)).toBe(undefined); // still on its way
    expect(unanswered([ask("a", 0)], late)).toEqual({ event: ask("a", 0) });
    expect(unanswered([ask("a", 0)], now + 25 * 3600_000)).toBe(undefined); // history
    expect(awaitingAnswer([ask("a", 0), lost], now)).toBe(undefined);
    expect(unanswered([ask("a", 0), lost], now)).toMatchObject({ event: { id: "a" }, told: { id: "r1" } });
    expect(unanswered([ask("a", 0), lost, reply(undefined, 9)], now)?.told?.id).toBe("r1"); // what the task says later does not handle it
    expect(unanswered([ask("a", 0), lost, ask("b", 5)], now)).toBe(undefined); // sent again
    expect(unanswered([ask("a", 0), lost, reply("a", 9)], now)).toBe(undefined);
    expect(unanswered([ask("a", 0), reply(undefined, 9)], late)).toBe(undefined);
    expect(unanswered([ask("a", 0), { ...ask("card", 9), text: "D-0001 A" }], late)?.event.id).toBe("a"); // answering a card is no answer to the question
    expect(unanswered([{ ...ask("a", 0), id: "local:1" }], late)).toBe(undefined); // not sent yet
    // the cloud holds it while every machine is offline: its line names the message, not the task
    const held: HubEvent = { id: "h", ts: at(0), from: "hub", kind: "system", ref: "a", text: "offline" };
    expect(awaitingAnswer([ask("a", 0)], now, "T-1", [held])).toBe(undefined);
    expect(unanswered([ask("a", 0)], now, "T-1", [held])?.held?.text).toBe("offline");
    expect(unanswered([ask("a", 0), reply("a", 9)], now, "T-1", [held, reply("a", 9)])).toBe(undefined);
    const heard = (seen: number) => [awaitingAnswer([ask("a", 0)], now, "T-1", [held], seen)?.id, unanswered([ask("a", 0)], now, "T-1", [held], seen)?.held?.id];
    expect(heard(Date.parse(held.ts) - 600_000)).toEqual([undefined, "h"]); // last there before the line
    expect(heard(Date.parse(held.ts) + 1)).toEqual(["a", undefined]); // one is back
    // an order in the general discussion is answered with the task made from it
    const made = reply("a", 3, { ref: "T-9" });
    expect([awaitingAnswer([ask("a", 0)], now, "T-1", [made]), unanswered([ask("a", 0)], late, "T-1", [made])]).toEqual([undefined, undefined]);
  });

  test("a proposed step can be taken until the owner says something else", () => {
    const p = reply("a", 9, { proposal: "Do it" });
    expect(openProposal([ask("a", 0), p])?.id).toBe("r9");
    expect(openProposal([ask("a", 0), p, ask("b", 20)])).toBe(undefined);
  });

  test("the thinking mark in the main chat gives way to its answer", () => {
    const mark: HubEvent = { ...reply("a", 1, { thinking: true }), id: "mark", thread: undefined };
    expect(settleThinking([mark], now).length).toBe(1);
    expect(settleThinking([mark, reply("a", 9)], now).map((e) => e.id)).toEqual(["r9"]);
    expect(settleThinking([mark], now + 6 * 60_000)).toEqual([]);
  });

  describe("in the main chat", () => {
    const say = (id: string, s: number, more: Partial<HubEvent> = {}): HubEvent => ({ id, ts: at(s), from: "owner", kind: "owner", text: `say ${id}`, ...more });
/** What the chat assistant says or makes: it names the message as `answers`. */
    const back = (to: string | undefined, s: number, more: Partial<HubEvent> = {}) => reply(undefined, s, { thread: undefined, ref: undefined, kind: "system", assistant: true, ...(to ? { answers: to } : {}), ...more });
    const waits = (...view: HubEvent[]) => awaitingReply(view, now)?.event.id;

    test("it is owed from the moment the message is sent until that message is answered, could not be handled, or a while passed", () => {
      expect(waits(say("local:1", 0))).toBe("local:1"); // still on its way to the hub
      expect(waits(say("a", 0), back("a", 9))).toBe(undefined);
      expect(waits(say("a", 0), back(undefined, 9, { kind: "notice", failed: true, re: "a" }))).toBe(undefined);
      expect(waits(say("a", 0), say("b", 5), back("a", 9))).toBe("b");
      expect(waits(say("a", 0), say("b", 5), back("b", 9))).toBe("a");
      expect(waits(say("a", 0), { ...back(undefined, 9, { assistant: undefined }), from: "dev@pc", ref: "T-1" })).toBe("a"); // a report meanwhile is no answer
      expect(waits(say("a", 0), back(undefined, 9))).toBe(undefined); // an older hub names no message
      expect(awaitingReply([say("a", 0)], now + 6 * 60_000)).toBe(undefined);
    });

    test("none is owed for a card's answer, a bare ok, or while no machine is there", () => {
      expect(waits(say("a", 0, { text: "D-0001 A" }), say("b", 1, { text: "the first", ref: "P-0001" }), say("c", 2, { text: "好的" }), say("d", 3, { text: "thanks!" }))).toBe(undefined);
      expect(waits(say("a", 0), say("b", 1, { text: "ok" }))).toBe("a"); // the one before it still is
      expect(waits(say("a", 0, { text: "", attachments: ["/media/1-a.png"] }))).toBe("a");
      expect(waits(say("a", 0, { ref: "T-1", thread: true }))).toBe(undefined); // its page shows that
// a card answered in words is confirmed with the message named; a card answered or withdrawn beside it is no answer
      const line = (more: Partial<HubEvent>): HubEvent => ({ id: "c", ts: at(2), from: "hub@pc", kind: "notice", text: "Got D-0001: A", ...more });
      expect([waits(say("a", 0), line({ answers: "a" })), waits(say("a", 0), line({})), waits(say("a", 0), line({ kind: "system", ref: "D-0001", withdrawn: "done" }))]).toEqual([undefined, "a", "a"]);
      const held: HubEvent = { id: "h", ts: at(0), from: "hub", kind: "system", ref: "a", text: "offline" };
      expect([awaitingReply([say("a", 0), held], now), awaitingReply([say("a", 0), held], now, undefined, Date.parse(at(1)))?.event.id]).toEqual([undefined, "a"]);
    });

    test("a discussion that is being thought about counts from its question", () => {
const mark = back(undefined, 4, { id: "mark", re: "a", thinking: true, ref: "T-1" });
      expect(waits(say("a", 0), back("a", 3), mark)).toBe("a"); // it said a word first
      expect(waits(say("a", 0), mark, back("a", 5, { task: { id: "T-2", title: "x", agent: "dev" } }))).toBe("a"); // a task was made as well
      expect(awaitingReply([say("a", 0), mark], now)).toEqual({ event: say("a", 0), until: Date.parse(at(4)) + 5 * 60_000 }); // as long as the mark stands
      expect(waits(say("a", 0), mark, reply("a", 9, { thread: undefined }))).toBe(undefined);
      expect(waits(mark)).toBe("mark"); // its question is not loaded
    });
  });

  test("a line of the main chat that names the task leaves its proposed step open", () => {
    const p = reply("a", 9, { proposal: "Do it" });
    expect(openProposal([p, { ...reply(undefined, 12), kind: "system", thread: undefined, answers: "m" }], "T-1")?.id).toBe("r9");
  });
});

test("what the owner typed on a pull request shows once, without the address the agent gets above it", () => {
  const task = { id: "T-1006", title: "PR #7", agent: "lead", created: "2026-11-08T01:00:00Z",
    request: "Owner instruction for https://github.com/acme/web/pull/7 (acme/web#7, head `aaaa`):\n\nPlease rebase it" } as TaskInfo;
  expect(taskConversation(task, []).map((e) => e.text)).toEqual(["Please rebase it"]);
  const said: HubEvent = { id: "said", ts: "2026-11-08T01:00:00Z", from: "owner", kind: "owner", ref: "T-1006", text: "Please rebase it" };
  expect(taskConversation(task, [said]).map((e) => e.id)).toEqual(["said"]);
});
