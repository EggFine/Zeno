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

test("what belongs to a result is no result of its own", () => {
  const outer = { status: "needs_decision", summary: "Which one?", followups: [{ title: "Later", body: 'ends on {"status":"done"}' }], check: { status: "done", summary: "inner" } };
  expect(parseResult(`Look at \`{ id }\`.\n${JSON.stringify(outer)}`)).toMatchObject({ status: "needs_decision", summary: "Which one?" });
  expect(parseResult(`${fence}json\n${JSON.stringify(outer, null, 2)}\n${fence}`)).toMatchObject({ status: "needs_decision", summary: "Which one?" });
});

test("a bare object with a stray quote or line break is read behind other braces too", () => {
  expect(parseResult('Changed `{ id }`.\n\n{"status":"done","summary":"Renamed "id" to\n"taskId""}')).toMatchObject({ status: "done", summary: 'Renamed "id" to\n"taskId"' });
});

test("JSON that the agent quotes inside of a sentence is not its result", () => {
  const failed = '{"status":"failed","summary":"lint"}', block = `${fence}json\n${done}\n${fence}`;
  for (const text of [`${block}\nThe CI log ends on ${failed}`, `${block}\nThe CI log ends on\n${failed}`, `${done}\n\nThe CI log ends on ${failed}.`, `${done}\n\nThe API answers\n{"status":"failed"}`])
    expect(parseResult(text)).toMatchObject(isDone);
  for (const text of [`The deploy API says ${done} for {id}. I will wait for the checks.`, `The deploy API says ${done}. I will wait for the checks.`, `It says ${done} for "x" and {"id": 7}.\nI will wait.`])
    expect(parseResult(text).summary).toStartWith("agent returned no result block");
  expect(parseResult(`All renamed: ${done}`)).toMatchObject(isDone); // the reply ends on it
});

test("marks around the object do not hide it", () => {
  const failed = '{"status":"failed","summary":"lint"}', pretty = JSON.stringify(JSON.parse(done), null, 2);
  const ends = [`fixed: \`${done}\``, `fixed: ${done}.`, `fixed: **${done}**`, `fixed (${done}).`, `Changed \`{ id }\`, fixed: ${done}.\n`, `改好了：${done}。`, `${fence}${done}${fence}`, `"${done}"`,
    `${fence}\nResult:${done}\n${fence}`];
  const lines = [`- ${done}`, `* ${done}.`, `1. ${done}`, `> ${done}`, `Result: ${done}`, `**Result:** \`${done}\``, `结果：${done}。`, `Result: ${pretty}`, `${fence}${done}${fence}`]
    .flatMap((l) => [`${l}\n- The docs are as they were.`, `${l}\n\nThat is all.`, `Renamed.\n\n${l}\n\nI left \`{ id }\` alone.`]);
  for (const text of [...ends, ...lines]) expect([text, parseResult(text).status]).toEqual([text, "done"]);
  // a sentence that goes on behind it quotes it, with a mark before the line or without
  for (const text of [`The deploy API says ${done}. I will wait.`, `- ${done} is what the API says. I will wait.`, `> The API says ${done}\n\nI will wait.`, `Result: ${done} of the deploy, the checks go on`])
    expect([text, parseResult(text).summary.slice(0, 30)]).toEqual([text, "agent returned no result block"]);
  // the one that stands by itself goes before one behind a mark
  expect(parseResult(`${done}\n\nThe CI log ends on\n> ${failed}\n`)).toMatchObject(isDone);
  expect(parseResult(`Result: ${done}\n\nThe API answers\n{"status":"failed"}`)).toMatchObject(isDone);
});

test("a result that was cut off does not give way to one that it quotes", () => {
  for (const text of ['{"status":"failed","summary":"the log says\n' + done, '{"status":"failed","summary":"two steps","followups":[\n' + done, 'So: {"status":"failed","summary":"the log says ' + done])
    expect(parseResult(text).summary).toStartWith("agent returned no result block");
  // a short form shown before the real one is no such thing
  expect(parseResult(`I will end on\n{"status":"done",...}\nonce it is renamed.\n\n${done}`)).toMatchObject(isDone);
});

test("no result: other objects, other words for a status, and a long output at once", () => {
  for (const text of ["", "All done.", '{"id": 7}', '{"status":"RESOURCE_EXHAUSTED","message":"quota"}', "{ id } and { taskId }"])
    expect(parseResult(text).summary).toStartWith("agent returned no result block");
  const started = Date.now();
  expect(parseResult(`${'{ "a": ['.repeat(20_000)} "status":"done"`).status).toBe("failed");
  expect(parseResult(`${'{"id": 7}\n'.repeat(50_000)}${done}`)).toMatchObject(isDone);
  expect(parseResult(`${'{ "a": [\n'.repeat(20_000)} "status":"done"`).status).toBe("failed");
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
