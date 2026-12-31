#!/bin/sh
# Builds the web package the hub and the Worker serve (dist/web/zeno; machines download a release's
# instead, see backend/src/webclient.ts, and leave one built here alone), then adds what
# `nsh package` has no place for: the third-party notices, the push service worker at the site's root (its scope is the
# whole app), a stable icon URL for notifications, and the manifest's colors (the gallery's page).
set -e
# nsh.json is at the repository root, so nsh runs from there.
cd "$(dirname "$0")/.."
NSH="${NSH:-nsh}"
# The package directory is named after the display name (Zeno), but the Worker serves dist/web/zeno.
OUT="dist/web/zeno"
TMP="dist/.web-build"
rm -rf "$TMP"
"$NSH" package --target web -o "$TMP" "$@"
rm -rf "$OUT" dist/web/.release
mkdir -p dist/web
mv "$TMP"/* "$OUT"
rmdir "$TMP"
cp src/web/sw.js "$OUT/sw.js"
cp "$OUT"/icons/192.*.png "$OUT/icons/192.png"
# The licenses of others' work ask for their notices in every copy; the Worker serves this one at /licenses.txt.
cp THIRD-PARTY-NOTICES.md "$OUT/licenses.txt"
# -i.bak works with both GNU and BSD (macOS) sed
sed -i.bak 's/"background_color": "[^"]*"/"background_color": "#f7f7f4"/; s/"theme_color": "[^"]*"/"theme_color": "#f7f7f4"/' "$OUT/manifest.webmanifest"
rm -f "$OUT/manifest.webmanifest.bak"
echo "✓ added sw.js, licenses.txt, icons/192.png, manifest colors"
