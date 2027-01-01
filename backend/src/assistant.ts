// What the chat assistant (brain.ts) runs on: Claude Code, Codex or Antigravity, with the model and thinking level chosen in
// Settings → Members → Chat assistant (`[assistant]`). Each answers from the conversation alone: no tools of its own, no
// project files. Claude and Antigravity keep a process waiting for the next message; Codex starts one per answer.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { accountEnv, accounts, signedOut } from "./accounts";
import { AGY_ANSWER_ONLY, AGY_STREAM, agyEffortInstead, agyError, agyModelArgs, agyResult, agyUserMessage } from "./agy-output";
import { BRAIN_DIR, ClaudeModel, FallbackModel, type Model, type Picture, onAccount } from "./brain";
import { codexMessage, codexTurnError } from "./codex-output";
import { type Cfg, AGENT_CLIS, DEFAULT_ASSISTANT_MODEL, promptStdin, unshim } from "./core";
import { type AssistantWith, cliOf, runWithPatch, validModel } from "../cloud/src/models";

/** Claude Code's command: `[router] cli` may name a wrapper of it. */
const claudeCommand = (cfg: Cfg) => (cfg.router?.cli && !AGENT_CLIS.includes(cfg.router.cli) ? String(cfg.router.cli) : "claude");
/** The CLI that runs a model named without one: a wrapper of Claude Code runs every name given to it. */
const runs = (cfg: Cfg, model?: string) => (model && claudeCommand(cfg) !== "claude" ? "claude" : cliOf(model));
const installedFor = (cfg: Cfg) => (cli: string) => !!Bun.which(cli === "claude" ? claudeCommand(cfg) : cli);
type Choice = { cli: string; model: string; effort: string };

/** The CLI the assistant runs on: the one chosen, else the first that is installed. */
export function assistantCli(cfg: Cfg, has = installedFor(cfg)): string {
  const own = cfg.assistant ?? {}, router = cfg.router ?? {};
  if (AGENT_CLIS.includes(own.cli)) return own.cli;
  if (validModel(own.model)) return runs(cfg, own.model)!;
  if (claudeCommand(cfg) !== "claude") return "claude"; // also when it is missing: nobody else was asked for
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
export function assistantChoices(cfg: Cfg, has = installedFor(cfg), ready = (cli: string) => has(cli) && accounts(cfg, cli).some((a) => !signedOut(a))): Choice[] {
  const cli = assistantCli(cfg, has), own = runWithPatch(cli, cfg.assistant), router = cfg.router ?? {};
  const first: Choice = { cli, model: own.model || (runs(cfg, router.model) === cli ? String(router.model) : cli === "claude" ? DEFAULT_ASSISTANT_MODEL : ""),
    // Codex's own setting is made for long work: a chat answer does not wait for it
    effort: own.effort || (cli === "codex" ? "low" : "") };
  const named = Array.isArray(router.fallback) ? router.fallback.filter(validModel).map((model: string) => ({ cli: runs(cfg, model)!, model, effort: "" })).filter((c: Choice) => has(c.cli)) : undefined;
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
  const claude = claudeCommand(cfg), here = installedFor(cfg)(list[0]!.cli);
  const models = list.map((c): Model & { warm?(system: string): void; cool?(): void } =>
    c.cli === "claude" ? new ClaudeModel(c.model, claude, timeout, c.effort) : c.cli === "agy" ? new AgyModel(c, timeout) : new CodexModel(c, timeout));
  const label = (i: number) => `${list[i]!.cli}${list[i]!.model ? `/${list[i]!.model}` : ""}`;
  return { key, cli: list[0]!.cli, warm: (system) => { if (here) models[0]!.warm?.(system); }, cool: () => models[0]!.cool?.(),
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
            const run = proc = Bun.spawn(unshim(codexChatCommand(this.with_, pics, lean, lean ? codexMcpOff(accountEnv(a).CODEX_HOME) : [])), { cwd: dir, stdin: input.stdin, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...accountEnv(a) } });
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

/** The flags that leave out the MCP servers of the owner's own Codex, which would start for every message. */
export function codexMcpOff(home = process.env.CODEX_HOME ?? join(homedir(), ".codex")): string[] {
  try {
    const servers = (Bun.TOML.parse(readFileSync(join(home, "config.toml"), "utf8")) as any).mcp_servers;
    return Object.keys(servers ?? {}).filter((n) => /^[\w-]+$/.test(n)).flatMap((n) => ["-c", `mcp_servers.${n}.enabled=false`]);
  } catch { return []; }
}

/** `lean` leaves out what an answer does not need: the shell, the web, apps, and a saved session, which the apprentice would
 *  take for the owner's own work. The pictures stand before another flag, as Codex takes every word after `-i` for one. */
export function codexChatCommand(c: Pick<Choice, "model" | "effort">, pictures: string[] = [], lean = true, more: string[] = []): string[] {
  return ["codex", "exec", ...pictures.flatMap((p) => ["-i", p]), "--json", "--skip-git-repo-check", "--sandbox", "read-only", "-c", 'approval_policy="never"',
    ...(lean ? ["--ephemeral", "--web-search", "disabled", "--no-subagents", ...["shell_tool", "apps", "plugins", "browser_use", "computer_use"].flatMap((f) => ["--disable", f])] : []),
    ...(c.model ? ["-m", c.model] : []), ...(c.effort ? ["-c", `model_reasoning_effort="${c.effort}"`] : []), ...more, "-"];
}

const AGY_AGENT = "zeno-chat";
type Waiting = { proc: ReturnType<typeof Bun.spawn>; system: string; err: () => string };

/** Antigravity as a chat model: one process per conversation, the next one started as this one is used. The instructions are
 *  an agent of its own without tools, in a folder of its own. It takes words only. */
export class AgyModel implements Model {
  private next: Waiting | null = null;
  constructor(private with_: Pick<Choice, "model" | "effort">, private timeoutMs = 45_000) {}
  private spawn(system: string): Waiting {
    const cwd = join(BRAIN_DIR, "agy"), agents = join(cwd, ".agents", "agents");
    mkdirSync(agents, { recursive: true });
    writeFileSync(join(agents, `${AGY_AGENT}.md`), `---\nname: ${AGY_AGENT}\ndescription: Zeno's chat assistant\nexcludeDefaultComponents: true\ntools: []\n---\n${system}\n`);
    const proc = Bun.spawn(unshim([...AGY_STREAM, "--agent", AGY_AGENT, ...agyModelArgs(this.with_.model, this.with_.effort), "--settings", AGY_ANSWER_ONLY]),
      { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { ...process.env } });
    return { proc, system, err: tail(proc.stderr as ReadableStream<Uint8Array>) };
  }
  warm(system: string) { if (!this.next || this.next.system !== system || this.next.proc.exitCode !== null) { this.cool(); this.next = this.spawn(system); } }
  cool() { this.next?.proc.kill(); this.next = null; }
  open(system: string) {
    return onAccount((cfg) => accounts(cfg, "agy"), async (_a, prompt) => {
      const take = () => {
        this.warm(prompt);
        const { proc, err } = this.next!;
        this.next = null;
        return { proc, err, stdin: proc.stdin as import("bun").FileSink, lines: linesOf(proc.stdout as ReadableStream<Uint8Array>) };
      };
      let on = take(), answers = 0;
      setTimeout(() => { try { this.warm(prompt); } catch {} }, 0); // the one after; not installed any more: the next message finds out
      const ask = async (text: string): Promise<string> => {
        on.stdin.write(agyUserMessage(text));
        on.stdin.flush();
        for (;;) {
          const line = await on.lines();
          if (line === null) throw new Error(`model process ended${on.err() ? `: ${on.err()}` : ""}`);
          let e: any; try { e = JSON.parse(line); } catch { continue; }
          const failure = agyError(e), answer = agyResult(e);
          const instead = failure && !answers && this.with_.effort ? agyEffortInstead(failure) : undefined;
          if (instead !== undefined) { // the model has not the thinking level chosen: with the nearest it has, from now on
            this.with_ = { ...this.with_, effort: instead };
            this.cool();
            on = take();
            return ask(text);
          }
          if (failure) throw new Error(failure);
          if (answer !== undefined) { answers++; return answer; }
        }
      };
      return {
        send: async (text: string, pictures: Picture[] = []) => {
          if (pictures.length) throw new Error("Antigravity takes no image here");
          return deadline(ask(text), this.timeoutMs);
        },
        close: () => { try { on.stdin.end(); } catch {} on.proc.kill(); },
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
