#!/usr/bin/env bash
# Copy shelfvideo's browser reader (its web/ folder) at a release tag into
# app/vendor/shelfvideo-<version>/; with --check, fail unless the copy there
# matches that tag byte for byte.
#
#   tools/vendor-shelfvideo.sh v1.0.0
#   tools/vendor-shelfvideo.sh v1.0.0 --check
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
TAG="${1:-}"; CHECK="${2:-}"
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "usage: tools/vendor-shelfvideo.sh vX.Y.Z [--check]" >&2; exit 2; }
DIR="app/vendor/shelfvideo-${TAG#v}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
AUTH=(); [[ -n "${GH_TOKEN:-}" ]] && AUTH=(-H "Authorization: Bearer $GH_TOKEN")
names=$(curl -fsS "${AUTH[@]+"${AUTH[@]}"}" "https://api.github.com/repos/roumail/shelfvideo/contents/web?ref=$TAG" | jq -r '.[] | select(.type == "file") | .name')
[[ -n "$names" ]] || { echo "no web/ files at shelfvideo $TAG" >&2; exit 1; }
while IFS= read -r n; do
  curl -fsS -o "$WORK/$n" "https://raw.githubusercontent.com/roumail/shelfvideo/$TAG/web/$n"
done <<<"$names"
if [[ "$CHECK" == --check ]]; then
  diff -r "$WORK" "$DIR" >/dev/null || { echo "MISMATCH: $DIR differs from shelfvideo $TAG" >&2; exit 1; }
  echo "OK: $DIR matches shelfvideo $TAG"
else
  rm -rf "$DIR" && mkdir -p "$DIR" && cp "$WORK"/* "$DIR"/
  echo "vendored shelfvideo $TAG into $DIR"
fi
