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

## Making a release

1. Write the notes into a draft: `gh release create vX.Y.Z --draft --target main --title "Zeno X.Y.Z" --notes-file <file>`. The
   update window of the apps shows them as they are at step 2.
2. Push the tag `vX.Y.Z` once CI is green on `main`. The workflow packages and signs everything and uploads it to the draft.
3. Publish it as a pre-release first (`gh release edit vX.Y.Z --draft=false --prerelease`): nothing installs or updates from it
   yet, but its files can be tried, with `ZENO_CLIENT_BASE_URL=https://github.com/EggFine/Zeno/releases/download/vX.Y.Z`.
4. `gh release edit vX.Y.Z --prerelease=false --latest` lets everyone have it.

The release carries `zeno-windows-x86_64-setup.exe` too, the installer for Windows that `installer/` makes. It is not signed, so
Windows warns about an unknown publisher before it runs. The in-app updates never use it. To put the installer into a release that
was published without it, run `gh workflow run installer.yml -f tag=vX.Y.Z -f upload=true`: that changes what everyone can download.

Machines do not wait for a release: they follow `main`, and take a commit only when the whole test suite passes on them.

## Trying the packaging

`gh workflow run release.yml --ref <branch>` builds every package and publishes nothing; only a tag does. Without the Android
secrets such a run signs the Android app with a debug key.

## App stores

Zeno is in no store. `nsh.json` has no App Store or Microsoft Store app ID, and its `windows` identity is a placeholder:
replace it with the one Partner Center assigns before uploading an MSIX. Store builds (`--channel store`) carry no update
source, as a store updates its own apps.
