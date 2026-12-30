#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cache=$PWD/.build/native
out=$PWD/artifacts/native
mkdir -p "$cache" "$out"

TMP_CLEANUP=()
cleanup_tmp() {
    if [ "${#TMP_CLEANUP[@]}" -gt 0 ]; then
        rm -rf "${TMP_CLEANUP[@]}"
    fi
}
trap cleanup_tmp EXIT

fetch() {
    local url=$1 file=$cache/$2 digest=$3
    if ! echo "$digest  $file" | sha256sum -c --status; then
        curl --fail --location --retry 3 "$url" -o "$file.part"
        echo "$digest  $file.part" | sha256sum --check
        mv "$file.part" "$file"
    fi
}

UNKERNEL_REPO="${UNKERNEL_REPO:-https://github.com/pithings/unkernel.git}"
UNKERNEL_BRANCH="${UNKERNEL_BRANCH:-main}"
UNKERNEL_COMMIT="${UNKERNEL_COMMIT:-a07e87088acc52f243636ab91b1f9b223d17c232}"
ZIG_VERSION=0.16.0
ZIG_SHA256_x86_64=70e49664a74374b48b51e6f3fdfbf437f6395d42509050588bd49abe52ba3d00
ARCH_BOOTSTRAP_URL=https://archive.archlinux.org/iso/2026.12.01/archlinux-bootstrap-2026.12.01-x86_64.tar.zst
ARCH_BOOTSTRAP_SHA256=9aae9261f3cbbbec396f73ca0173834f0f451e33679ad753f1a80a0dec7eeb0c
EROFS_UTILS_URL=https://git.kernel.org/pub/scm/linux/kernel/git/xiang/erofs-utils.git/snapshot/erofs-utils-1.9.4.tar.gz
EROFS_UTILS_SHA256=7d135aa2550326a5acf20f53c518aea5a8900015ce50700044e40f818c31dd80
OMZ_COMMIT=fb8eb6ccb610ea99351a3c8bb76d147f2571fd02
OMZ_URL=https://github.com/ohmyzsh/ohmyzsh/archive/${OMZ_COMMIT}.tar.gz
OMZ_SHA256=fff1796bac9b0705a68206469704e9af32053dd18b765c300f2c00749d51354f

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

resolve_unkernel_commit() {
    local commit
    if [ -n "$UNKERNEL_COMMIT" ]; then
        if ! [[ "$UNKERNEL_COMMIT" =~ ^[0-9a-f]{40}$ ]]; then
            echo "Invalid UNKERNEL_COMMIT (expected 40-char lowercase hex SHA-1): $UNKERNEL_COMMIT" >&2
            exit 1
        fi
        echo "$UNKERNEL_COMMIT"
        return
    fi
    commit=$(git ls-remote "$UNKERNEL_REPO" "refs/heads/$UNKERNEL_BRANCH" | awk 'NR==1 { print $1 }')
    if ! [[ "$commit" =~ ^[0-9a-f]{40}$ ]]; then
        echo "Failed to resolve refs/heads/$UNKERNEL_BRANCH from $UNKERNEL_REPO" >&2
        exit 1
    fi
    echo "$commit"
}

hash_paths() {
    local dir=$1
    shift
    local p existing=()
    for p in "$@"; do
        [ -e "$dir/$p" ] && existing+=("$p")
    done
    if [ "${#existing[@]}" -eq 0 ]; then
        printf '' | sha256sum | cut -c1-16
        return
    fi
    (
        cd "$dir"
        find "${existing[@]}" -type f ! -path '*/__pycache__/*' ! -name '*.pyc' | LC_ALL=C sort | xargs -r sha256sum
    ) | sha256sum | cut -c1-16
}

compute_unkernel_build_key() {
    {
        printf 'zig=%s\n' "$ZIG_VERSION"
        sed -n '/^build_unkernel()/,/^}/p' "$PWD/scripts/build-engine.sh"
    } | sha256sum | cut -c1-16
}

compute_arch_assets_key() {
    printf 'arch=%s\nerofs=%s\nomz=%s\n' "$ARCH_BOOTSTRAP_SHA256" "$EROFS_UTILS_SHA256" "$OMZ_SHA256" | sha256sum | cut -c1-16
}

compute_arch_image_key() {
    {
        printf 'arch=%s\nerofs=%s\nomz=%s\n' "$ARCH_BOOTSTRAP_SHA256" "$EROFS_UTILS_SHA256" "$OMZ_SHA256"
        sed -n '/^build_arch_erofs()/,/^}/p' "$PWD/scripts/build-engine.sh"
        hash_paths "$PWD" guest
    } | sha256sum | cut -c1-16
}

checkout_unkernel() {
    local target_commit=$1
    local unkernel_dir="$cache/unkernel"
    if [ ! -e "$unkernel_dir/.git" ]; then
        mkdir -p "$unkernel_dir"
        git -C "$unkernel_dir" init -q
        git -C "$unkernel_dir" remote add origin "$UNKERNEL_REPO"
    else
        git -C "$unkernel_dir" remote set-url origin "$UNKERNEL_REPO"
    fi
    if [ "$(git -C "$unkernel_dir" rev-parse HEAD 2>/dev/null || true)" != "$target_commit" ]; then
        if ! git -C "$unkernel_dir" fetch --depth 1 origin "$target_commit" 2>/dev/null; then
            git -C "$unkernel_dir" fetch --depth 1 origin "refs/heads/$UNKERNEL_BRANCH"
        fi
        git -C "$unkernel_dir" checkout -q --force --detach FETCH_HEAD
    fi
    if [ "$(git -C "$unkernel_dir" rev-parse HEAD)" != "$target_commit" ]; then
        echo "Unexpected unkernel HEAD (expected $target_commit from $UNKERNEL_BRANCH)" >&2
        exit 1
    fi
}

extract_kernel_var() {
    sed -n "s/^${2}=//p" "$1/kernel/build.sh" | head -n 1
}

compute_llvm_patches_hash() {
    hash_paths "$1" kernel/patches/llvm
}

compute_llvm_hash() {
    printf '%s\n%s\n' "$(extract_kernel_var "$1" LLVM_COMMIT)" "$(compute_llvm_patches_hash "$1")" | sha256sum | cut -c1-16
}

compute_linux_patches_hash() {
    hash_paths "$1" kernel/patches/linux
}

compute_linux_src_hash() {
    printf '%s\n%s\n' "$(extract_kernel_var "$1" LINUX_BASE)" "$(compute_linux_patches_hash "$1")" | sha256sum | cut -c1-16
}

compute_fake_llvm_hash() {
    hash_paths "$1" kernel/tools/fake-llvm
}

print_keys() {
    local target_commit
    target_commit=$(resolve_unkernel_commit)
    printf 'unkernel_repo=%s\n' "$UNKERNEL_REPO"
    printf 'unkernel_branch=%s\n' "$UNKERNEL_BRANCH"
    printf 'unkernel_commit=%s\n' "$target_commit"
    printf 'zig_version=%s\n' "$ZIG_VERSION"
    printf 'unkernel_build_key=%s\n' "$(compute_unkernel_build_key)"
    printf 'arch_assets_key=%s\n' "$(compute_arch_assets_key)"
    printf 'arch_image_key=%s\n' "$(compute_arch_image_key)"
}

print_unkernel_keys() {
    local unkernel_dir="$cache/unkernel"
    if [ ! -e "$unkernel_dir/.git" ]; then
        echo "unkernel checkout missing at $unkernel_dir (run --checkout-unkernel first)" >&2
        exit 1
    fi
    if ! command -v clang >/dev/null 2>&1; then
        echo "clang is required on PATH to compute unkernel cache keys" >&2
        exit 1
    fi
    local llvm_commit llvm_patches_hash llvm_hash linux_base linux_patches_hash fake_llvm_hash
    local legacy_toolchain_compat=false clang_hash kwemu_hash zig_hash downloads_hash
    llvm_commit=$(extract_kernel_var "$unkernel_dir" LLVM_COMMIT)
    linux_base=$(extract_kernel_var "$unkernel_dir" LINUX_BASE)
    if [ -z "$llvm_commit" ] || [ -z "$linux_base" ]; then
        echo "Failed to extract LLVM_COMMIT or LINUX_BASE from $unkernel_dir/kernel/build.sh" >&2
        exit 1
    fi
    llvm_patches_hash=$(compute_llvm_patches_hash "$unkernel_dir")
    llvm_hash=$(compute_llvm_hash "$unkernel_dir")
    if [ "$llvm_commit" = "ca7933e47d3a3451d81e72ac174dcb5aa28b59d1" ] && [ "$llvm_patches_hash" = "373b1639ab54510d" ]; then
        legacy_toolchain_compat=true
    fi
    linux_patches_hash=$(compute_linux_patches_hash "$unkernel_dir")
    fake_llvm_hash=$(compute_fake_llvm_hash "$unkernel_dir")
    clang_hash=$(clang --version | head -n 1 | sha256sum | cut -c1-16)
    kwemu_hash=$(hash_paths "$unkernel_dir" src include build.zig build.zig.zon kernel/build.sh)
    zig_hash=$(hash_paths "$unkernel_dir" src include build.zig build.zig.zon guest/src gl/bridge/vtest-bridge.c)
    downloads_hash=$(hash_paths "$unkernel_dir" kernel/tools/env.sh kernel/build.sh guest/base/pins.sh)
    printf 'llvm_commit=%s\n' "$llvm_commit"
    printf 'llvm_patches_hash=%s\n' "$llvm_patches_hash"
    printf 'llvm_hash=%s\n' "$llvm_hash"
    printf 'legacy_toolchain_compat=%s\n' "$legacy_toolchain_compat"
    printf 'linux_base=%s\n' "$linux_base"
    printf 'linux_patches_hash=%s\n' "$linux_patches_hash"
    printf 'fake_llvm_hash=%s\n' "$fake_llvm_hash"
    printf 'clang_hash=%s\n' "$clang_hash"
    printf 'kwemu_hash=%s\n' "$kwemu_hash"
    printf 'zig_hash=%s\n' "$zig_hash"
    printf 'downloads_hash=%s\n' "$downloads_hash"
}

build_unkernel() {
    local target_commit build_key
    target_commit=$(resolve_unkernel_commit)
    build_key=$(compute_unkernel_build_key)
    if [ "${UNKERNEL_REBUILD:-0}" != 1 ] && [ -f "$cache/kernel.wasm" ] &&
        [ "$(cat "$cache/kernel.commit" 2>/dev/null || true)" = "$target_commit $build_key" ]; then
        return 0
    fi
    local zig_bin unkernel_dir llvm_hash linux_src_hash fake_llvm_hash
    local prev_llvm_hash prev_linux_hash prev_fake_hash
    zig_bin=$(resolve_zig)
    unkernel_dir="$cache/unkernel"
    checkout_unkernel "$target_commit"

    llvm_hash=$(compute_llvm_hash "$unkernel_dir")
    linux_src_hash=$(compute_linux_src_hash "$unkernel_dir")
    fake_llvm_hash=$(compute_fake_llvm_hash "$unkernel_dir")

    mkdir -p "$unkernel_dir/vendor"
    prev_llvm_hash=$(cat "$unkernel_dir/vendor/.llvm-toolchain-sha256" 2>/dev/null || true)
    if { [ -e "$unkernel_dir/vendor/toolchain/bin/wasm-ld" ] || [ -d "$unkernel_dir/vendor/build/lld22" ] || [ -d "$unkernel_dir/vendor/src/llvm22" ]; } &&
        [ "$prev_llvm_hash" != "$llvm_hash" ]; then
        rm -rf "$unkernel_dir/vendor/src/llvm22" \
            "$unkernel_dir/vendor/build/lld22" \
            "$unkernel_dir/vendor/toolchain/bin"
    fi

    prev_linux_hash=$(cat "$unkernel_dir/vendor/.linux-src-sha256" 2>/dev/null || true)
    if [ -d "$unkernel_dir/vendor/src/linux-wasm-kernel" ] && [ "$prev_linux_hash" != "$linux_src_hash" ]; then
        rm -rf "$unkernel_dir/vendor/src/linux-wasm-kernel" \
            "$unkernel_dir/vendor/build/kernel" \
            "$unkernel_dir/vendor/build/kernel-smp"
    fi

    prev_fake_hash=$(cat "$unkernel_dir/vendor/.fake-llvm-sha256" 2>/dev/null || true)
    if { [ -d "$unkernel_dir/vendor/build/kernel" ] || [ -d "$unkernel_dir/vendor/build/kernel-smp" ]; } &&
        [ "$prev_fake_hash" != "$fake_llvm_hash" ]; then
        rm -rf "$unkernel_dir/vendor/build/kernel" \
            "$unkernel_dir/vendor/build/kernel-smp"
    fi

    echo "$llvm_hash" > "$unkernel_dir/vendor/.llvm-toolchain-sha256"
    echo "$linux_src_hash" > "$unkernel_dir/vendor/.linux-src-sha256"
    echo "$fake_llvm_hash" > "$unkernel_dir/vendor/.fake-llvm-sha256"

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
    printf '%s %s\n' "$target_commit" "$build_key" > "$cache/kernel.commit"
}

has_erofs_codecs() {
    command -v mkfs.erofs >/dev/null 2>&1 &&
        mkfs.erofs --help 2>&1 | grep -q zstd &&
        mkfs.erofs --help 2>&1 | grep -q lzma &&
        command -v fsck.erofs >/dev/null 2>&1
}

ensure_mkfs_erofs() {
    if [ -x "$cache/tools/usr/bin/mkfs.erofs" ]; then
        export PATH="$cache/tools/usr/bin:$PATH"
    fi
    if [ -x "$cache/erofs-bin/mkfs.erofs" ]; then
        export PATH="$cache/erofs-bin:$PATH"
    fi
    if has_erofs_codecs; then
        return 0
    fi
    fetch "$EROFS_UTILS_URL" erofs-utils-1.9.4.tar.gz "$EROFS_UTILS_SHA256"
    local erofs_src
    erofs_src=$(mktemp -d "$cache/erofs-src-XXXXXXXX")
    TMP_CLEANUP+=("$erofs_src")
    tar -xzf "$cache/erofs-utils-1.9.4.tar.gz" -C "$erofs_src"
    (
        cd "$erofs_src/erofs-utils-1.9.4"
        ./autogen.sh
        ./configure --with-libzstd --enable-lzma --disable-fuse --disable-werror
        make -j"$(nproc)"
    )
    mkdir -p "$cache/erofs-bin"
    install -m755 "$erofs_src/erofs-utils-1.9.4/mkfs/mkfs.erofs" "$cache/erofs-bin/mkfs.erofs"
    install -m755 "$erofs_src/erofs-utils-1.9.4/fsck/fsck.erofs" "$cache/erofs-bin/fsck.erofs"
    rm -rf "$erofs_src"
    export PATH="$cache/erofs-bin:$PATH"
    has_erofs_codecs || { echo "mkfs.erofs lacks zstd/lzma support or fsck.erofs is missing" >&2; exit 1; }
}

build_arch_erofs() {
    local image_key
    image_key=$(compute_arch_image_key)
    if [ "${ARCH_REBUILD:-0}" != 1 ] && [ -f "$cache/arch.erofs" ] &&
        [ "$(cat "$cache/arch.erofs.key" 2>/dev/null || true)" = "$image_key" ]; then
        return 0
    fi
    fetch "$ARCH_BOOTSTRAP_URL" arch.tar.zst "$ARCH_BOOTSTRAP_SHA256"
    fetch "$OMZ_URL" oh-my-zsh.tar.gz "$OMZ_SHA256"
    ensure_mkfs_erofs

    local img_build tmpgpg fp
    img_build=$(mktemp -d "$cache/image-XXXXXXXX")
    tmpgpg=$(mktemp -d "/tmp/arch-gpg-XXXXXX")
    TMP_CLEANUP+=("$img_build" "$tmpgpg")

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
    mv "$tmpgpg" "$img_build/gnupg"

    mkdir -p "$cache/pacman-cache"

    if [ "${EUID:-$(id -u)}" -eq 0 ]; then
        unshare --mount --pid --fork --mount-proc bash guest/build-image.sh "$cache" "$img_build"
    else
        local user_name uid_num subuid_line subgid_line subuid_start subuid_len subgid_start subgid_len
        user_name=${USER:-$(id -un)}
        uid_num=$(id -u)
        subuid_line=$(awk -F: -v u="$user_name" -v id="$uid_num" '$1 == u || $1 == id { print; exit }' /etc/subuid 2>/dev/null || true)
        subgid_line=$(awk -F: -v u="$user_name" -v id="$uid_num" '$1 == u || $1 == id { print; exit }' /etc/subgid 2>/dev/null || true)
        if [ -n "$subuid_line" ] && [ -n "$subgid_line" ] &&
            IFS=: read -r _ subuid_start subuid_len <<< "$subuid_line" &&
            IFS=: read -r _ subgid_start subgid_len <<< "$subgid_line" &&
            unshare --user --map-root-user \
                --map-users="1:${subuid_start}:${subuid_len}" \
                --map-groups="1:${subgid_start}:${subgid_len}" \
                --mount --pid --fork --mount-proc true 2>/dev/null; then
            unshare --user --map-root-user \
                --map-users="1:${subuid_start}:${subuid_len}" \
                --map-groups="1:${subgid_start}:${subgid_len}" \
                --mount --pid --fork --mount-proc bash guest/build-image.sh "$cache" "$img_build"
        elif sudo -n true 2>/dev/null; then
            sudo --preserve-env=PATH,ARCH_REPO_DATE,EROFS_ARGS \
                unshare --mount --pid --fork --mount-proc bash guest/build-image.sh "$cache" "$img_build"
            sudo chown -R "$(id -u):$(id -g)" "$img_build/arch.erofs" "$cache/pacman-cache"
        else
            echo "Need root, subuid/subgid user namespace, or passwordless sudo to build Arch rootfs" >&2
            exit 1
        fi
    fi
    mv "$img_build/arch.erofs" "$cache/arch.erofs.part"
    mv "$cache/arch.erofs.part" "$cache/arch.erofs"
    printf '%s\n' "$image_key" > "$cache/arch.erofs.key"
    rm -rf "$img_build"
}

build_kwdata_ext4() {
    local dest_dir=$1
    local mke2fs_bin e2fsck_bin
    mke2fs_bin=$(PATH="$PATH:/usr/sbin:/sbin" command -v mke2fs)
    e2fsck_bin=$(PATH="$PATH:/usr/sbin:/sbin" command -v e2fsck)
    cat > "$dest_dir/kwdata-mke2fs.conf" <<'EOF'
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
    truncate -s 1G "$dest_dir/kwdata.ext4"
    MKE2FS_CONFIG="$dest_dir/kwdata-mke2fs.conf" E2FSPROGS_FAKE_TIME=1767225600 SOURCE_DATE_EPOCH=1767225600 \
        "$mke2fs_bin" -q -F -t ext4 -b 4096 -L kwdata -U 6b776461-7461-4000-8000-000000000001 -m 0 -J size=8 \
        -E "hash_seed=6b776461-7461-4000-8000-000000000002,lazy_itable_init=0,lazy_journal_init=0,root_owner=0:0,orphan_file_size=32K" \
        "$dest_dir/kwdata.ext4"
    E2FSPROGS_FAKE_TIME=1767225600 "$e2fsck_bin" -fn "$dest_dir/kwdata.ext4" >/dev/null
}

case "${1:-}" in
--print-keys)
    print_keys
    exit 0
    ;;
--checkout-unkernel)
    checkout_unkernel "$(resolve_unkernel_commit)"
    exit 0
    ;;
--print-unkernel-keys)
    print_unkernel_keys
    exit 0
    ;;
"")
    ;;
*)
    echo "Usage: $0 [--print-keys | --checkout-unkernel | --print-unkernel-keys]" >&2
    exit 2
    ;;
esac

build_unkernel
build_arch_erofs

data_build=$(mktemp -d "$cache/kwdata-XXXXXXXX")
TMP_CLEANUP+=("$data_build")
build_kwdata_ext4 "$data_build"

install -m644 "$cache/kernel.wasm" "$out/unkernel.wasm"
install -m644 "$cache/arch.erofs" "$out/arch.erofs"
node scripts/manifest.mjs "$data_build/kwdata.ext4"
rm -rf "$data_build"
