#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${SDK:?Android SDK gerekli}"
BT="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"
mkdir -p build/classes build/dex
"$BT/aapt2" compile --dir res -o build/resources.zip
"$BT/aapt2" link -I "$PLATFORM" --manifest AndroidManifest.xml -o build/unsigned.apk build/resources.zip
javac --release 8 -cp "$PLATFORM" -d build/classes src/com/bayke/kahvezamani/MainActivity.java
"$BT/d8" --min-api 23 --lib "$PLATFORM" --output build/dex build/classes/com/bayke/kahvezamani/MainActivity.class
(cd build/dex && zip -q ../unsigned.apk classes.dex)
"$BT/zipalign" -f 4 build/unsigned.apk build/aligned.apk
keytool -genkeypair -keystore build/test.keystore -storepass android -keypass android -alias test -dname "CN=Kahve Zamani Test" -keyalg RSA -keysize 2048 -validity 3650 -noprompt
"$BT/apksigner" sign --ks build/test.keystore --ks-pass pass:android --key-pass pass:android --out build/Kahve-Zamani-V70-test.apk build/aligned.apk
"$BT/apksigner" verify --verbose --print-certs build/Kahve-Zamani-V70-test.apk
