FROM archlinux:base AS guest
RUN pacman -Syu --noconfirm --needed base linux linux-firmware-whence base-devel git sudo ca-certificates curl nano less e2fsprogs mkinitcpio dhcpcd && pacman -Scc --noconfirm
COPY guest/configure.sh /configure.sh
RUN bash /configure.sh
RUN mkdir /out && kver=$(basename /usr/lib/modules/*) && cp /usr/lib/modules/$kver/vmlinuz /out/bzImage && printf 'MODULES=(virtio_pci virtio_blk ext4)\nBINARIES=()\nFILES=()\nHOOKS=(base udev modconf block filesystems)\nCOMPRESSION="gzip"\n' > /etc/mkinitcpio.conf && mkinitcpio -k "$kver" -g /out/initramfs.img
RUN mkdir -p /rootfs && tar --exclude=./proc --exclude=./sys --exclude=./dev --exclude=./run --exclude=./out --exclude=./rootfs -C / -cf - . | tar -C /rootfs -xf - && mkdir -p /rootfs/{proc,sys,dev,run} && truncate -s 4G /out/arch.raw && mkfs.ext4 -F -d /rootfs -L arch-browser -O ^metadata_csum_seed /out/arch.raw && gzip -1 /out/arch.raw
FROM scratch
COPY --from=guest /out/ /
