# Releasing Zeno

A tag `vX.Y.Z` makes `.github/workflows/release.yml` package the apps and publish them as a GitHub release of
`EggFine/Zeno`. The installers, the web client machines download and the in-app updates all read the latest release.

## The signing keys

The apps trust the public keys in `nsh.json` (`updater`), which ship inside them: an app built with other keys never takes
an update signed with these, so changing them cuts off every installed app. The private halves are the owner's, outside the
repository, and the release job stops without them.

- `root.secret` certifies the release key. Keep it offline: it is needed once a year, or when the release key has leaked.
- `release.secret` signs updates in CI, with `release.cert`, its certificate. The current one was made on 2027-01-01 and lasts
  365 days. Renew it before then, and replace the secret `NSH_PACKAGE_CERT`:

  ```sh
  nsh certify --root root.secret --key release.pub --apps com.eggfine.zeno -o release.cert
  ```

- `android.jks` signs the Android app. Android refuses an update signed with another key, so it cannot be replaced either.

CI takes them from five repository secrets: `NSH_PACKAGE_KEY` (`release.secret`), `NSH_PACKAGE_CERT` (`release.cert`),
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS` and `ANDROID_KEYSTORE_PASSWORD`.

To make the keys of a fork of your own: `nsh keygen root`, `nsh keygen release`, the command above with your app's id, and
`nsh.json` with the contents of `release.pub` as `publicKey` and of `root.pub` in `packages.roots`.
[NSH: OTA updates](https://github.com/longbridge/nsh/blob/main/website/docs/ota-updates.md) explains the two levels.

## Trying the packaging

`gh workflow run release.yml --ref <branch>` builds every package and publishes nothing; only a tag does. Without the Android
secrets such a run signs the Android app with a debug key.

## After the first release

Two places say that the first release is not out yet, and have to change once it is: the note under "Install" in both READMEs,
and `released` in `website/src/layouts/Home.astro`.

## App stores

Zeno is in no store. `nsh.json` has no App Store or Microsoft Store app ID, and its `windows` identity is a placeholder:
replace it with the one Partner Center assigns before uploading an MSIX. Store builds (`--channel store`) carry no update
source, as a store updates its own apps.
