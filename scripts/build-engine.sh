#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cache=$PWD/.build/native
out=$PWD/artifacts/native
mkdir -p "$cache" "$out"

fetch() {
    local url=$1 file=$cache/$2 digest=$3
    if ! echo "$digest  $file" | sha256sum -c --status; then
        curl --fail --location --retry 3 "$url" -o "$file.part"
        echo "$digest  $file.part" | sha256sum --check
        mv "$file.part" "$file"
    fi
}
UNKERNEL_REPO=https://github.com/JeremySu0818/unkernel.git
UNKERNEL_BRANCH=x86-exp-perf
UNKERNEL_COMMIT=5a40faec77e2d5b257aa137135bf781d276212d1
ZIG_VERSION=0.16.0
ZIG_SHA256_x86_64=70e49664a74374b48b51e6f3fdfbf437f6395d42509050588bd49abe52ba3d00

resolve_zig() {
    if [ -n "${ZIG:-}" ] && [ -x "$ZIG" ] && [[ "$("$ZIG" version 2>/dev/null || true)" == 0.16.* ]]; then
        echo "$ZIG"
        return
    fi
    if command -v zig >/dev/null 2>&1 && [[ "$(zig version 2>/dev/null || true)" == 0.16.* ]]; then
        command -v zig
        return
    fi
    local zig_dir="$cache/zig-$ZIG_VERSION"
    if [ -x "$zig_dir/zig" ] && [[ "$("$zig_dir/zig" version 2>/dev/null || true)" == 0.16.* ]]; then
        echo "$zig_dir/zig"
        return
    fi
    if [ "$(uname -m)" != x86_64 ]; then
        echo "Zig 0.16.x is required (set ZIG=/path/to/zig on $(uname -m))" >&2
        exit 1
    fi
    local tgz="zig-x86_64-linux-$ZIG_VERSION.tar.xz"
    fetch "https://ziglang.org/download/$ZIG_VERSION/$tgz" "$tgz" "$ZIG_SHA256_x86_64" >&2
    rm -rf "$zig_dir.tmp"
    mkdir -p "$zig_dir.tmp"
    tar -xJf "$cache/$tgz" --strip-components=1 -C "$zig_dir.tmp"
    rm -rf "$zig_dir"
    mv "$zig_dir.tmp" "$zig_dir"
    echo "$zig_dir/zig"
}

build_unkernel() {
    if [ "${UNKERNEL_REBUILD:-0}" != 1 ] && [ -f "$cache/kernel.wasm" ] &&
        [ "$(cat "$cache/kernel.commit" 2>/dev/null || true)" = "$UNKERNEL_COMMIT" ]; then
        return 0
    fi
    local zig_bin unkernel_dir patch_hash prev_hash
    zig_bin=$(resolve_zig)
    unkernel_dir="$cache/unkernel"
    if [ ! -e "$unkernel_dir/.git" ]; then
        mkdir -p "$unkernel_dir"
        git -C "$unkernel_dir" init -q
        git -C "$unkernel_dir" remote add origin "$UNKERNEL_REPO"
    else
        git -C "$unkernel_dir" remote set-url origin "$UNKERNEL_REPO"
    fi
    if [ "$(git -C "$unkernel_dir" rev-parse HEAD 2>/dev/null || true)" != "$UNKERNEL_COMMIT" ]; then
        git -C "$unkernel_dir" fetch --depth 1 origin "$UNKERNEL_COMMIT"
        git -C "$unkernel_dir" checkout -q --force --detach FETCH_HEAD
    fi
    if [ "$(git -C "$unkernel_dir" rev-parse HEAD)" != "$UNKERNEL_COMMIT" ]; then
        echo "Unexpected unkernel HEAD (expected $UNKERNEL_COMMIT from $UNKERNEL_BRANCH)" >&2
        exit 1
    fi
    patch_hash=$(
        {
            sed -n 's/^LINUX_BASE=//p' "$unkernel_dir/kernel/build.sh"
            find "$unkernel_dir/kernel/patches/linux" "$unkernel_dir/kernel/tools/fake-llvm" -type f | LC_ALL=C sort | xargs sha256sum
        } | sha256sum | cut -d' ' -f1
    )
    prev_hash=$(cat "$unkernel_dir/vendor/.linux-patches-sha256" 2>/dev/null || true)
    if [ -n "$prev_hash" ] && [ "$prev_hash" != "$patch_hash" ]; then
        rm -rf "$unkernel_dir/vendor/src/linux-wasm-kernel" \
            "$unkernel_dir/vendor/build/kernel" \
            "$unkernel_dir/vendor/build/kernel-smp"
    fi
    mkdir -p "$unkernel_dir/vendor"
    echo "$patch_hash" > "$unkernel_dir/vendor/.linux-patches-sha256"
    (
        cd "$unkernel_dir"
        "$zig_bin" build -Dkwemu-jit=true -Dcpu=baseline
        "$zig_bin" build -Dkwemu-jit=true -Dkwemu-atomics=true -Dcpu=baseline --prefix vendor/build/kwemu-smp
        ZIG="$zig_bin" KWEMU="$unkernel_dir/zig-out/lib/libkwemu.a" KWEMU_SMP="$unkernel_dir/vendor/build/kwemu-smp/lib/libkwemu.a" \
            KW_RELEASE=1 KW_VK=0 KW_VA=0 ./kernel/build.sh kernel
        ZIG="$zig_bin" KWEMU="$unkernel_dir/zig-out/lib/libkwemu.a" KWEMU_SMP="$unkernel_dir/vendor/build/kwemu-smp/lib/libkwemu.a" \
            KW_RELEASE=1 KW_VK=0 KW_VA=0 ./kernel/build.sh smp
        ZIG="$zig_bin" KW_RELEASE=1 KW_SMP=1 KW_VK=0 KW_VA=0 ./kernel/build.sh datadisk
        ZIG="$zig_bin" KW_RELEASE=1 KW_SMP=1 KW_VK=0 KW_VA=0 ./kernel/build.sh base
    )
    install -m644 "$unkernel_dir/vendor/build/bundle/unkernel.wasm" "$cache/kernel.wasm.part"
    mv "$cache/kernel.wasm.part" "$cache/kernel.wasm"
    echo "$UNKERNEL_COMMIT" > "$cache/kernel.commit"
}

build_unkernel
fetch https://archive.archlinux.org/iso/2026.11.01/archlinux-bootstrap-2026.11.01-x86_64.tar.zst arch.tar.zst 655bc99849b80859173fa39338a6c910185e952173f6a1a61526cfa34ab8339c

has_erofs_codecs() {
    command -v mkfs.erofs >/dev/null 2>&1 && mkfs.erofs --help 2>&1 | grep -q zstd
}

if [ -x "$cache/tools/usr/bin/mkfs.erofs" ]; then
    export PATH="$cache/tools/usr/bin:$PATH"
fi
if [ -x "$cache/erofs-bin/mkfs.erofs" ]; then
    export PATH="$cache/erofs-bin:$PATH"
fi
if ! has_erofs_codecs; then
    fetch https://git.kernel.org/pub/scm/linux/kernel/git/xiang/erofs-utils.git/snapshot/erofs-utils-1.9.4.tar.gz \
        erofs-utils-1.9.4.tar.gz 7d135aa2550326a5acf20f53c518aea5a8900015ce50700044e40f818c31dd80
    erofs_src=$(mktemp -d "$cache/erofs-src-XXXXXXXX")
    tar -xzf "$cache/erofs-utils-1.9.4.tar.gz" -C "$erofs_src"
    (
        cd "$erofs_src/erofs-utils-1.9.4"
        ./autogen.sh
        ./configure --with-libzstd --disable-fuse --disable-lzma --disable-werror
        make -j"$(nproc)"
    )
    mkdir -p "$cache/erofs-bin"
    install -m755 "$erofs_src/erofs-utils-1.9.4/mkfs/mkfs.erofs" "$cache/erofs-bin/mkfs.erofs"
    rm -rf "$erofs_src"
    export PATH="$cache/erofs-bin:$PATH"
    has_erofs_codecs || { echo "mkfs.erofs lacks zstd support" >&2; exit 1; }
fi

build=$(mktemp -d "$cache/image-XXXXXXXX")
tmpgpg=$(mktemp -d "/tmp/arch-gpg-XXXXXX")
trap 'rm -rf "$build" "$tmpgpg"' EXIT

# Pre-populate pacman's GPG keyring outside fakeroot using a short /tmp path
# so gpg-agent's Unix socket never exceeds sun_path limits.
chmod 700 "$tmpgpg"
tar --zstd -xOf "$cache/arch.tar.zst" root.x86_64/usr/share/pacman/keyrings/archlinux.gpg > "$tmpgpg/archlinux.gpg"
tar --zstd -xOf "$cache/arch.tar.zst" root.x86_64/usr/share/pacman/keyrings/archlinux-trusted > "$tmpgpg/archlinux-trusted"
tar --zstd -xOf "$cache/arch.tar.zst" root.x86_64/usr/share/pacman/keyrings/archlinux-revoked > "$tmpgpg/archlinux-revoked"
touch "$tmpgpg/pubring.gpg" "$tmpgpg/secring.gpg"
cat > "$tmpgpg/gpg.conf" <<'EOF'
no-greeting
no-permission-warning
keyserver-options timeout=10
keyserver-options import-clean
keyserver-options no-self-sigs-only
EOF
cat > "$tmpgpg/gpg-agent.conf" <<'EOF'
disable-scdaemon
EOF
gpg --homedir "$tmpgpg" --batch --passphrase '' --quick-generate-key \
    "Arch Browser Pacman Master Key <root@arch-browser>" rsa2048 default never >/dev/null 2>&1
gpg --homedir "$tmpgpg" --quiet --import "$tmpgpg/archlinux.gpg"
while IFS=: read -r fp _; do
    [ -z "$fp" ] && continue
    case "$fp" in \#*) continue ;; esac
    gpg --homedir "$tmpgpg" --batch --yes --no-auto-check-trustdb --lsign-key "$fp" >/dev/null 2>&1
done < "$tmpgpg/archlinux-trusted"
gpg --homedir "$tmpgpg" --import-ownertrust "$tmpgpg/archlinux-trusted" >/dev/null 2>&1
while IFS= read -r fp; do
    [ -z "$fp" ] && continue
    case "$fp" in \#*) continue ;; esac
    printf 'disable\nquit\n' | LANG=C gpg --homedir "$tmpgpg" --command-fd 0 --no-auto-check-trustdb --quiet --batch --edit-key "$fp" >/dev/null 2>&1 || true
done < "$tmpgpg/archlinux-revoked"
gpg --homedir "$tmpgpg" --batch --check-trustdb >/dev/null 2>&1
gpgconf --homedir "$tmpgpg" --kill all >/dev/null 2>&1 || true
rm -rf "$tmpgpg"/S.* "$tmpgpg"/.#lk* "$tmpgpg"/random_seed "$tmpgpg"/openpgp-revocs.d \
    "$tmpgpg/archlinux.gpg" "$tmpgpg/archlinux-trusted" "$tmpgpg/archlinux-revoked"
mv "$tmpgpg" "$build/gnupg"

fakeroot -- bash guest/build-image.sh "$cache" "$build"

# Build a reproducible 1 GiB kwdata ext4 template so first-time creation fits
# inside Chromium's 2 GiB ephemeral OPFS quota (growable online via kwbox growfs).
mke2fs_bin=$(PATH="$PATH:/usr/sbin:/sbin" command -v mke2fs)
e2fsck_bin=$(PATH="$PATH:/usr/sbin:/sbin" command -v e2fsck)
cat > "$build/kwdata-mke2fs.conf" <<'EOF'
[defaults]
	base_features = sparse_super,large_file,filetype,resize_inode,dir_index,ext_attr
	default_mntopts = acl,user_xattr
	enable_periodic_fsck = 0
	blocksize = 4096
	inode_size = 256
	inode_ratio = 16384
[fs_types]
	ext4 = {
		features = has_journal,extent,huge_file,flex_bg,metadata_csum,metadata_csum_seed,64bit,dir_nlink,extra_isize,orphan_file
	}
EOF
truncate -s 1G "$build/kwdata.ext4"
MKE2FS_CONFIG="$build/kwdata-mke2fs.conf" E2FSPROGS_FAKE_TIME=1767225600 SOURCE_DATE_EPOCH=1767225600 \
    "$mke2fs_bin" -q -F -t ext4 -b 4096 -L kwdata -U 6b776461-7461-4000-8000-000000000001 -m 0 -J size=8 \
    -E "hash_seed=6b776461-7461-4000-8000-000000000002,lazy_itable_init=0,lazy_journal_init=0,root_owner=0:0,orphan_file_size=32K" \
    "$build/kwdata.ext4"
E2FSPROGS_FAKE_TIME=1767225600 "$e2fsck_bin" -fn "$build/kwdata.ext4" >/dev/null

install -m644 "$cache/kernel.wasm" "$out/unkernel.wasm"
mv "$build/arch.erofs" "$out/"
node scripts/manifest.mjs "$build/kwdata.ext4"
