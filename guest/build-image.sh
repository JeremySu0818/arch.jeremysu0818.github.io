#!/usr/bin/env bash
set -euo pipefail
umask 022
cache=$1
work=$2
root=$work/root
mkdir -p "$root"/{etc,dev,proc,sys,data,tmp,run,usr/local/sbin,usr/lib}
chmod 1777 "$root/tmp"
tar --zstd --numeric-owner -xpf "$cache/arch.tar.zst" --strip-components=1 -C "$root"
install -m755 guest/kw-init "$root/usr/local/sbin/"
echo arch > "$root/usr/lib/kw-distro"
image_id=arch-$(sha256sum "$cache/arch.tar.zst" guest/kw-init guest/build-image.sh | cut -d ' ' -f1 | sha256sum | cut -c1-32)
echo "$image_id" > "$root/usr/lib/kw-image"
echo arch-browser > "$root/etc/hostname"
cat > "$root/etc/pacman.d/mirrorlist" <<'EOF'
Server = https://fastly.mirror.pkgbuild.com/$repo/os/$arch
Server = https://geo.mirror.pkgbuild.com/$repo/os/$arch
EOF
python3 - "$root/etc/pacman.conf" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, 'r', encoding='utf-8').read()
text = re.sub(r'^DownloadUser\s*=.*$', '#DownloadUser = alpm', text, flags=re.M)
text = re.sub(r'^#\s*CheckSpace\b.*$', 'CheckSpace', text, flags=re.M)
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
mkfs.erofs -T 0 -zzstd,level=6 -C131072 -L kwroot "$work/arch.erofs" "$root" > /dev/null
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
