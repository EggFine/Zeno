## Workflow for Small Fixes

For small fixes with clear scope and acceptance criteria, make the change directly and verify it. Do not create design documents, specs, implementation plans, or extra approval checkpoints. Use a full design and planning workflow only when the change affects architecture or public APIs, spans multiple subsystems, or has materially ambiguous requirements.

## Cloudflare Free Plan Budget (hard rule)

Zeno must run on the owner's Cloudflare Workers Free plan. The free plan allows, per account per day, 100k requests, 5M SQLite rows read and 100k rows written, and 5 GB of storage in total. Past a limit every operation of that kind fails until 00:00 UTC, and the account is shared with other projects. Zeno's own steady state must stay under `TARGET` in `backend/cloud/src/budget.ts`, a fifth of the free plan.

- `backend/test/budget.spec.ts` simulates a fleet day and fails when it goes over `TARGET`. Never raise `TARGET` or loosen the simulation to make a change pass. Redesign the change instead.
- Anything that talks to the Worker on a timer, or once per event, needs a budget argument before it lands: requests per day for three machines, rows written per request, and what it costs while nobody is looking.
- No polling where a push exists. Owner clients take `$status` frames over `/api/stream?v=2`, and the primary takes inbox nudges over the hibernating `/api/host/stream`. Fall back to slow polling only while the socket is down.
- Journals, logs and heartbeats (`latestOnly`) keep no history and are pushed lazily. Pulls are debounced. Do not add `{ force: true }` pushes outside shutdown and owner-visible update steps.
- No `OFFSET` pagination and no full-table scans on request paths. Rows read are billed per row, so walk by key and keep an index for every `WHERE`.
- The Worker meters itself (`/api/usage`; `zeno status` prints today's numbers) and sheds fleet chatter past `SHED`. After deploying a change that affects traffic, check `/api/usage` or the Cloudflare analytics a few hours later.

## Releases

`docs/releasing.md` has the steps, the keys and the state of the app stores. Zeno is in no store yet.

- Release from CI by pushing a tag, not with a local `nsh package`: the release workflow pins `NSH_REF`, and a locally installed CLI can be ahead of it. Write the notes into a draft GitHub release (`gh release create vX.Y.Z --draft --notes-file <file>`) before tagging, because the in-app update window shows them.
- Before installing or uploading an iOS build, run `bash scripts/check-ios-sdk.sh <app-path>/<CFBundleExecutable>` on the packaged executable. It must link against iOS SDK 27 or newer, or the app loses its Glass look. The installed Xcode does not prove this, as NSH may use a prebuilt runtime.
- Ask the owner before anything is uploaded to a store, and never commit signing keys, identities or store credentials.

## The demo

The sign-in screen's "Try the demo" link opens a demo that runs entirely on the device (`src/state/demo.ts`). Keep it working when the hub's API changes; `tests/demo.test.tsx` covers it. Should Zeno go to a store, its reviewers use the demo too: never point them at a real Zeno server.
