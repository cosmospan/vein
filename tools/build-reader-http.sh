#!/bin/sh
# Supply a trusted, patched curl source tree with a generated configure script.
set -eu
cd "$(dirname "$0")/.."
prefix="$PWD/build/curl-lite"
src=${1:?Pass the path to an unpacked curl source tree}
(
  cd "$src"
  ./configure \
    --prefix="$prefix" \
    --disable-shared \
    --enable-static \
    --enable-http \
    --disable-ftp \
    --disable-file \
    --disable-ldap \
    --disable-ldaps \
    --disable-rtsp \
    --disable-dict \
    --disable-telnet \
    --disable-tftp \
    --disable-pop3 \
    --disable-imap \
    --disable-smb \
    --disable-smtp \
    --disable-gopher \
    --disable-mqtt \
    --disable-manual \
    --disable-docs \
    --with-openssl \
    --with-zlib \
    --without-libpsl \
    --without-zstd \
    --without-brotli \
    --without-libidn2 \
    --without-libssh2 \
    --without-nghttp2 \
    --without-nghttp3 \
    --without-ngtcp2 \
    --without-librtmp \
    --without-gssapi
  make -C lib -j "${JOBS:-2}"
  make -C lib install
  make -C include install
  make install-pkgconfigDATA
)
VEIN_READER_OUT=build/vein-reader-lite PKG_CONFIG_PATH="$prefix/lib/pkgconfig:${PKG_CONFIG_PATH:-}" sh tools/build-reader.sh
