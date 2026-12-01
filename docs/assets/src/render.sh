#!/bin/bash
# 把 docs/assets/src 里的 HTML 渲染成 PNG（无头 Chrome）。
#   bash docs/assets/src/render.sh
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
assets="$(dirname "$here")"
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
profile="$(mktemp -d)"
"$chrome" --headless=new --disable-gpu --no-first-run --hide-scrollbars --user-data-dir="$profile" \
    --force-device-scale-factor=1 --window-size=1280,640 \
    --screenshot="$assets/social-preview.png" "file://$here/social.html" 2>/dev/null
rm -rf "$profile"
echo "done: $assets/social-preview.png"
