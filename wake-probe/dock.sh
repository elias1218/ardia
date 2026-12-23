set -euo pipefail
repo=$PWD; work=$(mktemp -d "$HOME/a14259.XXXX")
trap 'pkill -9 -f "$work/x" || true; sleep 1; . "$repo/scripts/lib/launchservices.sh"; ardia_ls_forget "$work" || true; rm -rf "$work"' EXIT
mkdir "$work/x"
if [ -n "${APP_ZIP:-}" ]; then ditto -xk "$APP_ZIP" "$work/x"; else curl -fsSL -o "$work/a.zip" https://github.com/ardia-browser/ardia/releases/download/v0.2.53-nightly.7/Ardia-0.2.53-nightly.7.zip; ditto -xk "$work/a.zip" "$work/x"; fi
app=$(ls -d "$work"/x/*.app)
clang -fobjc-arc -O1 -dynamiclib -framework AppKit -o "$work/late.dylib" "$repo/wake-probe/late.m"
cat > "$work/ent.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>com.apple.security.cs.disable-library-validation</key><true/><key>com.apple.security.cs.allow-dyld-environment-variables</key><true/><key>com.apple.security.cs.allow-jit</key><true/><key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/></dict></plist>
P
codesign --force --deep --sign - --options runtime --entitlements "$work/ent.plist" "$app" 2>/dev/null; codesign --force --sign - "$work/late.dylib" 2>/dev/null
echo "=== $(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$app/Contents/Info.plist") on macOS $(sw_vers -productVersion)"
node wake-probe/dock.mjs "$app/Contents/MacOS/$(/usr/libexec/PlistBuddy -c "Print CFBundleExecutable" "$app/Contents/Info.plist")" "$work" "$work/late.dylib"
