#!/bin/bash
# Double-click to run Cardsmith on its own (macOS). Needs Node.js 18 or newer.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Cardsmith needs Node.js. Install it from https://nodejs.org (the LTS version), then double-click this file again."
  read -r -p "Press Return to close."
  exit 1
fi
if ! node -e 'process.exit(+(process.versions.node.split(".")[0] < 18))'; then
  echo "This Node.js is too old. Install the LTS version from https://nodejs.org, then double-click this file again."
  read -r -p "Press Return to close."
  exit 1
fi
node standalone/serve.mjs
