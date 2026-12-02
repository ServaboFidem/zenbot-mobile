#!/bin/bash
# Build Phonon's Android library (libptts_ffi.so, from gradium-ai/xn-ptts) at the pinned commit and copy it into the
# local Expo module, then print each file's SHA-256 for modules/phonon/PHONON.md.
#
#   ANDROID_NDK_HOME=<ndk> bash scripts/build-phonon.sh <folder for the xn-ptts checkout>
#
# Uses xn-ptts's own android/build.sh, whose flags are the ones this app needs: arm64-v8a built for generic ARMv8 plus
# dotprod and fp16 (the app loads it only on a CPU that has both), x86_64 for the emulator, symbols stripped, 16 KB
# pages. Needs cargo-ndk and rustup.
set -euo pipefail
COMMIT=5032ecc
src="${1:?give a folder for the xn-ptts checkout}"
app="$(cd "$(dirname "$0")/.." && pwd)"
if [ ! -d "$src/.git" ]; then
  git clone https://github.com/gradium-ai/xn-ptts "$src"
fi
git -C "$src" fetch --quiet origin || true
git -C "$src" checkout --quiet "$COMMIT"
unset ARM64_FEATURES  # the build script's default (+dotprod,+fp16) is the one the app's CPU check matches
bash "$src/android/build.sh"
for abi in arm64-v8a x86_64; do
  mkdir -p "$app/modules/phonon/android/src/main/jniLibs/$abi"
  cp "$src/android/jniLibs/$abi/libptts_ffi.so" "$app/modules/phonon/android/src/main/jniLibs/$abi/libptts_ffi.so"
done
sha256sum "$app"/modules/phonon/android/src/main/jniLibs/*/libptts_ffi.so
