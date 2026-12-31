# Releasing Zeno

A tag `vX.Y.Z` makes `.github/workflows/release.yml` package the apps and publish them as a GitHub release of
`EggFine/Zeno`. The installers, the web client machines download and the in-app updates all read the latest release.

## Before the first release: your own signing keys

`nsh.json` names this repository as the update source and has no keys yet, so apps can be packaged and installed, but the
release job stops until these exist. Noop's keys belong to its author and cannot be used here.

1. Make two key pairs outside the repository and keep every `.secret` file private. `root.secret` stays offline.

   ```sh
   nsh keygen ~/zeno-keys/root       # the apps trust it
   nsh keygen ~/zeno-keys/release    # signs updates, in CI
   ```

2. Certify the release key with the root, once a year (a certificate lasts 365 days):

   ```sh
   nsh certify --root ~/zeno-keys/root.secret --key ~/zeno-keys/release.pub --apps com.eggfine.zeno -o ~/zeno-keys/release.cert
   ```

   [NSH: OTA updates](https://github.com/longbridge/nsh/blob/main/website/docs/ota-updates.md) explains the two levels.
3. Put the public keys in `nsh.json`. They ship inside the apps, so an app built before this step never updates itself:

   ```json
   "updater": {
     "github": "EggFine/Zeno",
     "publicKey": "<contents of release.pub>",
     "packages": { "roots": ["<contents of root.pub>"] }
   }
   ```

4. Add the repository secrets `NSH_PACKAGE_KEY` (`release.secret`) and `NSH_PACKAGE_CERT` (its certificate), and for
   Android `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS` and `ANDROID_KEYSTORE_PASSWORD`.

## App stores

Zeno is in no store. `nsh.json` has no App Store or Microsoft Store app ID, and its `windows` identity is a placeholder:
replace it with the one Partner Center assigns before uploading an MSIX. Store builds (`--channel store`) carry no update
source, as a store updates its own apps.
