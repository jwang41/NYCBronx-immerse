#!/usr/bin/env bash
# Turn a Google Earth Studio render (a folder of JPEG frames) into a web-ready
# flyover and upload it to Cloud Storage.
#
#   ./earth-studio/publish-flyover.sh <slug> <frames-dir> [bucket] [fps]
#
# Produces gs://<bucket>/flyovers/<slug>/flyover.mp4 (H.264, faststart) and poster.jpg.
# Requires ffmpeg and the gcloud CLI. Bucket defaults to $HERITAGE_BUCKET.
set -euo pipefail

SLUG="${1:?usage: publish-flyover.sh <slug> <frames-dir> [bucket] [fps]}"
FRAMES="${2:?usage: publish-flyover.sh <slug> <frames-dir> [bucket] [fps]}"
BUCKET="${3:-${HERITAGE_BUCKET:?pass a bucket or set HERITAGE_BUCKET}}"
FPS="${4:-30}"

command -v ffmpeg >/dev/null || { echo "ffmpeg not found"; exit 1; }
command -v gcloud >/dev/null || { echo "gcloud not found"; exit 1; }

OUT="$(dirname "$0")/renders/$SLUG"
SEQ="$OUT/seq"
rm -rf "$OUT" && mkdir -p "$SEQ"

# Earth Studio names frames like <project>_000.jpeg. Copy them in sorted order to a clean
# numbered sequence, which works with every ffmpeg build (including Windows, which has no glob input).
n=0
while IFS= read -r f; do
  printf -v name "%05d.jpg" "$n"
  cp "$f" "$SEQ/$name"
  n=$((n + 1))
done < <(find "$FRAMES" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) | sort)
[ "$n" -gt 0 ] || { echo "No frames found in $FRAMES"; exit 1; }
echo "› $n frames at ${FPS}fps"

# Web MP4: H.264, 1080p max, yuv420p for Safari, moov atom up front so it streams immediately.
ffmpeg -y -loglevel error -framerate "$FPS" -i "$SEQ/%05d.jpg" \
  -vf "scale='min(1920,iw)':-2" -c:v libx264 -preset slow -crf 22 \
  -pix_fmt yuv420p -movflags +faststart -an "$OUT/flyover.mp4"

# Poster: the middle frame, scaled for fast first paint.
printf -v mid "%05d.jpg" "$((n / 2))"
ffmpeg -y -loglevel error -i "$SEQ/$mid" -vf "scale=1600:-2" -q:v 3 "$OUT/poster.jpg"

echo "› Uploading to gs://$BUCKET/flyovers/$SLUG/"
gcloud storage cp "$OUT/flyover.mp4" "$OUT/poster.jpg" "gs://$BUCKET/flyovers/$SLUG/" \
  --cache-control="public, max-age=86400"

rm -rf "$SEQ"
echo "✓ https://storage.googleapis.com/$BUCKET/flyovers/$SLUG/flyover.mp4"
