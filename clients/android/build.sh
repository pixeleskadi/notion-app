#!/bin/bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
output="$(mkdir -p "${1:?Give an output directory}"; cd "$1"; pwd)"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
tools="$sdk/build-tools/36.0.0"
platform="$sdk/platforms/android-36/android.jar"
key="${ANDROID_KEYSTORE:?Set the path to your signing keystore}"
password="${ANDROID_KEYSTORE_PASSWORD_FILE:?Set the path to the keystore password file}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/res/drawable-nodpi" "$work/res/xml" "$work/classes" "$work/dex" "$work/java"
cp "$here/res/xml/network_security.xml" "$work/res/xml/"
cp "$repo/frontend/public/workspace-192.png" "$work/res/drawable-nodpi/workspace_icon.png"
"$tools/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$here/AndroidManifest.xml" \
  --java "$work/java" -o "$work/unsigned.apk" "$work/res.zip"
javac --release 8 -classpath "$platform" -d "$work/classes" \
  "$here/src/com/personalworkspace/client/MainActivity.java"
(cd "$work/classes" && jar cf "$work/classes.jar" .)
"$tools/d8" --release --min-api 26 --lib "$platform" "$work/classes.jar" --output "$work/dex"
(cd "$work/dex" && zip -q -0 "$work/unsigned.apk" classes.dex)
"$tools/zipalign" -f -p 4 "$work/unsigned.apk" "$work/aligned.apk"
"$tools/apksigner" sign --v4-signing-enabled false --ks "$key" --ks-pass "file:$password" --ks-key-alias personal-workspace \
  --out "$output/Personal-Workspace-Android.apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose "$output/Personal-Workspace-Android.apk"
"$tools/aapt2" dump badging "$output/Personal-Workspace-Android.apk" | head -9
