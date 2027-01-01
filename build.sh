#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -x /opt/homebrew/opt/llvm@22/bin/clang ]; then export PATH="/opt/homebrew/opt/llvm@22/bin:/opt/homebrew/opt/lld@22/bin:$PATH";fi
export BLOOD_JOBS=2
mkdir -p build
cp LICENSE NOTICE runtime/BLOOD-LICENSE.txt build/
ext=so
if [ "$(uname -s)" = Darwin ]; then ext=dylib; fi
(cd src && blood check && blood lint && blood test &&
 blood build vein --release --emit staticlib --emit-header ../build/vein.h -o ../build/vein.a &&
 blood build vein --release --emit cdylib -o ../build/vein.$ext &&
 blood build vein --release --target wasm32-unknown-unknown --emit cdylib -o ../build/vein.wasm)
if [ "${1:-}" != "--core" ]; then node demo/build.mjs; fi
