#!/usr/bin/env bash
# Fetches an LGPL ffmpeg for Windows x64 into vendor/ffmpeg, which electron-builder ships as
# resources/ffmpeg (Roadmap 14 slice 8). The BtbN builds' LGPL variant has no GPL parts and no
# libx264: H.264 uses Media Foundation (h264_mf), VP9 libvpx, Opus libopus, AAC ffmpeg's own.
# Bump BRANCH when BtbN retires it from the `latest` release.
set -euo pipefail

BRANCH=8.1
NAME=ffmpeg-n$BRANCH-latest-win64-lgpl-$BRANCH
BASE=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$ROOT/vendor/ffmpeg
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

curl -fsSL --retry 3 -o "$TMP/$NAME.zip" "$BASE/$NAME.zip"
curl -fsSL --retry 3 -o "$TMP/checksums.sha256" "$BASE/checksums.sha256"
(cd "$TMP" && grep " $NAME.zip\$" checksums.sha256 | sha256sum -c -)
(cd "$TMP" && 7z x -y "$NAME.zip" > /dev/null)

mkdir -p "$OUT"
cp "$TMP/$NAME/bin/ffmpeg.exe" "$OUT/ffmpeg.exe"
cp "$TMP/$NAME/LICENSE.txt" "$OUT/LICENSE.txt"
"$OUT/ffmpeg.exe" -hide_banner -buildconf | grep -Eq -- '--enable-(gpl|nonfree)' && { echo 'GPL/nonfree build refused' >&2; exit 1; }
"$OUT/ffmpeg.exe" -hide_banner -encoders | grep -q h264_mf
cat > "$OUT/SOURCE.txt" <<NOTE
This ffmpeg is LGPL software: the $NAME build from https://github.com/BtbN/FFmpeg-Builds
(build scripts and exact sources are published there).
NOTE
echo "ffmpeg ready: $OUT/ffmpeg.exe"
