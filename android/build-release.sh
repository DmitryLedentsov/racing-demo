#!/usr/bin/env bash
# No Gradle/Capacitor or Android Studio required. Uses standard SDK build-tools.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
: "${ANDROID_SDK_ROOT:?Set ANDROID_SDK_ROOT to Android SDK}"
TOOLS="${ANDROID_BUILD_TOOLS:-$ANDROID_SDK_ROOT/build-tools/35.0.0}"
PLATFORM="${ANDROID_PLATFORM_JAR:-$ANDROID_SDK_ROOT/platforms/android-35/android.jar}"
: "${RELEASE_KEYSTORE:?Set RELEASE_KEYSTORE to your private release keystore}"
: "${RELEASE_STORE_PASSWORD:?Set RELEASE_STORE_PASSWORD}"
export RELEASE_KEY_PASSWORD="${RELEASE_KEY_PASSWORD:-$RELEASE_STORE_PASSWORD}"
ALIAS="${RELEASE_KEY_ALIAS:-nightshift}"
OUT="${ANDROID_OUT:-$ROOT/android/dist}"
BUILD="$ROOT/android/.build"
mkdir -p "$OUT"
rm -rf "$BUILD";mkdir -p "$BUILD/classes" "$BUILD/dex" "$BUILD/assets"
[[ -d node_modules/three && -d node_modules/rapier ]] || npm ci --no-audit --no-fund
python3 android/stage_web.py "$BUILD/assets/web"
python3 - "$BUILD/assets" <<'PY'
from pathlib import Path
import sys
a=Path(sys.argv[1]);web=a/'web'
(a/'web-index.tsv').write_text(''.join(f'{p.stat().st_size}\t{p.relative_to(web).as_posix()}\n' for p in sorted(web.rglob('*')) if p.is_file()))
PY
"$TOOLS/aapt2" compile --dir android/res -o "$BUILD/res.zip"
"$TOOLS/aapt2" link -I "$PLATFORM" --manifest android/AndroidManifest.xml -R "$BUILD/res.zip" -A "$BUILD/assets" -o "$BUILD/base.apk" --auto-add-overlay
if [[ -n "${ECJ_JAR:-}" ]]; then
 java -jar "$ECJ_JAR" -source 8 -target 8 -bootclasspath "$PLATFORM" -proc:none -d "$BUILD/classes" $(find android/src -name '*.java')
else
 javac --release 8 -cp "$PLATFORM" -d "$BUILD/classes" $(find android/src -name '*.java')
fi
"$TOOLS/d8" --release --min-api 26 --lib "$PLATFORM" --output "$BUILD/dex" $(find "$BUILD/classes" -name '*.class')
python3 - "$BUILD" <<'PY'
from pathlib import Path
import sys,zipfile
b=Path(sys.argv[1])
with zipfile.ZipFile(b/'base.apk','a') as z:
    for p in (b/'dex').glob('classes*.dex'): z.write(p,p.name,compress_type=zipfile.ZIP_DEFLATED)
PY
"$TOOLS/zipalign" -f -p 4 "$BUILD/base.apk" "$BUILD/aligned.apk"
"$TOOLS/apksigner" sign --v4-signing-enabled false --ks "$RELEASE_KEYSTORE" --ks-key-alias "$ALIAS" --ks-pass env:RELEASE_STORE_PASSWORD --key-pass env:RELEASE_KEY_PASSWORD --out "$OUT/nightshift-release.apk" "$BUILD/aligned.apk"
"$TOOLS/apksigner" verify --verbose --print-certs "$OUT/nightshift-release.apk"
"$TOOLS/zipalign" -c -p 4 "$OUT/nightshift-release.apk"
echo "Release APK: $OUT/nightshift-release.apk"
