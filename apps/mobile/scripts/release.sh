#!/usr/bin/env bash
# Builds a release APK (sideloading) and AAB (Play Store) against the production backend.
#   pnpm release              (from the repo root)
#   CLEAN=1 pnpm release      regenerate android/ from scratch first (after changing native packages)
#   ONLY=apk pnpm release     just the APK   (ONLY=aab for just the bundle)
#
# Signing: put your upload keystore details in apps/mobile/release-signing.env (gitignored):
#   RELEASE_STORE_FILE=/absolute/path/to/upload.jks
#   RELEASE_STORE_PASSWORD=...
#   RELEASE_KEY_ALIAS=upload
#   RELEASE_KEY_PASSWORD=...
# Without it the build is signed with the debug key: fine to sideload, rejected by the Play Store.
#
# Output lands in apps/mobile/releases/.
set -euo pipefail
cd "$(dirname "$0")/.."

# Production Convex URL from .env.production wins over the dev one in .env.
set -a
[ -f .env ] && . ./.env
. ./.env.production
[ -f release-signing.env ] && . ./release-signing.env
set +a
export NODE_ENV=production
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

TASKS=()
case "${ONLY:-both}" in
  apk) TASKS=(assembleRelease) ;;
  aab) TASKS=(bundleRelease) ;;
  both) TASKS=(assembleRelease bundleRelease) ;;
  *) echo "ONLY must be apk, aab or unset" >&2; exit 1 ;;
esac

SIGNING=()
if [ -n "${RELEASE_STORE_FILE:-}" ]; then
  [ -f "$RELEASE_STORE_FILE" ] || { echo "Keystore not found: $RELEASE_STORE_FILE" >&2; exit 1; }
  # AGP's injected signing properties override the debug signingConfig that prebuild generates,
  # so the generated (gitignored) android/ folder never needs hand edits.
  SIGNING=(
    -Pandroid.injected.signing.store.file="$RELEASE_STORE_FILE"
    -Pandroid.injected.signing.store.password="$RELEASE_STORE_PASSWORD"
    -Pandroid.injected.signing.key.alias="$RELEASE_KEY_ALIAS"
    -Pandroid.injected.signing.key.password="$RELEASE_KEY_PASSWORD"
  )
  echo "→ signing with $RELEASE_STORE_FILE ($RELEASE_KEY_ALIAS)"
else
  echo "⚠ no release-signing.env: signing with the DEBUG key (not accepted by the Play Store)"
fi
echo "→ backend $EXPO_PUBLIC_CONVEX_URL · tasks ${TASKS[*]}"

npx expo prebuild -p android --no-install ${CLEAN:+--clean}
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
node scripts/build-chart.mjs

# --max-workers=3: a full build otherwise runs this 15 GB machine out of memory.
(cd android && ./gradlew "${TASKS[@]}" "${SIGNING[@]}" --max-workers=3 \
  -Dorg.gradle.internal.http.socketTimeout=300000 -Dorg.gradle.internal.http.connectionTimeout=120000)

VERSION="$(node -p "require('./app.json').expo.version")"
STAMP="$(date +%Y%m%d-%H%M)"
mkdir -p releases
APK=android/app/build/outputs/apk/release/app-release.apk
AAB=android/app/build/outputs/bundle/release/app-release.aab
[[ " ${TASKS[*]} " == *" assembleRelease "* ]] && cp "$APK" "releases/xn-markets-$VERSION-$STAMP.apk"
[[ " ${TASKS[*]} " == *" bundleRelease "* ]] && cp "$AAB" "releases/xn-markets-$VERSION-$STAMP.aab"

echo "✓ done:"
ls -lh releases/*"$STAMP"*
