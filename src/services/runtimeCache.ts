import { createSHA256 } from 'hash-wasm';
import {
  RUNTIME_ASSETS_DIR,
  RUNTIME_CACHE_NAME,
  type RuntimeAssetName,
} from '../shared/constants';
import { isQuotaExceededError } from '../shared/errors';
import { t } from '../shared/i18n';
import {
  parseRuntimeManifest,
  type RuntimeManifest,
  type RuntimeManifestFile,
} from '../shared/manifest';
import { type RuntimeAssetHandles } from '../shared/protocol';

export async function loadManifest(): Promise<RuntimeManifest> {
  const response = await fetch('./runtime/manifest.json');
  if (!response.ok) {
    throw new Error(
      t('runtime.manifestLoadFailed', { status: String(response.status) }),
    );
  }
  return parseRuntimeManifest(await response.json());
}

async function verifiedStream(
  entry: RuntimeManifestFile,
  progress: (message: string) => void,
): Promise<ReadableStream<Uint8Array>> {
  progress(t('runtime.downloading', { name: entry.name }));
  const response = await fetch(`./runtime/${entry.name}`, {
    cache: 'no-cache',
  });
  if (!response.ok) {
    throw new Error(
      t('runtime.downloadFailed', {
        name: entry.name,
        status: String(response.status),
      }),
    );
  }
  if (!response.body) {
    throw new Error(t('runtime.noResponseStream', { name: entry.name }));
  }
  const hash = await createSHA256();
  hash.init();
  let bytes = 0;
  let reported = -1;
  return response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > entry.bytes) {
          throw new Error(
            t('runtime.exceedsManifestSize', { name: entry.name }),
          );
        }
        hash.update(chunk);
        const percent = Math.floor((100 * bytes) / entry.bytes);
        if (percent !== reported) {
          progress(
            t('runtime.downloadProgress', {
              name: entry.name,
              percent: String(percent),
            }),
          );
        }
        reported = percent;
        controller.enqueue(chunk);
      },
      flush() {
        if (bytes !== entry.bytes || hash.digest('hex') !== entry.sha256) {
          throw new Error(t('runtime.integrityFailed', { name: entry.name }));
        }
      },
    }),
  );
}

export async function cacheRuntime(
  manifest: RuntimeManifest,
  progress: (message: string) => void,
): Promise<RuntimeAssetHandles<FileSystemFileHandle>> {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(RUNTIME_ASSETS_DIR, {
      create: true,
    });
    const handles: Partial<Record<RuntimeAssetName, FileSystemFileHandle>> = {};
    for (const entry of manifest.files) {
      const key = `${entry.sha256}-${entry.name}`;
      progress(t('runtime.preparing', { name: entry.name }));
      handles[entry.name] = await navigator.locks.request(key, async () => {
        const handle = await dir.getFileHandle(key, { create: true });
        if ((await handle.getFile()).size !== entry.bytes) {
          const stream = await verifiedStream(entry, progress);
          await stream.pipeTo(await handle.createWritable());
        }
        return handle;
      });
    }
    const cache = await caches.open(RUNTIME_CACHE_NAME);
    await cache.put(
      new URL('./runtime/manifest.json', location.href),
      new Response(JSON.stringify(manifest), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    return handles as RuntimeAssetHandles<FileSystemFileHandle>;
  } catch (error) {
    if (isQuotaExceededError(error)) {
      throw new Error(t('error.insufficientQuota'), { cause: error });
    }
    throw error;
  }
}
