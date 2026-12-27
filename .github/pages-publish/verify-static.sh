#!/usr/bin/env bash
set -euo pipefail

dist="$1"
non_static=$(find "$dist" ! -type f ! -type d -printf x -quit)
if [[ -n "$non_static" || ! -f "$dist/index.html" ]]; then
  echo 'Expected a static site with an index.html and no special files.' >&2
  exit 1
fi
for entry in _worker.js _routes.json _redirects functions wrangler.toml wrangler.json wrangler.jsonc .wrangler package.json .npmrc; do
  if [[ -e "$dist/$entry" ]]; then
    echo "Unexpected Pages artifact entry: $entry" >&2
    exit 1
  fi
done
if ! cmp -s "$dist/_headers" ../../public/_headers; then
  echo 'The Pages artifact must contain the checked-in _headers file.' >&2
  exit 1
fi
