#!/usr/bin/env bash
# Builds the Android app and publishes it in download/ with latest.json, so installed apps offer the update by
# themselves on their next start. Only needed when android/ changes — screens, features and content come from the
# website and reach the app with every deploy, without a new APK.
#   ANDROID_HOME=/path/to/sdk tools/android-release.sh <versionCode>     (versionCode must be higher than the last one)
set -euo pipefail
cd "$(dirname "$0")/.."
code="${1:?versionCode}"
prev=$(python3 -c "import json;print(json.load(open('download/latest.json'))['versionCode'])" 2>/dev/null || echo 0)
[ "$code" -gt "$prev" ] || { echo "versionCode $code must be higher than $prev"; exit 1; }
(cd android && CT_VERSION_CODE="$code" ./gradlew --no-daemon -q :app:testReleaseUnitTest :app:assembleRelease)
mkdir -p download
cp android/app/build/outputs/apk/release/app-release.apk download/coach-talya.apk
sha=$(sha256sum download/coach-talya.apk | cut -d' ' -f1)
cat > download/latest.json <<JSON
{ "versionCode": $code, "versionName": "1.0.$code", "apk": "https://coach-talya.vercel.app/download/coach-talya.apk", "sha256": "$sha" }
JSON
echo "download/coach-talya.apk  versionCode $code  sha256 $sha"
