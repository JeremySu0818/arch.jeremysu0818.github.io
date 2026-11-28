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
fetch https://github.com/pithings/unkernel/releases/download/v0.2.0-261127-3b71fa5/unkernel.wasm kernel.wasm a392c07118118e1ba608197a76be87281f9e8ca3e4d5c9a691c787787b02147d
fetch https://archive.archlinux.org/iso/2026.11.01/archlinux-bootstrap-2026.11.01-x86_64.tar.zst arch.tar.zst 655bc99849b80859173fa39338a6c910185e952173f6a1a61526cfa34ab8339c
fetch https://deb.debian.org/debian/pool/main/q/qemu/qemu-user_10.0.13+ds-0+deb13u1_arm64.deb qemu.deb c73711af02b97cd5e2667e735d9c06890c57165517110ca4e646c95a7083158d
fetch https://dl-cdn.alpinelinux.org/alpine/v3.24/main/aarch64/busybox-static-1.37.0-r31.apk busybox.apk 965777e06b94bf11981d5f4ecdfcd577879f4b0dda544294d1dd3f72b217bc75

has_zstd_erofs() {
    command -v mkfs.erofs >/dev/null 2>&1 && mkfs.erofs --help 2>&1 | grep -q zstd
}

if [ -x "$cache/tools/usr/bin/mkfs.erofs" ]; then
    export PATH="$cache/tools/usr/bin:$PATH"
fi
if [ -x "$cache/erofs-bin/mkfs.erofs" ]; then
    export PATH="$cache/erofs-bin:$PATH"
fi
if ! has_zstd_erofs; then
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
    has_zstd_erofs || { echo "mkfs.erofs lacks zstd support" >&2; exit 1; }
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
