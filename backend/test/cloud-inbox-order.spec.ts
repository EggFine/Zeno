// What the owner does in the app reaches this machine one item after another. The chat thinks for a while: what comes behind
// a message does not wait for its answer.
import { expect, onTestFinished, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { startCloudBridge } from "../src/cloud";
import { P } from "../src/core";
import { ackInbound, pendingInbound, setCancelTask, setOwnerTask } from "../src/server";

const until = async (ok: () => boolean) => { for (const end = Date.now() + 40_000; !ok() && Date.now() < end; ) await Bun.sleep(10); };

test("a cancel and an answer on a card count while the chat is still thinking", async () => {
  mkdirSync(P("agents"), { recursive: true });
  const inbox: { seq: number }[] = [], sockets: Bun.ServerWebSocket<unknown>[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(req, s) {
      const u = new URL(req.url);
      if (u.pathname === "/api/host/stream") return s.upgrade(req, { data: undefined }) ? undefined : new Response("", { status: 400 });
      if (u.pathname === "/api/host/inbox") return Response.json({ items: inbox.filter((it) => it.seq > Number(u.searchParams.get("after"))) });
      return Response.json({ ok: true, watchers: 0 });
    },
    websocket: { open: (ws) => void sockets.push(ws), message() {} },
  });
  const press = (item: object) => { inbox.push({ seq: inbox.length + 1, ...item }); for (const ws of sockets) ws.send('{"type":"inbox"}'); };
  const say = (text: string) => press({ type: "message", event: { id: crypto.randomUUID(), ts: new Date().toISOString(), from: "owner", kind: "owner", text } });

  let done = () => {};
  const thinking = new Promise<void>((r) => { done = r; }), asked: string[] = [], canceled: string[] = [];
  setOwnerTask(async (text) => { asked.push(text); await thinking; });
  setCancelTask(async (id) => { canceled.push(id); return ""; });
  onTestFinished(() => { done(); void server.stop(true); ackInbound(pendingInbound().length); }); // the queue is shared with the other files
  startCloudBridge({ cloud: { url: `http://127.0.0.1:${server.port}`, poll_seconds: 600 }, server: { token: "t" } } as any);
  await until(() => sockets.length > 0);

  say("Is the seventh pull request safe to merge?");
  await until(() => asked.length > 0);
  press({ type: "cancel", id: "T-0007" });
  say("D-0001 A");
  say("And the eighth?");
  await until(() => canceled.length > 0 && asked.length > 1);
  expect(canceled).toEqual(["T-0007"]);
  expect(pendingInbound().map((r) => [r.id, r.answer])).toEqual([["D-0001", "A"]]);
  expect(asked).toEqual(["Is the seventh pull request safe to merge?", "And the eighth?"]); // in order, for the chat to take one by one
});
