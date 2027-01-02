// The result of a run in the shapes agents really end on: a ```json block, a block without that name, or the bare object, with
// words and braces around it. Not recognised, finished work counts as failed and runs again.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Launch, parseResult, runAgent } from "../src/runner";

const done = '{"status":"done","summary":"Renamed the field"}', isDone = { status: "done", summary: "Renamed the field" };
const fence = "```";

test("a bare result object counts whatever braces stand before and after it", () => {
  for (const text of [
    done,
    `I rename \`{ id }\` to \`{ taskId }\` in the store first.\n\n${done}`,
    `The type is {"id": string} now.\n\n${done}`,
    `I sent {"id": 7} and {"ok": true, "items": [{"status": "open"}]} to try it.\n\n${done}\n`,
    `${done}\n\nI left \`{ id }\` in the docs as it is.`,
    `{ broken: [\n\n${JSON.stringify(JSON.parse(done), null, 2)}`,
    `${fence}\n${done}\n${fence}`,
    `Changed \`{ id }\`.\n${fence}JSON\n${done}\n${fence}\nThat is all.`,
  ]) expect(parseResult(text)).toMatchObject(isDone);
});

test("the last result counts, whichever shape it has", () => {
  expect(parseResult(`I will end like this:\n${fence}json\n{"status":"failed","summary":"what went wrong"}\n${fence}\nNow the work.\n\n${done}`)).toMatchObject(isDone);
  expect(parseResult(`{"status":"waiting","summary":"not yet"}\n\n${fence}json\n${done}\n${fence}`)).toMatchObject(isDone);
});

test("what belongs to a result is no result of its own", () => {
  const outer = { status: "needs_decision", summary: "Which one?", followups: [{ title: "Later", body: 'ends on {"status":"done"}' }], check: { status: "done", summary: "inner" } };
  expect(parseResult(`Look at \`{ id }\`.\n${JSON.stringify(outer)}`)).toMatchObject({ status: "needs_decision", summary: "Which one?" });
  expect(parseResult(`${fence}json\n${JSON.stringify(outer, null, 2)}\n${fence}`)).toMatchObject({ status: "needs_decision", summary: "Which one?" });
});

test("a bare object with a stray quote or line break is read behind other braces too", () => {
  expect(parseResult('Changed `{ id }`.\n\n{"status":"done","summary":"Renamed "id" to\n"taskId""}')).toMatchObject({ status: "done", summary: 'Renamed "id" to\n"taskId"' });
});

test("JSON that the agent quotes from a service does not take the place of its result", () => {
  for (const text of [`${fence}json\n${done}\n${fence}\nThe API answers {"status":"failed"}`, `${done}\n\nThe API answers {"status":"failed"}`])
    expect(parseResult(text)).toMatchObject(isDone);
});

test("no result: other objects, other words for a status, and a long output at once", () => {
  for (const text of ["", "All done.", '{"id": 7}', '{"status":"RESOURCE_EXHAUSTED","message":"quota"}', "{ id } and { taskId }"])
    expect(parseResult(text).summary).toStartWith("agent returned no result block");
  const started = Date.now();
  expect(parseResult(`${'{ "a": ['.repeat(20_000)} "status":"done"`).status).toBe("failed");
  expect(parseResult(`${'{"id": 7}\n'.repeat(50_000)}${done}`)).toMatchObject(isDone);
  expect(Date.now() - started).toBeLessThan(20_000);
});

test("a Codex run that ends on the bare object after a message with braces is finished work", async () => {
  const dir = mkdtempSync(join(tmpdir(), "result-shape-"));
  const say = (text: string) => JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } });
  const lines = [say("I rename `{ id }` to `{ taskId }` in the store first."), say(done)].join("\n");
  const cfg = { clis: { codex: { command: [process.execPath, "-e", `process.stdout.write(${JSON.stringify(lines + "\n")})`, "--", "--json"] } } } as any;
  const launch: Launch = { prompt: "" };
  try {
    expect(parseResult(await runAgent("codex", launch, dir, cfg, join(dir, "run.log")))).toMatchObject(isDone);
    expect(launch.reported).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
