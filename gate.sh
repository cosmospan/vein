#!/bin/sh
set -eu
cd "$(dirname "$0")"
export VEIN_REFERENCE=1
npm run check
cmp build/vein.wasm runtime/vein.wasm
node tools/site.mjs
node tools/site-test.mjs
