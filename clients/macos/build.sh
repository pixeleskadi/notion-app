#!/bin/bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
output="$(mkdir -p "${1:?Give an output directory}"; cd "$1"; pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
app="$work/Personal Workspace.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
for arch in arm64 x86_64; do
  minimum=12.0
  if [[ "$arch" == x86_64 ]]; then minimum=14.0; fi
  xcrun swiftc -O -target "$arch-apple-macosx$minimum" \
    -module-cache-path "$work/swift-cache-$arch" "$here/main.swift" -o "$work/workspace-$arch"
done
xcrun lipo -create "$work/workspace-arm64" "$work/workspace-x86_64" -output "$app/Contents/MacOS/Personal Workspace"
icons="$work/Workspace.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$repo/frontend/public/workspace-512.png" --out "$icons/icon_${size}x${size}.png" >/dev/null
  doubled=$((size * 2))
  sips -z "$doubled" "$doubled" "$repo/frontend/public/workspace-512.png" --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/Workspace.icns"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>Personal Workspace</string>
  <key>CFBundleIdentifier</key><string>com.personalworkspace.client</string>
  <key>CFBundleName</key><string>Personal Workspace</string>
  <key>CFBundleDisplayName</key><string>Personal Workspace</string>
  <key>CFBundleIconFile</key><string>Workspace.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.1.0</string>
  <key>CFBundleVersion</key><string>2</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSMinimumSystemVersionByArchitecture</key><dict>
    <key>arm64</key><string>12.0</string>
    <key>x86_64</key><string>14.0</string>
  </dict>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict>
    <key>NSAllowsLocalNetworking</key><true/>
  </dict>
</dict>
</plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
mkdir "$work/disk"
mv "$app" "$work/disk/"
ln -s /Applications "$work/disk/Applications"
hdiutil create -quiet -fs HFS+ -format UDZO -volname "Personal Workspace" \
  -srcfolder "$work/disk" -ov "$output/Personal-Workspace-macOS.dmg"
hdiutil verify "$output/Personal-Workspace-macOS.dmg"
