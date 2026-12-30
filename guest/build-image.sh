#!/usr/bin/env bash
set -euo pipefail
umask 022
cache=$1
work=$2
root=$work/root
ARCH_REPO_DATE="${ARCH_REPO_DATE:-2026/12/03}"
PACKAGES=(
    base base-devel bash-completion zsh ca-certificates curl wget nano less
    fastfetch git openssh rsync unzip zip jq python python-pip uv
    gcc binutils make pkgconf cmake ninja gdb strace nodejs npm
    tmux ripgrep fd tree htop lsof shellcheck
)

unmount_chroot() {
    local m
    for m in \
        "$root/.pkgcache" \
        "$root/run" \
        "$root/tmp" \
        "$root/proc" \
        "$root/dev/tty" \
        "$root/dev/urandom" \
        "$root/dev/random" \
        "$root/dev/full" \
        "$root/dev/zero" \
        "$root/dev/null" \
        "$root"
    do
        umount "$m" 2>/dev/null || umount -l "$m" 2>/dev/null || true
    done
}

cleanup() {
    unmount_chroot
    if ! grep -qs " $root/.pkgcache " /proc/mounts; then
        rm -rf "$root"
    fi
}
trap cleanup EXIT

mkdir -p "$root"/{etc,dev,proc,sys,data,tmp,run,usr/local/sbin,usr/lib,.pkgcache}
chmod 1777 "$root/tmp"
tar --zstd --numeric-owner -xpf "$cache/arch.tar.zst" --strip-components=1 -C "$root"

python3 - "$root/etc/pacman.conf" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, 'r', encoding='utf-8').read()
text = re.sub(r'^DownloadUser\s*=.*$', '#DownloadUser = alpm', text, flags=re.M)
text = re.sub(r'^CheckSpace\b.*$', '#CheckSpace', text, flags=re.M)
text = re.sub(r'^ParallelDownloads\s*=.*$', 'ParallelDownloads = 4', text, flags=re.M)
if 'DisableSandbox' not in text:
    text = text.replace('[options]\n', '[options]\nDisableSandbox\n', 1)
if 'DisableDownloadTimeout' not in text:
    text = text.replace('[options]\n', '[options]\nDisableDownloadTimeout\n', 1)
open(path, 'w', encoding='utf-8').write(text)
PY

if [ -d "$work/gnupg" ]; then
    rm -rf "$root/etc/pacman.d/gnupg"
    cp -a "$work/gnupg" "$root/etc/pacman.d/gnupg"
    chown -R 0:0 "$root/etc/pacman.d/gnupg"
    chmod 755 "$root/etc/pacman.d/gnupg"
    for f in pubring.gpg trustdb.gpg gpg.conf gpg-agent.conf; do
        [ -f "$root/etc/pacman.d/gnupg/$f" ] && chmod 644 "$root/etc/pacman.d/gnupg/$f"
    done
    [ -f "$root/etc/pacman.d/gnupg/secring.gpg" ] && chmod 600 "$root/etc/pacman.d/gnupg/secring.gpg"
    [ -d "$root/etc/pacman.d/gnupg/private-keys-v1.d" ] && chmod 700 "$root/etc/pacman.d/gnupg/private-keys-v1.d"
fi

cat > "$root/etc/resolv.conf" <<'EOF'
nameserver 1.1.1.1
nameserver 8.8.8.8
EOF

cat > "$root/etc/pacman.d/mirrorlist" <<EOF
Server = https://archive.archlinux.org/repos/${ARCH_REPO_DATE}/\$repo/os/\$arch
EOF

mount --bind "$root" "$root"
for devnode in null zero full random urandom tty; do
    touch "$root/dev/$devnode"
    mount --bind "/dev/$devnode" "$root/dev/$devnode"
done
ln -sfn /proc/self/fd "$root/dev/fd"
ln -sfn /proc/self/fd/0 "$root/dev/stdin"
ln -sfn /proc/self/fd/1 "$root/dev/stdout"
ln -sfn /proc/self/fd/2 "$root/dev/stderr"

mount --bind /proc "$root/proc"
mount -t tmpfs tmpfs "$root/tmp"
mount -t tmpfs tmpfs "$root/run"
mount --bind "$cache/pacman-cache" "$root/.pkgcache"

chroot "$root" /usr/bin/env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 \
    /usr/bin/pacman --cachedir /.pkgcache -Sy --noconfirm archlinux-keyring
chroot "$root" /usr/bin/env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 \
    /usr/bin/pacman --cachedir /.pkgcache -Syu --noconfirm --needed "${PACKAGES[@]}"
chroot "$root" /usr/bin/usermod -s /usr/bin/zsh root
chroot "$root" /usr/bin/ldconfig
chroot "$root" /usr/bin/pacman -Q "${PACKAGES[@]}" >/dev/null

unmount_chroot
rmdir "$root/.pkgcache" 2>/dev/null || true

rm -rf "$root/root/.oh-my-zsh"
mkdir -p "$root/root/.oh-my-zsh"
tar -xzf "$cache/oh-my-zsh.tar.gz" --no-same-owner --strip-components=1 -C "$root/root/.oh-my-zsh"
chown -R 0:0 "$root/root/.oh-my-zsh"
chmod -R go-w "$root/root/.oh-my-zsh"
python3 - "$root/root/.oh-my-zsh/templates/zshrc.zsh-template" "$root/root/.zshrc" <<'PY'
import sys
src, dst = sys.argv[1], sys.argv[2]
text = open(src, 'r', encoding='utf-8').read()
old = "# zstyle ':omz:update' mode disabled"
new = "zstyle ':omz:update' mode disabled"
if old not in text:
    raise ValueError(f"Expected line not found in {src}: {old}")
text = text.replace(old, new, 1)
open(dst, 'w', encoding='utf-8').write(text)
PY
chown 0:0 "$root/root/.zshrc"
chmod 644 "$root/root/.zshrc"

python3 - "$root/etc/pacman.conf" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, 'r', encoding='utf-8').read()
text = re.sub(r'^#\s*CheckSpace\b.*$', 'CheckSpace', text, flags=re.M)
open(path, 'w', encoding='utf-8').write(text)
PY

cat > "$root/etc/pacman.d/mirrorlist" <<'EOF'
Server = https://fastly.mirror.pkgbuild.com/$repo/os/$arch
Server = https://geo.mirror.pkgbuild.com/$repo/os/$arch
EOF

install -m755 guest/kw-init "$root/usr/local/sbin/"
echo arch > "$root/usr/lib/kw-distro"
image_id=arch-$({ sha256sum "$cache/arch.tar.zst" "$cache/oh-my-zsh.tar.gz" guest/kw-init guest/build-image.sh; printf '%s\n%s\n' "$ARCH_REPO_DATE" "${PACKAGES[*]}"; } | sha256sum | cut -c1-32)
echo "$image_id" > "$root/usr/lib/kw-image"
echo arch-browser > "$root/etc/hostname"
cat > "$root/etc/resolv.conf" <<'EOF'
nameserver 1.1.1.1
nameserver 8.8.8.8
EOF

rm -rf \
    "$root"/var/cache/pacman/pkg/* \
    "$root"/var/lib/pacman/sync/* \
    "$root"/var/log/* \
    "$root"/var/tmp/* \
    "$root"/tmp/*

rootfs_kb=$(du -sk "$root" | cut -f1)
echo "Lossless rootfs size: $((rootfs_kb / 1024)) MiB" >&2

mkfs.erofs -T 0 --workers="$(nproc)" -zlzma,level=109,dictsize=4194304 -C1048576 -Eall-fragments -L kwroot "$work/arch.erofs" "$root" > /dev/null
fsck.erofs --extract "$work/arch.erofs" > /dev/null
python3 - "$work/arch.erofs" "$image_id" <<'PY'
import os, struct, sys
with open(sys.argv[1], "r+b") as image:
    if any(image.read(1024)):
        raise ValueError("EROFS system area is occupied")
    image.seek(0)
    image.write(struct.pack("<8sIIQQ32s64s", b"KWDISTRO", 1, 128,
                            os.fstat(image.fileno()).st_size, 0, b"arch",
                            sys.argv[2].encode()))
PY
