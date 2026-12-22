#!/bin/sh
# Create a new app bundle only. No service is launched.
set -eu
umask 077
cd "$(dirname "$0")/../../.."
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ] || [ "$(/usr/bin/uname -s)" != Darwin ]; then
  echo "Usage: sh scripts/local-edition/macos/build.sh RELEASE_NAME NEW_ABSOLUTE_APP_PATH [--preview]" >&2
  exit 2
fi
root="$HOME/Library/Application Support/WeaveOps/Local-20261222"
name=$1
output=$2
preview=0
if [ "$#" = 3 ]; then
  [ "$3" = "--preview" ] || exit 2
  preview=1
fi
case "$output" in /*.app) ;; *) exit 2 ;; esac
[ ! -e "$output" ] && [ ! -L "$output" ] || exit 1
revision=$(/usr/bin/env -i PATH=/usr/bin:/bin "$root/runtime/node" --input-type=module - "$root" "$name" "$preview" <<'NODE'
import {join} from "node:path";
import {privateJson,privatePath,verifyRelease} from "./scripts/local-edition/private-files.mjs";
const [root,name,preview]=process.argv.slice(2);
if(!/^(candidate-)?r-[a-f0-9]{12}-[a-f0-9]{8}$/.test(name))process.exit(2);
const release=join(root,"releases",name);
await privatePath(release,true);
const build=await privateJson(join(release,"release.json"));
if(build.format!=="weaveops-local-v1" || !/^[0-9a-f]{40}$/.test(build.revision)
  || !name.includes("r-"+build.revision.slice(0,12)+"-")
  || (preview!=="1" && build.candidate!==false))process.exit(2);
await verifyRelease(release,build);
console.log(build.revision);
NODE
)
if [ "$preview" = 0 ]; then
  [ "$(git rev-parse HEAD)" = "$revision" ] && [ -z "$(git status --porcelain)" ] || exit 1
fi
src=scripts/local-edition/macos
scratch=$(/usr/bin/mktemp -d -t weaveops-mac)
trap '/bin/rm -rf "$scratch"' EXIT
contents="$scratch/WeaveOps.app/Contents"
resources="$contents/Resources"
icons="$scratch/WeaveOps.iconset"
/bin/mkdir -p "$contents/MacOS" "$resources" "$icons"
set -- -parse-as-library -target "$(/usr/bin/uname -m)-apple-macos14.0" -O -warnings-as-errors
if [ "$preview" = 1 ]; then set -- "$@" -D PREVIEW; fi
/usr/bin/xcrun swiftc "$@" "$src/Installation.swift" "$src/Launcher.swift" "$src/Preview.swift" -o "$contents/MacOS/WeaveOps"
/bin/cp public/branding/weaveops-mark-64.png "$resources/Mark.png"
/bin/cp "$src/QuickStart.html" "$resources/QuickStart.html"
# Use the existing favicon viewBox and the repository's original brand asset.
/usr/bin/sips -c 660 660 --cropOffset 188 296 public/branding/weaveops-original.png --out "$scratch/mark.png" >/dev/null
for width in 16 32 128 256 512; do
  prefix="$icons/icon_$width"x"$width"
  /usr/bin/sips -z "$width" "$width" "$scratch/mark.png" --out "$prefix.png" >/dev/null
  doubled=$((width*2))
  /usr/bin/sips -z "$doubled" "$doubled" "$scratch/mark.png" --out "$prefix@2x.png" >/dev/null
done
/usr/bin/iconutil --convert icns --output "$resources/AppIcon.icns" "$icons"
cat >"$contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>WeaveOps</string>
<key>CFBundleDisplayName</key><string>WeaveOps 本机整合版</string>
<key>CFBundleIdentifier</key><string>local.weaveops.desktop</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>CFBundleExecutable</key><string>WeaveOps</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>2026.12.22</string>
<key>CFBundleVersion</key><string>20261222.1</string>
<key>CFBundleIconFile</key><string>AppIcon.icns</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>WOLocalRelease</key><string>$name</string>
<key>WOLocalCommit</key><string>$revision</string>
</dict></plist>
PLIST
/usr/bin/plutil -lint "$contents/Info.plist" >/dev/null
/usr/bin/codesign --force --sign - --timestamp=none "$scratch/WeaveOps.app"
/usr/bin/codesign --verify --strict "$scratch/WeaveOps.app"
/bin/mkdir "$output"
/usr/bin/ditto "$scratch/WeaveOps.app" "$output"
/usr/bin/codesign --verify --strict --deep "$output"
if [ "$preview" = 0 ]; then "$output/Contents/MacOS/WeaveOps" --check-installation; fi
