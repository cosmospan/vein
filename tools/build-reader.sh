#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
test -f build/vein.a || { echo 'Run npm run build:core first' >&2; exit 1; }
node --input-type=module -e 'import {blocked} from "./lib/ports.mjs"; console.log("constexpr int blocked[] = {" + [...blocked].join(",") + "};")' >build/ports.h
flags=$(pkg-config --cflags --libs libcurl freetype2 libxml-2.0 libdeflate)
${CXX:-c++} -std=c++20 -O3 -Wall -Wextra -Ibuild native/reader.cpp build/vein.a $flags -pthread -ldl -o "${VEIN_READER_OUT:-build/vein-reader}"
