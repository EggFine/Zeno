# Zeno

Your own AI team. Your day, handled.

[Website](https://zeno.eggfine.com/) · [Download the app](https://github.com/EggFine/Zeno/releases) · [Install](#install)

<img width="1152" alt="Illustration of the Zeno app: the team reports on a release and asks one question with three options" src="website/public/app.png" />

Zeno runs a small team of Claude Code and Codex agents on your own computers. They do your daily work, decide what they can based on how you've decided before, and only ask you when something really needs you — with a short list of options you answer in one tap.

- **Works for you, not with you** — give it a goal in one sentence; it breaks the work down, runs it in parallel and comes back with results.
- **Learns how you decide** — starts cautious, asks more early on, and takes over more as it proves it decides like you.
- **Quiet** — no noise, no raw errors. You hear about results and decisions, nothing else.
- **Yours** — runs on your machines and your own free Cloudflare account. No shared service, no one else's server, and no usage statistics unless you turn them on ([details](#usage-statistics)).

Zeno is a fork of [Noop](https://github.com/huacnlee/noop) by Jason Lee. If it helps you, please [sponsor its author](https://github.com/sponsors/huacnlee).

## Install

On a computer that stays on, once: it becomes the primary.

```bash
# macOS or Linux
curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --primary
```

```powershell
# Windows (with Git for Windows installed)
& ([scriptblock]::Create((irm https://zeno.eggfine.com/install.ps1))) --primary
```

You'll be asked to log in to your Cloudflare account once (the free plan is enough).

At the end it prints a pairing link. Open it on your phone or paste it into the app, and that device is signed in: no email or authenticator to set up first. `zeno pair` makes another one whenever you add a device, and so does Settings → Account on a device that is signed in. A link works once, for ten minutes.

To sign in by email as well, fill in `[email]` in `config.toml`, run `zeno cloud deploy`, and bind an authenticator app with `zeno 2fa setup`.

### Or deploy to Cloudflare with one click

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EggFine/Zeno/tree/main/deploy/cloudflare)

Prefer the Cloudflare dashboard to logging in from a terminal (for example on a headless server)? The button copies a small template to your GitHub and deploys the Zeno Worker, with the web client, to your own account. When it asks, enter:

- `HUB_TOKEN`: a long random string, for example from `openssl rand -hex 32`. Keep it, the primary needs it.
- `HUB_OWNER_EMAIL`: your email address. Only this address can sign in.

Then connect the primary with your Worker address and that token:

```bash
curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --primary https://zeno.<you>.workers.dev --token <HUB_TOKEN>
```

The button deploys the latest release. To update the Worker later, retry the latest build of the Worker in the Cloudflare dashboard, or run `bunx wrangler login` once on the primary so it redeploys the Worker on each update. Email login codes also need a sender: see [deploy/cloudflare](deploy/cloudflare/README.md#email-login-codes).

On macOS, install from a terminal in your logged-in desktop session. Zeno starts at login using a launchd agent and prevents idle sleep while running. Keep the primary Mac logged in and awake; sleep, logout or closing the lid pauses scheduling and chat processing until it returns. On Windows it starts when you log in, and the installer turns off sleep while plugged in.

Add more machines whenever you like — they help when they're online and are never waited for:

```bash
# macOS or Linux
curl -fsSL https://zeno.eggfine.com/install.sh | bash
```

```powershell
# Windows
irm https://zeno.eggfine.com/install.ps1 | iex
```

It asks for a pairing link: run `zeno pair` on the first computer and paste what it prints.

## Client apps

The Zeno app talks to your Zeno from any device. It is optional: your Zeno address also works in a browser.

```bash
# macOS (Apple silicon, macOS 14+) and Linux (x86_64, GTK 4.14+, such as Ubuntu 24.04)
curl -fsSL https://zeno.eggfine.com/install-client.sh | bash
```

```powershell
# Windows
irm https://zeno.eggfine.com/install-client.ps1 | iex
```

Run the same command again to update. Once releases are signed ([docs/releasing.md](docs/releasing.md)), the desktop apps update themselves: when a new version has downloaded, the sidebar offers a restart.

- **Android** (9+): download [zeno-android.apk](https://github.com/EggFine/Zeno/releases/latest/download/zeno-android.apk) on your phone and open it.
- **iOS** (15+): [zeno-ios-unsigned.ipa](https://github.com/EggFine/Zeno/releases/latest/download/zeno-ios-unsigned.ipa) is not signed, so sign and install it with your own Apple ID using a tool such as Sideloadly or AltStore.

## Use

Open the pairing link on any device. On your phone, add Zeno to the home screen and turn on notifications.

Then just talk to it. When it needs you, you'll get a notification with the choices; answer right there.

## Usage statistics

Off by default: the apps, the daemon, your Worker and the website send none. To count your own machines and devices, name an [NsMetry](https://github.com/huacnlee/nsmetry) instance you run (the Worker picks it up at its next deploy, `zeno cloud deploy`):

```toml
# config.toml
[telemetry]
url = "https://nsmetry.<you>.workers.dev/api/events/batch"
```

- The primary machine then sends one heartbeat a day with the Zeno build date, the OS family and a random install ID.
- Your Zeno Worker sends one report a day with the Zeno build date, a random install ID and counts only: machines online, devices signed in during the last day per platform (iOS, Android, macOS, Windows, Linux, web) and MCP connectors.

`enabled = false` there, `ZENO_TELEMETRY=0` or `DO_NOT_TRACK=1` turn it off again. The apps have a setting of their own at build time, `ENDPOINT` in `src/state/analytics.ts`.

## Coming from Noop

Zeno has its own names (`~/.zeno`, the `zeno` command, `ZENO_*` variables) and reads nothing of Noop's. To bring a machine's Noop data over, stop Noop and run this before installing Zeno. Without `--apply` it only shows what it would do; Noop's own folder is never changed.

```bash
curl -fsSL https://raw.githubusercontent.com/EggFine/Zeno/main/scripts/migrate-from-noop.ts -o migrate-from-noop.ts
noop stop
bun migrate-from-noop.ts          # look first
bun migrate-from-noop.ts --apply
```

Your Worker keeps its address and data: after installing Zeno on the primary, `zeno cloud deploy` updates it in place. Move every machine of the team, as a machine still on Noop keeps updating itself from Noop's repository. The Zeno app is a new app to your devices, so sign in once more.

## License

[GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`), © 2026 EggFine. If you change Zeno and let others use it over a network, you must offer them your version's source.

Zeno is derived from [Noop](https://github.com/huacnlee/noop), © 2026 Jason Lee, whose code stays available under the [MIT License](LICENSE-MIT). Its notice and those of other third-party parts are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## More projects

From the author of Noop:

- [Disktree](https://huacnlee.github.io/disktree/) — A native disk-space explorer for macOS and Linux. See what fills your disk as a nested treemap, and review every path before removing anything.
- [Omasend](https://huacnlee.github.io/omasend/) — A native LocalSend client. Share files, folders, screenshots, and text over your local network, with no account or cloud upload.
- [Omamail](https://huacnlee.github.io/omamail/) — A native email and calendar app with multiple accounts and keyboard navigation. Runs as an Omarchy plugin or a standalone desktop app.
- [huacnlee/cargo](https://huacnlee.github.io/cargo/) — A drop-in Cargo fork: every git worktree of a project shares one build directory, which stays under a size limit on its own.
- [omarchy-mihoro](https://github.com/huacnlee/omarchy-mihoro) — An Omarchy bar panel for Mihoro. Monitor your proxy, switch between Rule, Global, and Direct modes, and manage subscriptions.
- [omarchy-which-key](https://github.com/huacnlee/omarchy-which-key) — Which Key for the desktop. Hold Super to see a shortcut guide drawn from your active Omarchy and Hyprland keybindings.
