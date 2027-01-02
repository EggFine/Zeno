# Contributing to Zeno

Technical reference for people and AI agents working on this codebase.

## Third-party pull requests

Zeno accepts third-party pull requests only for:

- Bug fixes.
- Security fixes.
- Performance optimizations.

Zeno was not intended to accept third-party pull requests that shape the product. Changes to product design, scheduling behavior, workflows, or product details are not accepted. New features and other changes outside the three categories above will be declined.

Keep fixes focused on the existing behavior. A bug fix, security fix, or performance optimization must not bundle unrelated product or workflow changes.

By opening a pull request you agree that your change is published under Zeno's license, `AGPL-3.0-only` ([LICENSE](LICENSE)). Never remove the notices in [LICENSE-MIT](LICENSE-MIT), `src/ui/LICENSE-APACHE` and `assets/fonts`; list new third-party parts in `scripts/licenses.ts` and run it (it writes [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and the page in the apps' settings).

## Principles

- Single owner. Zeno serves one person (the CEO); there is no multi-tenant or shared service. Each user deploys their own Cloudflare Worker.
- No personal data or secrets in this repository. Templates are generic.
- Everything is Bun + TypeScript. The client is written with NSH.
- The owner only sees results and decisions. Never surface raw errors, internal routine failures or test data.

## Docs

- [docs/architecture.md](docs/architecture.md) — how Zeno works: sync, Worker API, code layout, agents and safety.

## Development

```bash
bun install
bun test                 # the server: unit + sync tests, backend/test/*.spec.ts (`nsh test` takes every *.test.ts)
bash backend/test/e2e.sh # offline end to end (fake CLI, HUB_SYNC_FAKE store)
bunx tsc --noEmit -p backend
```

Worker:

```bash
(cd backend/cloud && bunx wrangler dev --port 8799 --var HUB_TOKEN:test) &
bun backend/cloud/test/run.ts http://127.0.0.1:8799      # file sync harness (see backend/cloud/test)
```

The app uses the current NSH nightly, matching release CI. Install it with `curl -fsSL https://nsh.dev/install.sh | sh -s -- --nightly`, or run `nsh update nightly` with an existing installation. The client's `nsh.json` is at the repository root, beside `package.json`; its entry is `App.tsx`: run `nsh run` and `nsh test` from the root. Run `scripts/build-web.sh` (from any directory). `dist` is not in git: `wrangler dev` needs that build first, and a machine leaves a local build alone instead of downloading the release's.

Website: see [website/README.md](website/README.md). `website/` is the public project site on GitHub Pages and serves the installers; `backend/web/` is the page each owner's Worker serves.

## Releasing the client apps

Push a tag `vX.Y.Z`. [release.yml](.github/workflows/release.yml) packages Linux, Windows, macOS, iOS, Android and the web client and publishes them as a GitHub release, and machines pick up the web client from it; pull requests that change the workflow or the installers build them without publishing. The tag sets the app version and the run number sets the build number.

The release also carries `latest.json` and versioned archives (`Zeno-<version>-<os>-<arch>`): installed desktop apps update from them through `nsh/updater`, and the Android app gets a link to the APK. Keep the unversioned assets too, the installers use them.

`installer/` makes `zeno-windows-x86_64-setup.exe`, the installer for Windows, from the Windows package: `setup.iss` is its script, `theme.json` and the icons its look, and `nsh-setup.ps1` names the version of [NSH Setup](https://github.com/huacnlee/nsh-setup) that compiles it, with its checksum. It needs no administrator, and installs where `install-client.ps1` does, so either one updates the other. `test.ps1` installs, updates and removes Zeno with it on Windows, before every release. [installer.yml](.github/workflows/installer.yml) does the same with the package of a published release, without building the apps: pull requests that change the installer run it.

The workflow resolves `NSH_REF: nightly` to a commit and caches the CLI and runtimes by that commit. It uses prebuilt nightly assets where supported. Android signing uses the secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS` and `ANDROID_KEYSTORE_PASSWORD`. Keep that key: Android refuses an update signed with another one. The iOS package is unsigned.

Do not run tests against a production Worker or a live `DATA` directory.
