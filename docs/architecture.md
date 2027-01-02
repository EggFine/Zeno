# Zeno architecture

## Architecture

```
  app (NSH: web / macOS / Linux / mobile) ── HTTPS ──┐
                                                     ▼
            Owner's Cloudflare Worker + Durable Object (SQLite)
            files + history · chat feed · inbox · status · media
            email OTP login · Web Push
                ▲                                  ▲
                │ outbound HTTPS                   │
       primary (macOS / Linux, always on)  workers (macOS, Linux, Windows)
       routines, triage, judge, agents      claim tasks when online
```

- Machines never accept inbound connections; they call the Worker.
- Shared state is a set of files. Each machine keeps a local mirror (`DATA`) so agents read and write plain Markdown; `backend/src/sync.ts` syncs it with the Worker (`backend/cloud/src/files.ts`).
- Commits are compare-and-swap per path (`base_version`). A 409 means another host won; task claims rely on this, so exactly one host claims a task. When two hosts moved the same task, or one moved it while the other wrote on it, the second one makes one file of both before it commits (`backend/src/task-copies.ts`): the later state stays, with the owner's words.
- Every file version is kept in `history` (90 days / 20k rows, latest per path always kept; past 500 MB only that latest version, and none for `reports/`) and can be reverted — this is how self-evolution edits are audited and undone.
- The primary mirrors chat events to the Worker and long-polls its inbox (`GET /api/host/inbox?wait=25`: the Worker holds the request until something arrives) for the owner's messages, settings and MCP writes (`backend/src/cloud.ts`).
- Every machine sends its own chat events through an outbox on disk (`backend/src/outbox.ts`). A `zeno` command leaves its event in `outbox/`, beside `feed/`; the process that holds `cloud-outbox.lock` (the daemon, or the command itself when none runs) sends what waits, in order, and the Worker knows an event by its id. Nothing is requested while nothing waits.
- Chat brain (`backend/src/brain.ts`): every owner message that isn't a bare `D-0012 A` goes to the chat assistant's model (Claude Sonnet unless Settings → Members → Chat assistant says otherwise, via the local `claude` CLI, a pre-spawned warm process) that runs a short agent loop over Zeno's tools (`backend/cloud/src/tools.ts`, shared with the MCP server): answer, look up, create/amend/cancel/reprioritise/reassign tasks, answer decisions, remember, edit or delete memories. The owner's model login stays on the primary; only the message and the reply cross the Worker. Latency per message: `~/.zeno/brain.jsonl`.
- Discussion (`backend/src/discuss.ts`): what the owner writes on a task's page or in a PR's conversation is answered right there by a strong model with read-only access (the task's file and conversation, the PR with its diff, the repo's checkout), which returns its conclusion only. It may search the web: Claude with `WebSearch` and no way to open a page, Codex in OpenAI's cached copy of the web, Antigravity not at all. A public GitHub project the owner names in full in that message (`owner/name`, an address, `owner/name#12`) is copied for Claude to read (`backend/src/public-code.ts`): by a git without any of the owner's logins or settings, two projects a question at most, without history, up to 400 MB, in `~/.zeno/public-code/`, where the last few stay for a week. Only what the owner typed in the app counts (`own`): names in a quote, a pasted text, a proposal, a task, a model's words or an MCP client's message fetch nothing. A repository of an account the owner has repositories of is looked up only once `gh` says that it is public. An answer waits up to 15 seconds for a project named by address or number and up to 5 for a bare `owner/name`, which nobody waits for while the task runs. It changes nothing, and a task that is running goes on meanwhile. An order (`MODE: work`), or no verdict in time (`router.discuss_timeout_seconds`), goes through the chat brain as before: a running task then stops to hear it, unless the owner chose "When it is done". Files for a running task, one-word controls ("pause", "retry") and short answers to an open card skip the discussion, and none of them waits behind a question that is still open: each message gets its verdict at once, only the answers come in turn. An answer may carry a `proposal`; the owner confirms it in the composer and it comes back with `act: true`, which starts the work without discussing it again. A PR without a task gets one in `tasks/done/` marked `discussion: yes`, which an order reopens; a question asked in the main chat (`start_discussion`) is answered there and kept in the one task marked `discussion: general`, which is used again and again and never run. Every exchange is written to the task's file as `## Discussion <time>` (a file keeps its newest 80 at most; older ones move to `reports/discussions/`, `<month>.md` for the general one and `<task>.md` for any other, never while the task runs). No tokens are streamed: a discussion costs the Worker the message, one answer event and one task-file push. The dots while it thinks are drawn by the client from the message itself.

## Layout

The client is at the repository root, laid out like the other NSH apps (see [Nex](https://github.com/huacnlee/nex)); the server is `backend/`.

```text
App.tsx                 the client's root: windows, pages, shortcuts
src/ui/                 the component layer (src/ui/README.md): tokens, icons, buttons, controls, menus
src/state/              the hub connection, commands, notifications, updates, demo, languages (no views)
src/overlays/ src/settings/ src/web/
                        update notice; settings feedback; the web page's host and push service worker
assets/                 app icons, logo, fonts
tests/                  the client's behavior tests (`nsh test`), beside App.test.tsx
backend/src/            the daemon and the `zeno` CLI
backend/cloud/          the Cloudflare Worker
backend/web/            the page the daemon serves until the web client is downloaded
backend/templates/      default config, agents, policies and memory seeded into a new install
backend/presets/        optional agents and routines
backend/test/           the server's tests (`bun test` from the root), named `*.spec.ts`: `nsh test` takes every `*.test.ts`
bin/                    the `zeno` command, linked from ~/.local/bin on every machine
deploy/cloudflare/      the "Deploy to Cloudflare" template
scripts/ store/ website/ release scripts; store listings; the public site and installers
```

Three old server paths stay as stubs, because installed copies use them (`backend/test/old-paths.spec.ts`):

- `src/cli.ts`: the background services of machines installed before `backend/` existed start it.
- `cloud/`: one-click Cloudflare deployments build `cloud/src/index.ts`, and a daemon from before `backend/` deploys
  the Worker from here once more while it updates itself.
- `templates/`: that daemon lists it right after switching to the new code; without it the daemon never restarts.

`package.json`, `bun.lock` and `bunfig.toml` stay at the root: each machine updates itself with `bun install` and
`bun test` there.


| Path | What |
|---|---|
| `backend/src/cli.ts` | CLI entry and the daemon loop (`pull → routines → replies → judge → run tasks → push`) |
| `backend/src/core.ts` | config, local paths (`HOME_DIR`), tasks, claims, journal, `locked()` |
| `backend/src/sync.ts` | file sync with the Worker (CAS commit, pull, merge of append-only files) |
| `backend/src/integrity.ts` | torn-write protection: spots zero-filled files, durable writes, restores memory files, daily memory snapshots |
| `backend/src/runner.ts` | prompt building and running Claude Code / Codex / Antigravity |
| `backend/src/assistant.ts`, `backend/src/brain.ts` | the chat assistant: which CLI and model it runs on, and what it does with a message |
| `backend/src/prompt-cache.ts` | what keeps a run's repeated input in the model provider's cache: see "What a run sends" |
| `backend/src/decisions.ts`, `backend/src/autonomy.ts` | the judge, proposals, graduated autonomy |
| `backend/src/gates.ts`, `gate.ts`, `gate-check.ts`, `github.ts` | hard gates and the programs that enforce them, GitHub quota etiquette |
| `backend/src/review.ts` | `zeno pr review`: review, ledger entry and label from one form; lists what an approval lacks, recorded only. `zeno pr carry`: keeps a ✅ when only the default branch was merged in since |
| `backend/src/accounts.ts` | multiple AI accounts, quota cooldown, remote login links |
| `backend/src/resources.ts` | resource governor and disk cleanup |
| `backend/src/bench.ts` | `zeno bench -- <cmd>`: one measurement at a time per host with the other agents paused; `[host] bench_tasks` in `config.local.toml` sets how many benchmark tasks run side by side (default 1) |
| `backend/src/presence.ts` | macOS: whether the owner used this Mac in the last ten minutes; the governor then starts fewer agents (`[resources] owner_parallel`, `owner_max_load`, `owner_hold`), and heartbeats carry it as `stats.ownerActive`. The field is absent where it cannot be told (Linux, Windows): that means unknown, not away |
| `backend/src/priority.ts` | macOS: agents on all cores where `[host] unattended = true` in `config.local.toml`, else Background like the daemon |
| `backend/src/notify.ts`, `backend/src/server.ts`, `backend/src/cloud.ts` | events, local API, Worker bridge and deploy |
| `backend/src/medic.ts` | AI self-repair for install/update/daemon failures; fixes stay on the machine unless `[medic] push` is on (Settings → Version) |
| `backend/src/sessions.ts` | learning the owner from local Claude/Codex history (redacted, never uploaded raw) |
| `backend/src/setup.ts` | init, join, install as a service, self-update with rollback (`[update] auto`, Settings → Version) |
| `backend/cloud/` | the Worker: `index.ts` (routes, auth, feed), `files.ts`, `smtp.ts`, `push.ts` |
| `App.tsx`, `src/` | the NSH client; machines download the web package from the latest release (`backend/src/webclient.ts`), and `scripts/build-web.sh` builds it locally |
| `backend/templates/` | default config, agents, policies and memory seeded into a new install |

Machine-local files live in `HOME_DIR` (`$ZENO_HOME`, else `~/.zeno`, falling back to an existing `~/.agent-hub`): `zeno.toml` (Worker URL + machine token), `sync.json`, `sync-base/` (last synced content of each file), `memory-snapshots/<day>/` (one copy of the memory files per day, newest 14 kept, never synced), `data/` (the mirror), `sync-replaced/` (files of an older or foreign copy of `data/` that the last synced ones took the place of, e.g. after a backup was put back), accounts, logs.

## What a run sends

A model provider charges a tenth or less for input that it still has cached, and it matches from the first character
on: after one early difference everything is paid in full. So a task's run has three parts, and where a
sentence goes depends on how often it changes:

| Part | Holds | Cached |
|---|---|---|
| the fixed part (`fixedPrompt`) | policies, what `memory/` holds for all work, the roster, channels, the result format | for every task, member and machine of an account |
| the task message (`taskPrompt`) | who and where, profile and own memory, what `memory/` holds about the task's project, precedents, journal, load, deadline, the task | within the run |
| the conversation | what the run did | within the run, and for the task's next run while it is warm |

- The fixed part never names the task, the member, the host, its folder or the time (`backend/test/prompt-cache.spec.ts`).
  Claude Code gets it as part of its system prompt, so it also outlives a compaction of a long conversation; the run's own
  folder is moved out of that prompt with `--exclude-dynamic-system-prompt-sections`. Where `~/.claude/CLAUDE.md` imports
  `rules.md`, the run leaves that import out, as its two parts have what it needs; sub-agents get the file by a flag of their own.
- A task that goes on soon after its last run (the owner said something, the work window ended, a check came back) goes on
  in that conversation (`--resume`), with its current task message. It starts afresh when the cache is about to be
  dropped (an hour on a subscription, five minutes with an API key, as the run itself reported), after 150,000 tokens, after
  a stall or an error, and when the member, account, model, thinking level, folder or fixed part is another one.
- `material.ts` decides what of `memory/`, the member's own memory and the journal a task is shown. The projects are the rows
  of `memory/projects.md` that link to a GitHub repository; a task is about those its repository or title names (its text only adds to them), and gets
  everything while they name none; so do routines and the idle menu. An entry goes to one project's tasks only when it starts
  with that name or stands under its heading, and has no word like "any", "other" or "except"; any doubt makes it general:
  after a line with a project's name that is no heading, all is shown up to the next heading. Its
  example (after `例：` or `Example:`) stays in the file when nothing but the source (`_(…)_`) comes after it. Registers (`experiments.md`, `review-evals.md`, `rulings.md`), logs and archives are
  named only, and a note says what else was left out and where it is. The judge and `rules.md` still get `memory/` whole.
- Claude Code before 2.1.281, a custom `command`, Codex and Antigravity get one prompt with the fixed part first.
- The judge works the same way: the owner's rules are its fixed part, past rulings and the question its message.
- Each run's log names how much of its input came from the cache, and `zeno metrics` sums it up (`input_tokens`). A fall
  means that something early in the prompt began to change.

## The agent CLIs

`AGENT_CLIS` (`backend/cloud/src/models.ts`) names them. Settings → Members has a list for each member, for all of
them and for the chat assistant: the CLIs on it are tried from the top, and one that is not on it is not used. Each keeps
its own model and thinking level. In the settings these are `clis.agents.<member>`, `clis.preference` and
`assistant.clis`; while nobody set an order for a member or for all, the planner may pick Claude or Codex by the task.

| | Claude Code | Codex | Antigravity (`agy`) |
|---|---|---|---|
| Used without being chosen | yes | yes, after Claude | no; only where it is the one CLI on the machine |
| Hard gates (`gates.ts`) | `gate.ts`, and `--disallowedTools` | `gate.ts` | `gate.ts`, and `permissions.deny` in the run's `--settings` |
| Progress list | TodoWrite | | `zeno plan …`, read from its event stream |
| Shared MCP servers | private file, `--mcp-config` | `-c` and the environment | private workspace folder, `--add-dir` |
| Login from the app | link, then a code | link and device code | link, then a code (`agy login --no-browser`) |
| Accounts per machine | any number | any number | one |
| A task goes on in its conversation | yes | no | no |
| `zeno learn` reads its history | yes | yes | no: it keeps it in a format of its own |
| Guest machines | yes | yes | no: it would load a strange repository's hooks |

Antigravity is opt-in because a task's prompt carries the team's memory, and that goes to one more company only when the
owner says so. The chat assistant gets no tools on any of them (a discussion on a task's page does, see above): Claude `--tools ""`, Codex without its shell in a read-only
sandbox, Antigravity an agent of its own with an empty tool list and every permission denied. Codex starts one process per
answer and is sent the conversation again; pictures go to Claude and Codex only. Where Claude is on the assistant's list, a
small Claude model is tried after everyone on it, for when only the chosen model is stuck or used up.

## Worker API

Auth: the machine token (hosts) or an owner session (clients), from a one-time pairing link (`zeno pair`, or Settings on a signed-in device) or email login. `?token=` is accepted only for WebSocket and media URLs.

| Route | Who | Purpose |
|---|---|---|
| `POST /api/auth/start`, `/verify`, `/logout` | public / session | email one-time code login |
| `GET /api/feed?since=&after=`, `WS /api/stream`, `POST /api/messages` | session | chat timeline: the newest 300 events, or with `after` (the `seq` of the last answer) the newest 300 that came in since then, whatever their time, and the newest 300 later than `since` (an event keeps the time of the machine that wrote it, so `since` alone misses a late one) |
| `GET /api/feed/search?q=&before=` | session | messages with every word of `q`, newest first: at most 1,000 rows looked at per request (`src/state/chat-search.ts`), and only when the owner presses Return or "Look further back" |
| `GET /api/status`, `GET/PUT /api/settings` | session | dashboard, UI-adjustable settings |
| `POST /api/media`, `GET /media/<id>` | both | screenshots and recordings |
| `/api/push/*` | session | Web Push subscribe / test / answer from a notification |
| `/api/files/changes`, `/commit` | machine | file sync |
| `/api/files/history`, `/revert` | session | audit and undo |
| `POST /api/events`, `PUT /api/host/state`, `GET /api/host/inbox` | machine | primary bridge |
| `POST /api/host/join` | session | a new machine gets its token |

## Agents and safety

- The lead agent owns every task and decides how much process it needs; other roles are spawned as parallel sub-agents.
- Hard gates (`backend/src/gates.ts`) are enforced in code, not by model judgment: merge, approve, release, publish, force-push, pushing to main, repo/secret admin, GitHub REST loops. Running one requires an owner decision, which unlocks the approvable gates (merge, approve, release, publish, push) for that task only; repo deletion, secrets, `rm -rf /` or `~` and `[gates] extra` stay blocked.
- The gate itself (`backend/src/gate.ts`, `gate-check.ts`) is the same for every CLI. A run finds a folder of `~/.zeno/gate/` first on its PATH, with a small program for each command on the list (`gh`, `git`, `npm`, `cargo`, `bun`, `rm` and the owner's own). It checks the arguments the command really gets, so `bash -c`, `gh -R a/b pr merge` and scripts make no difference, then runs the real one. `gh api` calls that merge, release or write to main count as the command they replace. A push is judged by a pre-push hook that sees where it ends up (a tag counts as a release), and that goes on to the repository's own hook; a remote on the same disk is a test's and stays free. The run's shells put the folder back in front after their startup files (`BASH_ENV`, `ZDOTDIR`, `CLAUDE_ENV_FILE`). Claude Code's `--disallowedTools` and Antigravity's `permissions.deny` still refuse what they see in the command line before that.
- What the gate does not stop: an agent that sets out to get past it (a PATH of its own, `env -i`, another copy of `gh`, GitHub's API with the login's token), a push that git itself starts (`git rebase --exec`, a hook), `npm` on Windows, where it is a script, an approving review, which a review task is told to post, and, for Codex, the `gh api` loops and `pkill`, which its sandbox keeps to its own processes. Zeno's own commands (`zeno pr merge`, `zeno push`) go past it, as they check for themselves.
- Anything posted outside Zeno carries the agent's signature (`src/state/signature.ts`, shared with the app's preview): Zeno's own line in the team's language, with the icon on GitHub (`website/public/signature.png`, `signature-dark.png` on dark pages), or the owner's text (`[owner] signature`, Settings → How it works).
- A machine that starts none of the queued work says why in its heartbeat (`stall`), and the app shows it (`src/state/queue.ts`). It costs no request of its own.
- Failures are retried; tooling problems go to the medic; the owner is told only about failures of work they asked for, in one plain sentence.
