/* SPDX-License-Identifier: GPL-2.0-or-later
 * OPFS protocol driver. All disk I/O runs on QEMU's main pthread, never the UI.
 * There is no in-memory disk copy or server storage.
 */
#include "qemu/osdep.h"
#include "qapi/error.h"
#include "qapi/qmp/qdict.h"
#include "qemu/module.h"
#include "block/block-io.h"
#include "block/block_int.h"
#include <emscripten.h>

typedef struct { int id; int64_t length; } OPFSState;
EM_ASYNC_JS(int, disk_open, (const char *name), {
    try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('arch-disks', {create:true});
        const file = await dir.getFileHandle(UTF8ToString(name));
        const handle = await file.createSyncAccessHandle();
        globalThis.archHandles ??= new Map();
        const id = (globalThis.archNextId = (globalThis.archNextId || 0) + 1);
        archHandles.set(id, handle);
        return id;
    } catch (e) { console.error('OPFS open', e); return -1; }
});
EM_JS(double, disk_size, (int id), { return archHandles.get(id).getSize(); });
EM_JS(int, disk_io, (int id, double off, int ptr, int len, int writing), {
    try {
        const h = archHandles.get(id);
        // Avoid passing shared Wasm memory to browser APIs with differing AllowShared support.
        const data = new Uint8Array(len);
        if (writing) data.set(HEAPU8.subarray(ptr, ptr + len));
        const count = writing ? h.write(data, {at:off}) : h.read(data, {at:off});
        if (!writing) HEAPU8.set(data, ptr);
        return count === len ? 0 : -5;
    } catch(e) { console.error('OPFS I/O', e); return -5; }
});
EM_JS(int, disk_flush, (int id), {
    try { archHandles.get(id).flush(); return 0; }
    catch(e) { console.error('OPFS flush', e); return -5; }
});
EM_JS(void, disk_close, (int id), {
    const h = archHandles.get(id);
    if (h) { try { h.flush(); } finally { h.close(); archHandles.delete(id); } }
});
static void opfs_parse(const char *filename, QDict *options, Error **errp)
{
    if (!g_str_has_prefix(filename, "opfs:")) { error_setg(errp, "Expected opfs:filename"); return; }
    const char *name = filename + 5;
    if (!*name || strspn(name, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.") != strlen(name)) {
        error_setg(errp, "Invalid OPFS disk name"); return;
    }
    qdict_put_str(options, "filename", name);
}
static int opfs_open(BlockDriverState *bs, QDict *options, int flags, Error **errp)
{
    OPFSState *s = bs->opaque;
    const char *name = qdict_get_try_str(options, "filename");
    if (!name) { error_setg(errp, "OPFS disk filename is required"); return -EINVAL; }
    s->id = disk_open(name);
    qdict_del(options, "filename");
    if (s->id < 0) { error_setg(errp, "Cannot exclusively open OPFS disk"); return -EIO; }
    s->length = disk_size(s->id);
    bs->supported_write_flags = BDRV_REQ_FUA;
    return 0;
}
static int64_t coroutine_fn opfs_length(BlockDriverState *bs) { return ((OPFSState *)bs->opaque)->length; }
static int coroutine_fn opfs_flush(BlockDriverState *bs) { return disk_flush(((OPFSState *)bs->opaque)->id); }
static int coroutine_fn opfs_io(BlockDriverState *bs, int64_t off, int64_t bytes,
                               QEMUIOVector *qiov, BdrvRequestFlags flags, bool writing)
{
    OPFSState *s = bs->opaque;
    if (off < 0 || bytes < 0 || off > s->length || bytes > s->length - off) return -EIO;
    for (int i = 0; i < qiov->niov && bytes; i++) {
        size_t n = MIN((uint64_t)bytes, qiov->iov[i].iov_len);
        int ret = disk_io(s->id, off, (uintptr_t)qiov->iov[i].iov_base, n, writing);
        if (ret < 0) return ret;
        off += n; bytes -= n;
    }
    if (bytes) return -EIO;
    return writing && (flags & BDRV_REQ_FUA) ? disk_flush(s->id) : 0;
}
static int coroutine_fn opfs_read(BlockDriverState *bs, int64_t off, int64_t bytes, QEMUIOVector *q, BdrvRequestFlags f) { return opfs_io(bs, off, bytes, q, f, false); }
static int coroutine_fn opfs_write(BlockDriverState *bs, int64_t off, int64_t bytes, QEMUIOVector *q, BdrvRequestFlags f) { return opfs_io(bs, off, bytes, q, f, true); }
static void opfs_close(BlockDriverState *bs) { disk_close(((OPFSState *)bs->opaque)->id); }
static BlockDriver opfs_driver = {
    .format_name = "opfs", .protocol_name = "opfs", .instance_size = sizeof(OPFSState),
    .bdrv_needs_filename = true,
    .bdrv_file_open = opfs_open, .bdrv_parse_filename = opfs_parse,
    .bdrv_co_getlength = opfs_length, .bdrv_co_preadv = opfs_read,
    .bdrv_co_pwritev = opfs_write, .bdrv_co_flush_to_disk = opfs_flush, .bdrv_close = opfs_close,
};
static void opfs_init(void) { bdrv_register(&opfs_driver); }
block_init(opfs_init);
