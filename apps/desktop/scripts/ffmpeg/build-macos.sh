#!/usr/bin/env bash
# Builds a static, LGPL-only ffmpeg for macOS (universal: arm64 + x86_64) into vendor/ffmpeg,
# which electron-builder ships as Resources/ffmpeg (Roadmap 14 slice 8). No GPL parts and no
# libx264: H.264 uses Apple's VideoToolbox, VP9 uses libvpx (BSD), Opus uses libopus (BSD), AAC
# uses ffmpeg's own encoder. Needs Xcode command line tools, cmake, nasm and git.
#
# Source for the shipped binary (LGPL §6): the tags below, built with exactly this script.
set -euo pipefail

FFMPEG_TAG=n7.1.1
VPX_TAG=v1.15.0
OPUS_TAG=v1.5.2
MIN_MACOS=11.0

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=${FFMPEG_WORK:-$ROOT/.ffmpeg-build}
OUT=$ROOT/vendor/ffmpeg
JOBS=$(sysctl -n hw.ncpu)
HOST_ARCH=$(uname -m)

clone() {
  [ -d "$WORK/src/$1" ] || git clone --quiet --depth 1 --branch "$2" "$3" "$WORK/src/$1"
}
clone ffmpeg "$FFMPEG_TAG" https://github.com/FFmpeg/FFmpeg.git
clone libvpx "$VPX_TAG" https://github.com/webmproject/libvpx.git
clone opus "$OPUS_TAG" https://github.com/xiph/opus.git

build_arch() {
  local arch=$1 prefix=$WORK/$1 vpx_target ff_arch cross=()
  case $arch in
    arm64) vpx_target=arm64-darwin20-gcc; ff_arch=aarch64 ;;
    x86_64) vpx_target=x86_64-darwin20-gcc; ff_arch=x86_64 ;;
  esac
  # macOS bash 3.2 treats an empty "${cross[@]}" as unbound under set -u, so expand it guarded.
  [ "$arch" = "$HOST_ARCH" ] || cross=(--enable-cross-compile)
  local flags="-arch $arch -mmacosx-version-min=$MIN_MACOS"

  mkdir -p "$WORK/build/$arch/vpx"
  (cd "$WORK/build/$arch/vpx" &&
    CFLAGS="$flags" CXXFLAGS="$flags" LDFLAGS="$flags" "$WORK/src/libvpx/configure" \
      --target="$vpx_target" --prefix="$prefix" --enable-static --disable-shared --enable-pic \
      --disable-examples --disable-tools --disable-docs --disable-unit-tests \
      --disable-vp8 --enable-vp9 --disable-vp9-decoder &&
    make -j"$JOBS" && make install)

  cmake -S "$WORK/src/opus" -B "$WORK/build/$arch/opus" -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_OSX_ARCHITECTURES="$arch" -DCMAKE_OSX_DEPLOYMENT_TARGET="$MIN_MACOS" \
    -DCMAKE_INSTALL_PREFIX="$prefix" -DBUILD_SHARED_LIBS=OFF -DOPUS_BUILD_PROGRAMS=OFF -DOPUS_BUILD_TESTING=OFF
  cmake --build "$WORK/build/$arch/opus" --target install -j"$JOBS"

  mkdir -p "$WORK/build/$arch/ffmpeg"
  (cd "$WORK/build/$arch/ffmpeg" &&
    PKG_CONFIG_PATH="$prefix/lib/pkgconfig" "$WORK/src/ffmpeg/configure" \
      --prefix="$prefix" --arch="$ff_arch" --target-os=darwin ${cross[@]+"${cross[@]}"} \
      --cc="clang -arch $arch" --extra-cflags="$flags" --extra-ldflags="$flags" \
      --pkg-config-flags=--static --enable-static --disable-shared \
      --disable-autodetect --enable-videotoolbox --enable-libvpx --enable-libopus \
      --disable-ffplay --disable-ffprobe --disable-doc --disable-network --disable-debug &&
    make -j"$JOBS" && make install)
}

build_arch arm64
build_arch x86_64

mkdir -p "$OUT"
lipo -create "$WORK/arm64/bin/ffmpeg" "$WORK/x86_64/bin/ffmpeg" -output "$OUT/ffmpeg"
chmod +x "$OUT/ffmpeg"

# Refuse to ship a GPL or nonfree build, or one that links anything outside the OS.
"$OUT/ffmpeg" -hide_banner -buildconf | grep -Eq -- '--enable-(gpl|nonfree)' && { echo 'GPL/nonfree build refused' >&2; exit 1; }
"$OUT/ffmpeg" -hide_banner -encoders | grep -q h264_videotoolbox
"$OUT/ffmpeg" -hide_banner -encoders | grep -q libvpx-vp9
# otool prints a "<path> (architecture <arch>):" header per slice of the universal binary: skip those.
if otool -L "$OUT/ffmpeg" | grep -Ev ':$' | grep -Ev '^\s*(/usr/lib/|/System/Library/)'; then
  echo 'ffmpeg links a non-system library' >&2
  exit 1
fi
cp "$WORK/src/ffmpeg/COPYING.LGPLv2.1" "$OUT/LICENSE.txt"
cat > "$OUT/SOURCE.txt" <<NOTE
This ffmpeg is LGPL-2.1 software built from unmodified sources:
  FFmpeg $FFMPEG_TAG  https://github.com/FFmpeg/FFmpeg
  libvpx $VPX_TAG     https://github.com/webmproject/libvpx
  libopus $OPUS_TAG   https://github.com/xiph/opus
Build script: apps/desktop/scripts/ffmpeg/build-macos.sh in https://github.com/hynding/savig
NOTE
echo "ffmpeg ready: $OUT/ffmpeg"
