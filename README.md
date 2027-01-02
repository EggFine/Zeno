<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-en-dark.webp">
  <img src="docs/images/banner-en-light.webp" alt="Zeno. Your AI team does the work. You make the calls." width="100%">
</picture>

<br>
<br>

<img src="https://img.shields.io/badge/Agents-Claude%20Code%20%2B%20Codex%20%2B%20Antigravity-5F6167?style=flat-square&labelColor=0F1011" alt="Agents: Claude Code, Codex and Antigravity">
<img src="https://img.shields.io/badge/Runs%20on-your%20own%20computers-5F6167?style=flat-square&labelColor=0F1011" alt="Runs on your own computers">
<img src="https://img.shields.io/badge/Cloudflare-free%20plan-5F6167?style=flat-square&labelColor=0F1011" alt="Cloudflare free plan">
<a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-5F6167?style=flat-square&labelColor=0F1011" alt="AGPL-3.0"></a>

<br>
<br>

**English** &emsp; [简体中文](docs/README.zh.md)

<br>

Zeno takes your to-do list to zero: agents on your own computers do the work, and come to you only for what is yours to decide

**[Install](#install)** &emsp; [Website](https://zeno.eggfine.com) &emsp; [Docs](https://zeno.eggfine.com/docs/) &emsp; [Features](#features) &emsp; [Apps](#apps) &emsp; [FAQ](#faq) &emsp; [Feedback](https://github.com/EggFine/Zeno/issues/new) &emsp; [Donate](https://zeno.eggfine.com/donate/)

<br>

<a href="https://devnav.dev/tools/zeno/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://devnav.dev/badge/featured-on-devnav-dark.svg">
    <img src="https://devnav.dev/badge/featured-on-devnav.svg" alt="Featured on DevNav, a directory of developer tools reviewed by a person" width="195" height="48">
  </picture>
</a>

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/today-en-dark.webp">
  <img src="docs/images/today-en-light.webp" alt="Zeno's Today page: one question with three answers, the recommended one filled in, then the tasks in progress with their steps, what was finished today, and the conversation at the right" width="100%">
</picture>

## Why Zeno

Zeno of Elea proved that you never get anywhere: first you have to go half the way, then half of what is left, then half of that. He had clearly met a to-do list.

He also had Achilles chase a tortoise and never catch it. Here you are the tortoise, and Achilles works for you.

## Features

**Work moves. You don't.**

- **One sentence is enough**: say what you want. The team splits it up, works on the parts side by side and comes back with the result
- **Today**: what waits for you, one thing at a time, with the recommended answer filled in. Press it, answer in your own words, or leave it to the team
- **See how far it got**: a running task shows its own plan, step by step
- **Change your mind halfway**: talk to a running task, pause it, or give it to another member or model

**A team of your own**

- **Claude Code, Codex and Antigravity**: signed in on your computers, or with an API key. Each member, and the assistant that answers your messages, can have its own model and thinking level
- **Learns how you decide**: it asks a lot at first. Later it answers by itself what your past decisions already answer, unless you switch that off
- **Nothing hidden**: members, rules and memory are text you can read and change in the app
- **Routines**: a daily report, a dependency check, new issues sorted. All off until you turn them on
- **More than one computer**: each helps while it is on. Only a task that needs that very computer waits for one that is off

**From review to merge**

- **Pull requests in one place**: tests, review, changes and conflicts at a glance, with the conversation about each one beside it
- **Takes the next step**: reviews other people's work, resolves conflicts, repairs a failing CI
- **Merging stays yours**: it never merges, releases or pushes to main without your OK

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/pr-en-dark.webp">
  <img src="docs/images/pr-en-light.webp" alt="The pull request page: the list with its filters, one pull request with its tests, review, changes and conflicts, and what was said about it at the right" width="100%">
</picture>

**Where you already are**

- **Phone**: a notification when something needs you, answered from Today, the chat or a task
- **Slack and Discord**: it answers what it can back with a source, and brings you the rest with a drafted reply
- **MCP**: give the team your own tools, or let Claude and ChatGPT talk to your Zeno ([docs/mcp.md](docs/mcp.md))
- **Files**: send pictures, documents and logs along with a message, up to 25 MB each

**Yours**

- **No one else's server**: your computers and your own Cloudflare account, where the free plan is enough
- **No usage statistics** unless you set them up yourself ([FAQ](#faq))
- **English and 简体中文**, in the app and in what the team writes

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-en-dark.webp">
  <img src="docs/images/phone-en-light.webp" alt="Four pages at a phone's width: Today, Chat, Tasks and Settings" width="100%">
</picture>

<details>
<summary><b>Every page</b></summary>

<br>

| Page | What is there |
| :-- | :-- |
| **Today** | The question that waits for you, tasks in progress and queued (and why they wait), what was finished, your computers |
| **Chat** | The conversation with the team, narrowed to a channel if you like. Beside every page on a wide window, a tab on a phone |
| **Tasks** | All of them, by state and by words; each with its plan, its questions, its files and its own conversation |
| **Pull Requests** | Ready, in conflict, to fix and to review, one repository at a time |
| **Reports** | The documents the team wrote |
| **Search** | Everything that was said |
| **Settings** | Notifications, members, routines, how the team works, commands, MCP, AI accounts, Slack, Discord, GitHub, storage, versions, rules and memory, devices |

</details>

## Ways to use it

- **Several computers, one team**: install Zeno on your Mac, your Windows PC and your Linux box. They meet at your own Cloudflare address, so one can be at home, one at the office and one in a data center, with no shared network, public IP or open port. Tasks, rules and memory are shared; code goes through Git as usual. A task that needs a Mac goes to the Mac. If that is off, the task waits for it and the others go on
- **On a server, day and night**: make a Linux server the primary. Zeno runs there in the background, without a screen or anyone logged in, so long tasks and nightly routines do not need your laptop. If the server has no browser, `bunx wrangler login --device` lets you confirm the Cloudflare login on another device
- **Working away from the office**: open your Zeno's address in a browser, or use the app, and find the same tasks and conversation as at your desk. The work runs on the computer you left on, with its tools and repositories, so a light laptop or a tablet will do
- **Only a phone with you**: hand over work with a sentence or a screenshot, see how far it got, answer what waits for you and merge pull requests

## Install

You need a computer that stays on, **Claude Code** or **Codex** on it, and a free **Cloudflare** account. The [docs](https://zeno.eggfine.com/docs/) go through every step. In short, log in to Cloudflare on that computer with `bunx wrangler login` (it needs [Bun](https://bun.sh)), then make it the primary:

```bash
# macOS or Linux
curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --primary
```

```powershell
# Windows, with Git for Windows installed
& ([scriptblock]::Create((irm https://zeno.eggfine.com/install.ps1))) --primary
```

1. Open the pairing link it prints on your phone, or paste it into the app. That device is signed in, with no email or authenticator to set up.
2. Say what you want done.

A link works once, for ten minutes. `zeno pair` makes another, and so does Settings, Account on a device that is signed in.

> [!TIP]
> Start with one small, real task. The team learns how you decide from your answers, so the first few are worth a moment.

### More computers

They help while they are on. Each asks for a pairing link: run `zeno pair` on the primary and paste what it prints. One whose name the team already has (Windows and the WSL in it) is called `<name>-2` there.

```bash
# macOS or Linux
curl -fsSL https://zeno.eggfine.com/install.sh | bash
```

```powershell
# Windows
irm https://zeno.eggfine.com/install.ps1 | iex
```

### One-click deployment

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EggFine/Zeno/tree/main/deploy/cloudflare)

For a server without a browser to log in from: the button puts the Zeno Worker into your account from the Cloudflare dashboard. When it asks, enter

- `HUB_TOKEN`: a long random string, for example from `openssl rand -hex 32`. Keep it, the primary needs it
- `HUB_OWNER_EMAIL`: your email address, the only one that can sign in

Then connect the primary with the Worker's address and that token:

```bash
curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --primary https://zeno.<you>.workers.dev --token <HUB_TOKEN>
```

Updating the Worker and email codes are described in [deploy/cloudflare](deploy/cloudflare/README.md).

## Apps

Your Zeno's address works in any browser. The app adds system notifications, a tray icon and shortcuts.

| System | How to get it |
| :-- | :-- |
| **macOS** (14+, Apple silicon) and **Linux** (x86_64, GTK 4.14+) | `curl -fsSL https://zeno.eggfine.com/install-client.sh \| bash` |
| **Windows** | [zeno-windows-x86_64-setup.exe](https://github.com/EggFine/Zeno/releases/latest/download/zeno-windows-x86_64-setup.exe), or `irm https://zeno.eggfine.com/install-client.ps1 \| iex` |
| **Android** (9+) | [zeno-android.apk](https://github.com/EggFine/Zeno/releases/latest/download/zeno-android.apk) |
| **iOS** (15+) | [zeno-ios-unsigned.ipa](https://github.com/EggFine/Zeno/releases/latest/download/zeno-ios-unsigned.ipa), to sign with your own Apple ID in Sideloadly or AltStore |

On a phone you can also add your Zeno's address to the home screen and turn on notifications there. Curious first? **Try the demo** on the sign-in screen runs entirely on your device.

## FAQ

<details>
<summary><b>What does it cost?</b></summary>

<br>

Zeno is free. What the agents use counts toward your own Claude or ChatGPT plan, or your API key. Zeno measures its own traffic and is built to stay within a fifth of Cloudflare's free plan.

</details>

<details>
<summary><b>What may it do without asking me?</b></summary>

<br>

Read and change files in your work folders, run commands, create branches and open pull requests. Merging, releasing, changing a repository's settings, force-pushing and pushing to main need your OK. Deleting a repository, touching its secrets or wiping your home folder is never allowed.

Whichever AI is at work, a blocked command is stopped before it runs: a small program on your computer checks it, which uses no tokens. It catches slips and roundabout ways of writing a command, not an agent that sets out to get past it. Settings, How it works lists them all, and takes commands of your own to forbid.

</details>

<details>
<summary><b>What is the line under its comments?</b></summary>

<br>

> Done by [<picture><source media="(prefers-color-scheme: dark)" srcset="website/public/signature-dark.png"><img src="website/public/signature.png" width="20" height="16" align="absmiddle" alt=""></picture>Zeno](https://zeno.eggfine.com), @you's AI team (Opus 5.6)

It tells people that an AI did this, whose it is, and which model. The name is filled in once, from the GitHub account `gh` is signed in to on the primary; change it under `[owner] github` in config.toml. The line follows the language the team writes in, and you can write your own in Settings, How it works. The icon shows on GitHub, where text can hold pictures; a line of your own goes out as you wrote it.

</details>

<details>
<summary><b>Does the computer have to stay on?</b></summary>

<br>

The primary does: it starts routines and answers the chat. Zeno starts when you log in and keeps a Mac from falling asleep by itself; on Windows the installer turns off sleep while plugged in. Closing the lid, sleep or logging out pauses it until you are back; on Linux it goes on after you log out. The other computers may come and go.

On macOS, install from a terminal in your logged-in desktop session.

</details>

<details>
<summary><b>Can I sign in by email as well?</b></summary>

<br>

Yes. Fill in `[email]` in `config.toml`, run `zeno cloud deploy`, and bind an authenticator app with `zeno 2fa setup`.

</details>

<details>
<summary><b>Does it send usage statistics?</b></summary>

<br>

Not unless you ask it to: the apps, the daemon, your Worker and the website send none. To count your own machines and devices, name an [NsMetry](https://github.com/huacnlee/nsmetry) instance you run yourself:

```toml
# config.toml
[telemetry]
url = "https://nsmetry.<you>.workers.dev/api/events/batch"
```

The primary then sends one heartbeat a day with Zeno's build date, the OS family and a random install ID. From its next deployment (`zeno cloud deploy`) your Worker sends one report a day with the build date, a random install ID and counts only: machines online, devices signed in per platform, MCP connectors.

`enabled = false` there, `ZENO_TELEMETRY=0` or `DO_NOT_TRACK=1` turn it off again. The apps have a setting of their own at build time, `ENDPOINT` in `src/state/analytics.ts`.

</details>

<details>
<summary><b>I come from Noop. Can I bring my data?</b></summary>

<br>

Yes, before you install Zeno, and on the primary first. Without `--apply` this only shows what it would do:

```bash
curl -fsSL https://raw.githubusercontent.com/EggFine/Zeno/main/scripts/migrate-from-noop.ts -o migrate-from-noop.ts
noop stop
bun migrate-from-noop.ts          # look first
bun migrate-from-noop.ts --apply
```

It turns `~/.noop` itself into `~/.zeno`, with the tasks' unfinished work and the tools your team built there, and changes every place that names the old folder: scripts, build folders, links, the team's rules and notes, and the settings of Claude Code and Codex. Nothing is copied, as that folder can be tens of gigabytes. For a way back, copy it first.

Then install Zeno as above and bring your Worker up to date: `zeno cloud deploy` on the primary, or [these steps](deploy/cloudflare/README.md#coming-from-noop) if you made it with the Deploy to Cloudflare button. Its address and data stay. Move every machine of the team, as one still on Noop keeps updating itself from Noop's repository. The Zeno app is a new app to your devices, so sign in once more.

</details>

## Build from source

The server needs [Bun](https://bun.sh); the apps and the web client need the [NSH](https://github.com/longbridge/nsh) command line tool.

```shell
bun install && bun test     # the server and its tests
nsh run                     # the app on this computer
nsh test                    # the app's tests
bash scripts/build-web.sh   # the web client, into dist/web/zeno
```

Until the first release, run the last one in `~/.zeno/app` on the primary, where the installer put the code, and then `zeno cloud deploy`. A web client built there is used as it is.

How the parts fit together is in [docs/architecture.md](docs/architecture.md), how the app looks and why in [docs/DESIGN.md](docs/DESIGN.md).

## Credits

Zeno is a fork of [Noop](https://github.com/huacnlee/noop) by Jason Lee. If it helps you, please [sponsor its author](https://github.com/sponsors/huacnlee).

Built with [Native Shell](https://github.com/longbridge/nsh), [Lucide](https://lucide.dev), [Bun](https://bun.sh) and [Cloudflare Workers](https://workers.cloudflare.com).

## License

[AGPL-3.0](LICENSE) (`AGPL-3.0-only`), © 2026 EggFine. If you change Zeno and let others use it over a network, you have to offer them your version's source.

Noop's code, © 2026 Jason Lee, stays available under the [MIT License](LICENSE-MIT). Its notice and those of other parts are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Zeno is not affiliated with Anthropic, OpenAI, Google or Cloudflare; Claude, ChatGPT, Codex, Antigravity, Gemini and Cloudflare are their owners' trademarks.
