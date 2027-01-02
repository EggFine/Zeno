# Slack (optional)

Zeno can watch your Slack and bring what needs you to the team. It is built into Zeno: there is nothing to install or keep running, and you set it up and manage it in the app under **Settings → Slack**. The design follows [openvigil](https://github.com/genkin-he/openvigil): Slack pushes messages to Zeno over a websocket, and no AI runs while Slack is quiet.

## Set it up (about two minutes)

In **Settings → Slack**:

1. Turn on **Watch Slack**.
2. **Create the Slack app**: *Open Slack* opens api.slack.com with Zeno's app template filled in. Pick your workspace and press *Create*. Some workspaces ask an admin to approve new apps.
3. **App token**: in the new app, *Basic Information → App-Level Tokens → Generate Token and Scopes*, add the `connections:write` scope, and paste the `xapp-…` token into Zeno.
4. **User token**: *Install App → Install to Workspace*, approve, and paste the *User OAuth Token* (`xoxp-…`) into Zeno.

The status at the top turns to **Connected**, with your workspace, your Slack name and today's counts. If Slack rejects a token, the page says which one to paste again.

The app reads and replies **as you**, with the scopes `channels:history`, `groups:history`, `im:history`, `mpim:history`, `chat:write` and `files:write` (images), looks up names with `channels:read`, `groups:read` and `users:read`, and only sees conversations you are in. It has no bot user.

An app created from an older template lacks the permissions added since. **Check permissions** lists what is missing: on [api.slack.com/apps](https://api.slack.com/apps) open your app, add it under *OAuth & Permissions → User Token Scopes*, then *Reinstall to Workspace*. If the user token changed, paste the new one into Zeno.

The two tokens are stored as the team's sealed shared keys (`SLACK_APP_TOKEN`, `SLACK_USER_TOKEN`): they are never shown again, never written to the synced data, and only the primary machine uses them.

## How it works

1. The primary machine holds one [Socket Mode](https://api.slack.com/apis/socket-mode) websocket to Slack. No public URL is needed.
2. Messages that concern you (DMs, @mentions, new messages in threads you or Zeno spoke in) are written to `~/.zeno/slack/spool.jsonl` on that machine first, then acknowledged to Slack. Your own and Zeno's messages are dropped. This file is never synced.
3. Once a minute, if messages are waiting and the previous batch's task is closed, Zeno starts one `lead` task for all of them. No messages, no task, no tokens spent.
4. The agent reads threads with `zeno slack thread` and never posts to Slack itself. Every reply goes through `zeno slack reply`, which checks it in code and posts with your user token — never through the Slack connector (MCP) of Claude or Codex, which appends its own footer to each message.

**Which AI** at the top of Settings → Slack picks the AI for these tasks: drag one or more onto the list, and they are tried from the top. With an empty list they follow the `lead`'s own order in Members. Settings → Discord has the same setting for its answers and daily digest.

Changes made in the app (turning it off, new tokens, rules) reach the primary within a minute; no restart.

## What may be sent without you

Settings → Slack → **Automatic replies** sets how many replies Zeno may send by itself per day (or none), the channels it may answer in (DMs are always allowed), and the signature under its replies (muted text: Zeno's own line, or the one you wrote in Settings → How it works; a text of its own here replaces either). `zeno slack reply --kind fact|precedent --evidence <link> --text …` is refused unless all of these hold:

- the thread came in through the listener, and Zeno has not replied there yet;
- you have not replied since, in the thread or, for a DM, anywhere in that conversation (re-read right before sending);
- the reply is a fact or a decided precedent, with evidence (a link, `D-`/`T-` id or `#number`);
- the channel is a DM or one of the allowed channels;
- the text makes no commitment: no agreeing or promising, no dates or deadlines, no amounts of money;
- today's automatic replies are under the daily limit.

Everything else becomes a decision card with drafted replies. After you answer, `zeno slack reply --decision <D-id>` sends the chosen reply, only from that card's own task, and not when you chose "do not reply".

If you already replied in a thread and then ask Zeno to add something there, Zeno asks once on a card. It sends the reply, from any task, only when that card was made after your last line there, showed you the thread's link and the exact text, and you picked its one option that says Zeno sends it.

Zeno starts a new message in a channel, with or without an image, only from a card: `zeno slack send --channel <C-id> --text … [--image <path>] --decision <D-id>`, on the primary machine. The card must have shown you the channel (`Channel: #name`), the exact text and that image, and you must have picked its one option that says Zeno sends it. Each card sends one message. Answers under it reach Zeno like answers under your own messages.

Zeno remembers the messages it posted, so they are never mistaken for your own replies.

## Without the app

On a headless setup, the same can be set in the primary's `config.toml` (or `zeno.toml`); settings made in the app win:

```toml
[slack]
app_token = "xapp-…"      # or ZENO_SLACK_APP_TOKEN
user_token = "xoxp-…"     # or ZENO_SLACK_USER_TOKEN
channels = ["C0123ABCD"]
daily_limit = 10
# cli = ["codex", "claude"]  # tried in this order; empty or unset = the lead's own order
# signature = "…"       # replaces the line from `[owner] signature`, or Zeno's own; may hold {zeno}, {owner}, {agent} and {model}
# enabled = false
```
