# Guest workers (shared / public machines)

A guest worker is a low-trust Zeno worker for machines you share with other people, such as a Windows test box several
people's accounts log into. It is built so that the machine can neither read your fleet's memory nor be used to attack
your Zeno deployment.

| | regular worker | guest worker |
|---|---|---|
| credential | shared machine key (`HUB_TOKEN`) | its own token, revocable per guest |
| hub files (memory, policies, journal, decisions, tasks) | full mirror, read/write | none |
| chat, settings, export/import, sign-in admin | yes | no |
| tasks | anything routed to it | only tasks explicitly assigned to that guest |
| results | applied by the fleet | stored as untrusted; the primary reviews them |
| GitHub / model credentials | the fleet's | none of ours; the machine's own model login |

## Set up
1. On the primary (or any trusted machine): `zeno guest invite "shared-win-1"` prints a one-time join code valid for
   10 minutes, as install lines for Windows and macOS/Linux.
2. On the shared machine, in the account that will run it, paste the line for its OS. It installs bun and Zeno and
   joins as the guest, with no owner login and no machine key:
   - Windows (PowerShell): `$env:ZENO_GUEST = "<url> <code>"; irm https://zeno.eggfine.com/install.ps1 | iex`
   - macOS / Linux: `curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --guest <url> <code>`
   - Zeno already installed: `zeno guest join <url> <code>`

   The install lines also start the guest as a per-account background service (systemd user unit, launchd agent, or
   a hidden process from the account's Run key on Windows; no admin rights). `zeno guest install` / `uninstall` add or
   remove it by hand, and `zeno guest run` runs it in the foreground instead. Install and log in to `claude` (or
   `codex`) in that account first: the guest runs tasks with the machine's own login.
3. An idle guest asks for work every 5 minutes (`GUEST_IDLE_MS`), so an assigned task can wait up to that long to
   start. A revoked guest stops for good instead of retrying.
   The token lives in `ZENO_GUEST_HOME` (default `~/.zeno-guest`). Each person/OS account on a shared machine uses its
   own home, so their guests never see each other's tasks or tokens.

## Use
- `zeno guest assign G-xxxx T-1234 "Run the Windows install test" -b "steps…" --repo https://github.com/o/r`
  queues a self-contained task for that guest. Write the body for the guest: it gets nothing else (no memory, no
  owner profile, no other tasks).
- `zeno guest results [--ack]` shows finished results (text and a patch with all changes, new files too), marked UNTRUSTED. Review before using any
  patch; nothing is merged or applied automatically.
- `zeno guest list` · `zeno guest revoke G-xxxx` (immediate; its queued tasks are dropped).
- `zeno revoke-sessions` (signs out every phone, browser and connector) also cancels join codes nobody has used yet.
  Guests that joined stay.

## Limits
Results are capped at 256 KB, tasks at 32 KB, 20 queued tasks per guest. Files whose changes do not fit are named in the
result, and the whole patch stays on the guest machine as `<task>.patch` in `ZENO_GUEST_HOME` for 30 days. When git cannot
take in all the changes, when the task made a repository inside the clone, or when it made files that look like secrets
(`.env` and `.env.*` but for samples, `*.pem`, SSH keys), which are never sent, the result says so and names the folder,
which then stays there as long. A result that could not be
sent is kept there too and sent at the next turn. A claimed task with no result returns to the queue after 6 hours. Anyone with access to the guest's home folder can act as that guest, which only lets them take
the tasks assigned to it and send back results that are reviewed anyway.

## Safety on the guest machine
The cloned repository is untrusted. The agent runs without the repo's project settings, hooks or MCP servers (Claude:
`--setting-sources user --strict-mcp-config`, no Bash/WebFetch/WebSearch; Codex: `workspace-write` sandbox with network
off; Antigravity is not offered, as it loads a repo's own hooks), so a hostile repo can't execute commands or reach other machines. Only `https://` repos are cloned. Result text
and patches have terminal control characters stripped before they're stored or printed on the primary.
