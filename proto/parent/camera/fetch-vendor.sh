#!/bin/bash
# Downloads the pose-detection library and model into ./vendor/ so the camera page needs no internet at run time.
# Run once:  bash fetch-vendor.sh      (needs curl, tar, shasum — all standard on macOS)
#
# What it fetches (pinned, checksums verified):
#   1. @mediapipe/tasks-vision 0.10.21 from the npm registry  (Apache-2.0)
#        vision_bundle.mjs            -> vendor/vision_bundle.js   (renamed: the prototype server has no MIME type for .mjs)
#        wasm/vision_wasm_internal.*  -> vendor/wasm/
#        wasm/vision_wasm_nosimd_internal.* -> vendor/wasm/        (fallback for browsers without WebAssembly SIMD)
#   2. pose_landmarker_lite.task (float16, version 1) from Google's MediaPipe model storage (Apache-2.0)
#
# Why 0.10.21 and not the newest 1.x: the 1.x releases send usage metrics to Google
# (https://odml.pa.googleapis.com/v1/log, see that package's README "Privacy Notice").
# 0.10.21 contains no network endpoints at all. Do not bump the version without re-checking that.
set -euo pipefail

PKG_VERSION="0.10.21"
PKG_URL="https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-${PKG_VERSION}.tgz"
PKG_SHA256="343736570f433c0100ffc360dbe70f09cc502a5fc573f5cd95954692edc9cfde"
MODEL_URL="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
MODEL_SHA256="59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/vendor"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/runplay-vendor.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

check() {  # check <file> <sha256>
  local got
  got="$(shasum -a 256 "$1" | awk '{print $1}')"
  if [ "$got" != "$2" ]; then
    echo "Checksum mismatch for $1" >&2
    echo "  expected $2" >&2
    echo "  got      $got" >&2
    exit 1
  fi
}

echo "Fetching @mediapipe/tasks-vision ${PKG_VERSION} ..."
curl -fsSL --retry 2 -o "$TMP/pkg.tgz" "$PKG_URL"
check "$TMP/pkg.tgz" "$PKG_SHA256"
mkdir "$TMP/pkg"
tar -xzf "$TMP/pkg.tgz" -C "$TMP/pkg"

echo "Fetching pose_landmarker_lite.task ..."
curl -fsSL --retry 2 -o "$TMP/pose_landmarker_lite.task" "$MODEL_URL"
check "$TMP/pose_landmarker_lite.task" "$MODEL_SHA256"

rm -rf "$OUT"
mkdir -p "$OUT/wasm"
cp "$TMP/pkg/package/vision_bundle.mjs" "$OUT/vision_bundle.js"
cp "$TMP/pkg/package/wasm/vision_wasm_internal.js" "$TMP/pkg/package/wasm/vision_wasm_internal.wasm" \
   "$TMP/pkg/package/wasm/vision_wasm_nosimd_internal.js" "$TMP/pkg/package/wasm/vision_wasm_nosimd_internal.wasm" "$OUT/wasm/"
cp "$TMP/pose_landmarker_lite.task" "$OUT/pose_landmarker_lite.task"
[ -f "$TMP/pkg/package/LICENSE" ] && cp "$TMP/pkg/package/LICENSE" "$OUT/LICENSE-mediapipe.txt" || true
chmod -R u+rw,go+r "$OUT"
printf 'tasks-vision %s\nmodel %s\n' "$PKG_VERSION" "$MODEL_URL" > "$OUT/VERSION.txt"

echo "Done. Vendored into $OUT:"
du -sh "$OUT"
ls -l "$OUT" "$OUT/wasm"
