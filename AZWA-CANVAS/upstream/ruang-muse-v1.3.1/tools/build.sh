#!/usr/bin/env bash
# Standalone SDK build. No Gradle daemon required.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK directory}"
tools="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/35.0.0}"
jar="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
src="$root/app/src/main"
out="$root/build"
mkdir -p "$out"
work=$(mktemp -d "$out/session.XXXXXX")
cd "$work"
mkdir classes dex
aar="${WEBKIT_AAR:-$out/webkit-1.12.1.aar}"
if [[ ! -f "$aar" ]]; then
    curl -fsSL 'https://dl.google.com/dl/android/maven2/androidx/webkit/webkit/1.12.1/webkit-1.12.1.aar' -o "$aar"
fi
echo "18a0a51ad129e0c8563f031d46c8a7e61169f56ae84e562a0d75686941262111  $aar" | sha256sum -c -
unzip -p "$aar" classes.jar > webkit.jar
sed 's@<manifest @<manifest package="id.ruangmuse.hub" @' "$src/AndroidManifest.xml" > AndroidManifest.xml
"$tools/aapt2" compile --dir "$src/res" -o resources.zip
"$tools/aapt2" link -I "$jar" -A "$src/assets" --manifest AndroidManifest.xml --java . --min-sdk-version 28 --target-sdk-version 35 --version-name 1.3.1 --version-code 9 -o base.apk resources.zip
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -nowarn -source 17 -target 17 -cp "$jar:webkit.jar" -d classes id/ruangmuse/hub/R.java "$src/java/id/ruangmuse/hub/"*.java
(cd classes && zip -q -r ../app.jar .)
"$tools/d8" --release --min-api 28 --lib "$jar" --output dex app.jar webkit.jar
(cd dex && zip -q ../base.apk classes.dex)
"$tools/zipalign" -p -f 4 base.apk align.apk
keys="${TEST_KEY_DIR:-$root/.testkeys}"
mkdir -p "$keys"
if [[ ! -f "$keys/local.jks" ]]; then
    openssl rand -hex 24 > "$keys/keypass"
    keytool -genkeypair -alias beta -keystore "$keys/local.jks" -keyalg RSA -keysize 3072 -validity 3650 -storepass:file "$keys/keypass" -dname "CN=Ruang Muse Test Build"
fi
sign() {
    "$tools/apksigner" sign --ks "$keys/local.jks" --ks-pass "file:$keys/keypass" --out "$out/$2.apk" "$1"
    "$tools/apksigner" verify --verbose "$out/$2.apk"
}
sign align.apk Ruang-Muse-1.3.1
mkdir test
cd test
mkdir classes dex
"$tools/aapt2" link -I "$jar" --manifest "$root/tests/AndroidManifest.xml" --min-sdk-version 28 --target-sdk-version 35 --version-name 1 --version-code 1 -o base.apk
java -m jdk.compiler/com.sun.tools.javac.Main -cp "$jar" -d classes "$root/tests/SessionTest.java"
(cd classes && zip -q -r ../app.jar .)
"$tools/d8" --min-api 28 --lib "$jar" --output dex app.jar
(cd dex && zip -q ../base.apk classes.dex)
"$tools/zipalign" -f 4 base.apk align.apk
sign align.apk SessionTest
