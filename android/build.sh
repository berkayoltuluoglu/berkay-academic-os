#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:?Set ANDROID_HOME}
tools="$sdk/build-tools/${BUILD_TOOLS:-36.0.0}"
platform="$sdk/platforms/android-36/android.jar"
export PATH="$tools:$PATH"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{classes,dex,res/drawable-nodpi} build
cp ../mobile/assets/logo-256.png "$work/res/drawable-nodpi/logo.png"
mkdir -p "$work/site"/{assets,vendor}
cp ../mobile/{index.html,style.css,app.mjs,core.mjs,finance.mjs,statements.mjs,reminders.mjs,storage.mjs,api.mjs,config.js,manifest.webmanifest} "$work/site/"
cp ../mobile/assets/{logo,logo-256,logo-32}.png "$work/site/assets/"
cp ../mobile/vendor/supabase.js "$work/site/vendor/"
cp ../docs/simdi/lisanslar/supabase.md "$work/site/vendor/NOTICE.md"
aapt2 compile --dir res -o "$work/resources.zip"
aapt2 compile --dir "$work/res" -o "$work/icons.zip"
aapt2 link -I "$platform" --manifest AndroidManifest.xml -A "$work/site" \
    -o "$work/base.apk" "$work/resources.zip" "$work/icons.zip"
javac --release 11 -encoding UTF-8 -cp "$platform" -d "$work/classes" src/tr/academic/os/*.java
jar cf "$work/app.jar" -C "$work/classes" .
d8 --min-api 28 --lib "$platform" --output "$work/dex" "$work/app.jar"
zip -qj "$work/base.apk" "$work/dex/classes.dex"
zipalign -f -p 4 "$work/base.apk" "$work/aligned.apk"
key=build/preview.jks
if [[ ! -e $key ]]; then
    keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias preview \
        -dname "CN=Academic OS Preview" -keyalg RSA -keysize 2048 -validity 3650
fi
version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
apk="build/AcademicOS-$version.apk"
apksigner sign --ks "$key" --ks-pass pass:android --out "$apk" "$work/aligned.apk"
apksigner verify --verbose "$apk"
sha256sum "$apk"
