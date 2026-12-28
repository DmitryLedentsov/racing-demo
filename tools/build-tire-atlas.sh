#!/usr/bin/env bash
# Optional asset build: requires ImageMagick 7 and unpacked CC0 asset packs.
# Usage: bash tools/build-tire-atlas.sh /path/to/kenney /path/to/brackeys_vfx_bundle
set -euo pipefail
K="$1/PNG (Transparent)"
B="$2/flipbooks"
OUT="$(cd "$(dirname "$0")/.." && pwd)/assets/vfx/tire-atlas.png"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cell() {
 local n="$1" file="$2"; shift 2
 magick "$file" "$@" +repage -alpha on -channel RGB -evaluate set 100% +channel \
  -filter Lanczos -resize 480x480 -background none -gravity center -extent 512x512 \
  PNG32:"$TMP/$n.png"
}
cell 00 "$K/smoke_04.png"
cell 01 "$K/smoke_07.png"
cell 02 "$B/cloud_01_8x8.tga" -crop 128x128+256+384
cell 03 "$B/cloud_02_8x8.tga" -crop 128x128+640+512
cell 04 "$K/dirt_01.png"
cell 05 "$K/dirt_02.png"
cell 06 "$K/dirt_03.png"
cell 07 "$K/dirt_01.png" -flop -rotate 90
cell 08 "$B/cloud_01_8x8.tga" -crop 128x128+384+640
cell 09 "$B/cloud_02_8x8.tga" -crop 128x128+512+384
cell 10 "$K/dirt_01.png" -rotate 90
cell 11 "$K/dirt_02.png" -flop
cell 12 "$B/wispy_smoke_01_8x8.tga" -crop 128x128+512+384
cell 13 "$B/wispy_smoke_02_8x8.tga" -crop 128x128+384+512
# Build two spray clusters from Kenney's streak texture instead of using the
# same stone/clod silhouette for water. All the source alpha is preserved.
for n in 14 15; do
 args=()
 for i in {0..15}; do
  # Deterministic off-centre distribution with varied lengths and angle.
  x=$(( 52+(i*137+n*79)%315 )); y=$(( 42+(i*193+n*37)%310 ))
  sx=$(( 19+(i*17+n*11)%34 )); sy=$(( 30+(i*29+n*7)%71 ))
  a=$(( (i*37+n*13)%70-35 ))
  args+=( \( "$K/trace_01.png" -trim +repage -resize "${sx}x${sy}!" -background none -rotate "$a" +repage -channel RGB -evaluate set 100% +channel \) -gravity northwest -geometry "+$x+$y" -compose Over -composite )
 done
 magick -size 512x512 xc:none "${args[@]}" PNG32:"$TMP/$n.png"
done
magick montage "$TMP"/{00,01,02,03,04,05,06,07,08,09,10,11,12,13,14,15}.png -tile 4x4 -geometry 512x512+0+0 -background none -alpha on PNG32:"$OUT"
