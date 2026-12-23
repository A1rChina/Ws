#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BT="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"

BUILD="$DIR/build"
DIST="$DIR/dist"
rm -rf "$BUILD"
mkdir -p "$BUILD/res" "$BUILD/gen" "$BUILD/obj" "$BUILD/dex" "$DIST"

"$BT/aapt2" compile --dir "$DIR/res" -o "$BUILD/res/compiled.zip"
"$BT/aapt2" link \
  -I "$PLATFORM" \
  --manifest "$DIR/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  -o "$BUILD/unaligned.apk" \
  "$BUILD/res/compiled.zip"

find "$DIR/src" "$BUILD/gen" -name '*.java' > "$BUILD/sources.txt"
javac --release 11 -classpath "$PLATFORM" -d "$BUILD/obj" @"$BUILD/sources.txt"

"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$BUILD/dex" $(find "$BUILD/obj" -name '*.class')

(cd "$BUILD/dex" && zip -q -r "$BUILD/unaligned.apk" classes*.dex)

"$BT/zipalign" -f 4 "$BUILD/unaligned.apk" "$BUILD/aligned.apk"

KEYSTORE="$BUILD/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v -keystore "$KEYSTORE" -storepass android -alias androiddebugkey -keypass android \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Ways PDA,O=Ways,C=CN" >/dev/null 2>&1
fi

"$BT/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --out "$DIST/ways-pda.apk" \
  "$BUILD/aligned.apk"

"$BT/apksigner" verify "$DIST/ways-pda.apk"
ls -lh "$DIST/ways-pda.apk"
