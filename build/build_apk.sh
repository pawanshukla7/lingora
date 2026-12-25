#!/data/user/0/ai.antigem/files/usr/bin/bash
# LINGORA AI - manual APK build pipeline (no Gradle / Android Studio required).
# Toolchain: OpenJDK 21 (javac/java) + Android SDK platform android-35 +
#            r8.jar (D8) + aapt2 + apksigner + Python (zipalign.py).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
HOME_DIR="${HOME:-/data/user/0/ai.antigem/files/home}"
SDK="${ANDROID_SDK:-$HOME_DIR/android-sdk}"
AJ="$SDK/platforms/android-35/android.jar"
R8="$SDK/cmdline-tools/latest/lib/r8.jar"

VERSION_NAME="1.0.1"
VERSION_CODE="2"
APK_NAME="LingoraAI-v${VERSION_NAME}.apk"
KS="bin/lingora-release.keystore"
KS_ALIAS="lingora"
KS_PASS="${LINGORA_KS_PASS:-}"
if [ -z "$KS_PASS" ]; then
  echo "Set LINGORA_KS_PASS to the release keystore password (used to create/sign with $KS)." >&2
  exit 1
fi

echo "== 1/7 Assemble web app (js parts -> assets/app.js) =="
cat build/js_parts/p1.js build/js_parts/p2.js build/js_parts/p3.js \
    build/js_parts/p4.js build/js_parts/p5.js build/js_parts/p7.js \
    build/js_parts/p6.js > app/src/main/assets/app.js
if command -v node >/dev/null 2>&1; then node --check app/src/main/assets/app.js; fi

echo "== 2/7 Compile Java sources =="
rm -rf build/classes build/dex build/res.zip build/unsigned.apk build/aligned.apk
mkdir -p build/classes build/dex
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$AJ" \
      -d build/classes app/src/main/java/ai/lingora/app/MainActivity.java

echo "== 3/7 Dex with D8 (r8.jar) =="
java -cp "$R8" com.android.tools.r8.D8 --release --lib "$AJ" --min-api 24 \
     --output build/dex build/classes/ai/lingora/app/*.class

echo "== 4/7 aapt2 compile + link =="
aapt2 compile --dir app/src/main/res -o build/res.zip
aapt2 link -o build/unsigned.apk -I "$AJ" \
     --manifest app/src/main/AndroidManifest.xml \
     -A app/src/main/assets build/res.zip
zip -q -j build/unsigned.apk build/dex/classes.dex

echo "== 5/7 Align (4-byte, stored entries) =="
python3 build/zipalign.py build/unsigned.apk build/aligned.apk

echo "== 6/7 Release keystore =="
if [ ! -f "$KS" ]; then
  keytool -genkeypair -v -keystore "$KS" -alias "$KS_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=LINGORA AI, OU=Mobile, O=LINGORA, L=New Delhi, ST=Delhi, C=IN"
fi

echo "== 7/7 Sign with apksigner (v1+v2+v3) =="
apksigner sign --ks "$KS" --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --out "bin/$APK_NAME" build/aligned.apk
apksigner verify --verbose --print-certs "bin/$APK_NAME" | head -20
echo "BUILT: bin/$APK_NAME"
