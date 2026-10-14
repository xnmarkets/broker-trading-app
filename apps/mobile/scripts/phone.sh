#!/usr/bin/env bash
# Builds the app against the dev backend and installs + opens it on the USB-connected Android phone.
#   pnpm phone            (from the repo root)
#   CLEAN=1 pnpm phone    regenerate android/ from scratch first (after changing native packages)
set -euo pipefail
cd "$(dirname "$0")/.."

# Dev Convex URL and Clerk key from .env; exported so they win over .env.production in the bundle.
set -a
. ./.env
set +a
export NODE_ENV=production
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

DEVICE="${ANDROID_SERIAL:-$(adb devices | awk 'NR > 1 && $2 == "device" { print $1; exit }')}"
if [ -z "$DEVICE" ]; then
  echo "No phone found. Plug it in with USB debugging on, accept the prompt, and check 'adb devices'." >&2
  exit 1
fi
ABI="$(adb -s "$DEVICE" shell getprop ro.product.cpu.abi | tr -d '\r')"
echo "→ $(adb -s "$DEVICE" shell getprop ro.product.model | tr -d '\r') ($DEVICE, $ABI) · backend $EXPO_PUBLIC_CONVEX_URL"

npx expo prebuild -p android --no-install ${CLEAN:+--clean}
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
node scripts/build-chart.mjs

# --max-workers=3: a full build otherwise runs this 15 GB machine out of memory.
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures="$ABI" --max-workers=3 \
  -Dorg.gradle.internal.http.socketTimeout=300000 -Dorg.gradle.internal.http.connectionTimeout=120000)

adb -s "$DEVICE" install -r android/app/build/outputs/apk/release/app-release.apk
adb -s "$DEVICE" shell am start -n com.protrade.app/.MainActivity
