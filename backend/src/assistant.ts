// What the chat assistant (brain.ts) runs on: Claude Code, Codex or Antigravity, with the model and thinking level chosen in
// Settings → Members → Chat assistant (`[assistant]`). Each answers from the conversation alone: no tools of its own, no
// project files. Claude and Antigravity keep a process waiting for the next message; Codex starts one per answer.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Account, accountEnv, accounts, signedOut } from "./accounts";
import { AGY_ANSWER_ONLY, AGY_STREAM, agyError, agyResult, agyUserMessage } from "./agy-output";
import { BRAIN_DIR, ClaudeModel, FallbackModel, type Model, type Picture, onAccount } from "./brain";
import { codexMessage, codexTurnError } from "./codex-output";
import { type Cfg, AGENT_CLIS, DEFAULT_ASSISTANT_MODEL, promptStdin, unshim } from "./core";
import { type AssistantWith, cliOf, runWithPatch, validModel } from "../cloud/src/models";

const installed = (cli: string) => !!Bun.which(cli);
type Choice = { cli: string; model: string; effort: string };

/** The CLI the assistant runs on: the one chosen, else the first that is installed. */
export function assistantCli(cfg: Cfg, has = installed): string {
  const own = cfg.assistant ?? {}, router = cfg.router ?? {};
  if (AGENT_CLIS.includes(own.cli)) return own.cli;
  if (validModel(own.model)) return cliOf(own.model)!;
  return [router.cli, validModel(router.model) ? cliOf(router.model) : undefined, ...AGENT_CLIS].find((c) => AGENT_CLIS.includes(c) && has(c)) ?? "claude";
}

/** What the app shows as chosen. */
export function assistantView(cfg: Cfg): AssistantWith {
  const cli = assistantCli(cfg);
  return { cli, ...runWithPatch(cli, cfg.assistant) };
}

/** Who answers a message, in order: what the owner chose, then whoever else could, so that a CLI that is stuck or out of
 *  quota does not leave the owner without an answer. `[router] fallback` names those (model names); without it they are a
 *  small Claude model and Codex, where somebody signed in to them. */
export function assistantChoices(cfg: Cfg, has = installed, ready = (cli: string) => has(cli) && accounts(cfg, cli).some((a) => !signedOut(a))): Choice[] {
  const cli = assistantCli(cfg, has), own = runWithPatch(cli, cfg.assistant), router = cfg.router ?? {};
  const first: Choice = { cli, model: own.model || (cliOf(router.model) === cli ? String(router.model) : cli === "claude" ? DEFAULT_ASSISTANT_MODEL : ""),
    // Codex's own setting is made for long work: a chat answer does not wait for it
    effort: own.effort || (cli === "codex" ? "low" : "") };
  const named = Array.isArray(router.fallback) ? router.fallback.filter(validModel).map((model: string) => ({ cli: cliOf(model)!, model, effort: "" })).filter((c: Choice) => has(c.cli)) : undefined;
  const spare = named ?? [{ cli: "claude", model: "claude-haiku-5-5", effort: "" }, { cli: "codex", model: "", effort: "low" }].filter((c) => (c.cli === cli ? c.cli === "claude" : ready(c.cli)));
  return [first, ...spare].filter((c, i, all) => all.findIndex((x) => x.cli === c.cli && x.model === c.model) === i);
}

export type Assistant = { key: string; cli: string; model: Model; /** Have the next answer's process ready. */ warm(system: string): void; cool(): void };

/** The assistant as the settings have it now; `was` again when nothing changed, with its waiting process. */
export function assistantFor(cfg: Cfg, was?: Assistant | null): Assistant {
  const list = assistantChoices(cfg), slow = ["high", "xhigh", "max"].includes(list[0]!.effort); // it was asked to take its time
  const timeout = (cfg.router?.timeout_seconds ?? 45) * 1000 * (slow ? 3 : 1);
  const key = JSON.stringify([list, timeout]);
  if (was?.key === key) return was;
  was?.cool();
  const claude = cfg.router?.cli && !AGENT_CLIS.includes(cfg.router.cli) ? String(cfg.router.cli) : "claude"; // a Claude Code under another name
  const models = list.map((c): Model & { warm?(system: string): void; cool?(): void } =>
    c.cli === "claude" ? new ClaudeModel(c.model, claude, timeout, c.effort) : c.cli === "agy" ? new AgyModel(c, timeout) : new CodexModel(c, timeout));
  const label = (i: number) => `${list[i]!.cli}${list[i]!.model ? `/${list[i]!.model}` : ""}`;
  return { key, cli: list[0]!.cli, warm: (system) => models[0]!.warm?.(system), cool: () => models[0]!.cool?.(),
    model: new FallbackModel(models, (from, err) => console.error(`chat brain: ${label(from)} failed (${err}); trying the next one`)) };
}

/** Everything a stream says, in the background: read while the process runs, or a full pipe would stop it. */
function tail(stream: ReadableStream<Uint8Array>): () => string {
  let text = "";
  void (async () => { const dec = new TextDecoder(); for await (const c of stream) text = (text + dec.decode(c, { stream: true })).slice(-2000); })().catch(() => {});
  return () => text.trim();
}

function deadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("model timeout")), ms); })]).finally(() => clearTimeout(timer));
}

/** Codex as a chat model: `codex exec` answers once and ends, so each message sends the conversation so far again. Its
 *  start is the same every time, and that part comes from the provider's cache. */
export class CodexModel implements Model {
  constructor(private with_: Pick<Choice, "model" | "effort">, private timeoutMs = 45_000) {}
  open(system: string) {
    return onAccount((cfg) => accounts(cfg, "codex"), async (a, prompt) => {
      let talk = prompt;
      const pics: string[] = [], dir = join(BRAIN_DIR, "codex");
      mkdirSync(dir, { recursive: true });
      let proc: ReturnType<typeof Bun.spawn> | undefined;
      return {
        send: async (text: string, pictures: Picture[] = []) => {
          for (const p of pictures) {
            const file = join(dir, `${crypto.randomUUID()}.${p.type.split("/")[1]?.replace(/\W.*/, "") || "png"}`);
            writeFileSync(file, Buffer.from(p.data, "base64"), { mode: 0o600 });
            pics.push(file);
          }
          talk += `\n\n# Message\n${text}`;
          const ask = async (lean: boolean): Promise<string> => {
            const input = promptStdin(talk);
            const run = proc = Bun.spawn(unshim(codexChatCommand(this.with_, pics, lean)), { cwd: dir, stdin: input.stdin, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...accountEnv(a) } });
            input.done();
            const err = tail(run.stderr as ReadableStream<Uint8Array>);
            const out = await new Response(run.stdout as ReadableStream<Uint8Array>).text();
            const code = await run.exited;
            let answer = "", failure = "";
            for (const line of out.split("\n")) try { const e = JSON.parse(line); answer = codexMessage(e) ?? answer; failure = codexTurnError(e) ?? failure; } catch {}
            if (answer) return answer;
            if (lean && !failure && code === 2) return ask(false); // an older Codex without these flags
            throw new Error(failure || err() || `codex ended without an answer (exit ${code})`);
          };
          const answer = await deadline(ask(true), this.timeoutMs);
          talk += `\n\n# Your answer\n${answer}`;
          return answer;
        },
        close: () => { proc?.kill(); for (const f of pics) rmSync(f, { force: true }); },
      };
    }, "Codex").open(system);
  }
}

/** `lean` leaves out what an answer does not need: the shell, the web, apps, and a saved session, which the apprentice would
 *  take for the owner's own work. The pictures stand before another flag, as Codex takes every word after `-i` for one. */
export function codexChatCommand(c: Pick<Choice, "model" | "effort">, pictures: string[] = [], lean = true): string[] {
  return ["codex", "exec", ...pictures.flatMap((p) => ["-i", p]), "--json", "--skip-git-repo-check", "--sandbox", "read-only", "-c", 'approval_policy="never"',
    ...(lean ? ["--ephemeral", "--web-search", "disabled", "--no-subagents", ...["shell_tool", "apps", "plugins", "browser_use", "computer_use"].flatMap((f) => ["--disable", f])] : []),
    ...(c.model ? ["-m", c.model] : []), ...(c.effort ? ["-c", `model_reasoning_effort="${c.effort}"`] : []), "-"];
}

const AGY_AGENT = "zeno-chat";
type Waiting = { proc: ReturnType<typeof Bun.spawn>; system: string; err: () => string };

/** Antigravity as a chat model: one process per conversation, the next one started as this one is used. The instructions are
 *  an agent of its own without tools, in a folder of its own. It takes words only. */
export class AgyModel implements Model {
  private next: Waiting | null = null;
  constructor(private with_: Pick<Choice, "model" | "effort">, private timeoutMs = 45_000) {}
  private spawn(system: string, a?: Account): Waiting {
    const cwd = join(BRAIN_DIR, "agy"), agents = join(cwd, ".agents", "agents");
    mkdirSync(agents, { recursive: true });
    writeFileSync(join(agents, `${AGY_AGENT}.md`), `---\nname: ${AGY_AGENT}\ndescription: Zeno's chat assistant\nexcludeDefaultComponents: true\ntools: []\n---\n${system}\n`);
    const { model, effort } = this.with_;
    const proc = Bun.spawn(unshim([...AGY_STREAM, "--agent", AGY_AGENT, ...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : []), "--settings", AGY_ANSWER_ONLY]),
      { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...(a ? accountEnv(a) : {}) } });
    return { proc, system, err: tail(proc.stderr as ReadableStream<Uint8Array>) };
  }
  warm(system: string) { if (!this.next || this.next.system !== system || this.next.proc.exitCode !== null) { this.cool(); this.next = this.spawn(system); } }
  cool() { this.next?.proc.kill(); this.next = null; }
  open(system: string) {
    return onAccount((cfg) => accounts(cfg, "agy"), async (_a, prompt) => {
      this.warm(prompt);
      const { proc, err } = this.next!;
      this.next = null;
      setTimeout(() => this.warm(prompt), 0); // the one after
      const stdin = proc.stdin as import("bun").FileSink, lines = linesOf(proc.stdout as ReadableStream<Uint8Array>);
      const answer = async (): Promise<string> => {
        for (;;) {
          const line = await lines();
          if (line === null) throw new Error(`model process ended${err() ? `: ${err()}` : ""}`);
          let e: any; try { e = JSON.parse(line); } catch { continue; }
          const failure = agyError(e), text = agyResult(e);
          if (failure) throw new Error(failure);
          if (text !== undefined) return text;
        }
      };
      return {
        send: async (text: string, pictures: Picture[] = []) => {
          if (pictures.length) throw new Error("Antigravity takes no image here");
          stdin.write(agyUserMessage(text));
          stdin.flush();
          return deadline(answer(), this.timeoutMs);
        },
        close: () => { try { stdin.end(); } catch {} proc.kill(); },
      };
    }, "Antigravity").open(system);
  }
}

/** A stream's lines, one per call; null at its end. */
function linesOf(stream: ReadableStream<Uint8Array>): () => Promise<string | null> {
  const reader = stream.getReader(), dec = new TextDecoder();
  let buf = "";
  return async () => {
    for (;;) {
      const nl = buf.indexOf("\n");
      if (nl >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); return line; }
      const { value, done } = await reader.read();
      if (done) { const rest = buf; buf = ""; return rest || null; }
      buf += dec.decode(value, { stream: true });
    }
  };
}
