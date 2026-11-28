#!/usr/bin/env bash
set -euo pipefail
printf 'arch-browser\n' > /etc/hostname
printf 'en_US.UTF-8 UTF-8\n' > /etc/locale.gen
locale-gen
printf 'LANG=en_US.UTF-8\n' > /etc/locale.conf
ln -sf /usr/share/zoneinfo/UTC /etc/localtime
useradd -m -G wheel -s /bin/bash arch
passwd -l root
printf 'arch ALL=(ALL:ALL) NOPASSWD: ALL\n' > /etc/sudoers.d/arch
chmod 440 /etc/sudoers.d/arch
mkdir -p /etc/systemd/system/serial-getty@ttyS0.service.d
printf '[Service]\nExecStart=\nExecStart=-/sbin/agetty --autologin arch --noclear %%I 115200 $TERM\n' > /etc/systemd/system/serial-getty@ttyS0.service.d/autologin.conf
systemctl enable serial-getty@ttyS0.service dhcpcd.service
systemctl set-default multi-user.target
# Avoid waiting for unavailable physical hardware inside the emulated machine.
systemctl mask systemd-firstboot.service systemd-hwdb-update.service
printf '/dev/vda / ext4 defaults 0 1\n' > /etc/fstab
printf 'Welcome to Arch Linux x86-64.\nAll computation and disk data stay in this browser.\nUser: arch; sudo is available without a password.\nAUR: git clone https://aur.archlinux.org/PACKAGE.git; cd PACKAGE; makepkg -si\nShut down with: sudo systemctl poweroff\n' > /etc/motd
cat > /etc/systemd/system/arch-resize.service <<'UNIT'
[Unit]
Description=Grow local browser disk filesystem
After=systemd-remount-fs.service
Before=multi-user.target
[Service]
Type=oneshot
ExecStart=/usr/bin/resize2fs /dev/vda
[Install]
WantedBy=multi-user.target
UNIT
systemctl enable arch-resize.service
rm -f /etc/machine-id
: > /etc/machine-id
rm -rf /var/cache/pacman/pkg/* /var/log/*
