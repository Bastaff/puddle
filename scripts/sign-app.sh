#!/usr/bin/env bash
set -euo pipefail
APP="$1"; PROFILE="$2"; ENTS="$3"; ID="${APPLE_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
fail() { printf '✗ %s\n' "$*"; exit 1; }
[ -d "$APP" ] && [ -f "$PROFILE" ] && [ -f "$ENTS" ] || fail "usage: sign-app.sh <Puddle.app> <profile> <entitlements>"
want="$(/usr/libexec/PlistBuddy -c 'Print :com.apple.application-identifier' "$ENTS")"
have="$(security cms -D -i "$PROFILE" | plutil -extract Entitlements.com\\.apple\\.application-identifier raw -o - -)"
[ "$want" = "$have" ] || fail "the profile is for $have, the entitlements for $want"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist")"
[ "QTZU933VL4.$bundle" = "$want" ] || fail "the app is $bundle, the entitlements are for $want"
cp "$PROFILE" "$APP/Contents/embedded.provisionprofile"
exe="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Contents/Info.plist")"
for bin in "$APP"/Contents/MacOS/*; do
  [ "$(basename "$bin")" = "$exe" ] && continue
  codesign -f -s "$ID" -o runtime --timestamp --entitlements "$HERE/companion-app/Entitlements.plist" "$bin"
done
codesign -f -s "$ID" -o runtime --timestamp --entitlements "$ENTS" "$APP"
codesign --verify --deep --strict "$APP" || fail "the signature isn't whole"
echo "✓ signed $bundle with its profile; helpers keep only allow-jit"
