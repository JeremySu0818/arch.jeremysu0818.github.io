#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build artifacts/runtime
QEMU_REV=0ef7b4e2814b231705d8371dd7997f5b72e70baf
if [[ ! -d .build/qemu/.git ]]; then git clone --depth 1 https://github.com/ktock/qemu-wasm.git .build/qemu; fi
git -C .build/qemu fetch --depth 1 origin "$QEMU_REV"
git -C .build/qemu checkout "$QEMU_REV"
docker build --network=host -t arch-qemu-toolchain -f engine/Toolchain.Dockerfile .
docker build --network=host -f guest/Dockerfile --output .build/guest .
mkdir -p .build/pack
cp .build/guest/bzImage .build/guest/initramfs.img .build/pack/
cp .build/qemu/pc-bios/{bios-256k.bin,vgabios-stdvga.bin,kvmvapic.bin,linuxboot_dma.bin,efi-virtio.rom} .build/pack/
docker run --rm --network=host -e BUILD_JOBS="${BUILD_JOBS:-$(nproc)}" \
 -v "$PWD:/project:ro" -v "$PWD/.build/qemu:/qemu" -v "$PWD/.build/pack:/pack:ro" \
 -v "$PWD/artifacts/runtime:/output" arch-qemu-toolchain bash /project/engine/build.sh
cp .build/guest/arch.raw.gz artifacts/runtime/
node scripts/manifest.mjs
