#!/usr/bin/env bash
set -euo pipefail
cd /build
export BUILD_JOBS="${BUILD_JOBS:-$(nproc)}"
export EMCC_CORES="$BUILD_JOBS"
export BINARYEN_CORES="$BUILD_JOBS"
for patch in /project/engine/patches/*.patch; do
  if ! git -C /qemu apply --reverse --check "$patch" 2>/dev/null; then git -C /qemu apply "$patch"; fi
done
cp /project/engine/opfs.c /qemu/block/opfs.c
sed -i "/'opfs.c',/d" /qemu/block/meson.build
sed -i "/'null.c',/a\  'opfs.c'," /qemu/block/meson.build
EXTRA_CFLAGS='-O3 -Wno-error=unused-command-line-argument -matomics -mbulk-memory -DNDEBUG -DG_DISABLE_ASSERT -D_GNU_SOURCE -sASYNCIFY=1 -pthread -sPROXY_TO_PTHREAD=1 -sFORCE_FILESYSTEM -sALLOW_TABLE_GROWTH -sTOTAL_MEMORY=2300MB -sWASM_BIGINT -sMALLOC=mimalloc --js-library=/build/node_modules/xterm-pty/emscripten-pty.js -sEXPORT_ES6=1 -sASYNCIFY_IMPORTS=ffi_call_js'
emconfigure /qemu/configure --static --target-list=x86_64-softmmu --cpu=wasm32 --cross-prefix= \
  --without-default-features --enable-system --with-coroutine=fiber \
  --extra-cflags="$EXTRA_CFLAGS" --extra-cxxflags="$EXTRA_CFLAGS" \
  --extra-ldflags="-sEXPORTED_RUNTIME_METHODS=getTempRet0,setTempRet0,addFunction,removeFunction,TTY,FS -sEXIT_RUNTIME=1"
emmake make -j "$BUILD_JOBS" qemu-system-x86_64
mkdir -p /output
cp qemu-system-x86_64 /output/qemu.mjs
cp qemu-system-x86_64.{wasm,worker.js} /output/
cp /pack/* /output/

chmod 644 /output/*
