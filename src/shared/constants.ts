export const RUNTIME_CACHE_NAME = 'arch-runtime-v2';
export const SHELL_CACHE_PREFIX = 'arch-shell-';
export const RUNTIME_ASSETS_DIR = 'arch-runtime-assets';
export const DISKS_DIR = 'arch-native-disks';
export const DISK_LOCK_PREFIX = 'arch-disk:';
export const DEFAULT_WISP_PROXY = 'wss://relay.jeremytw.qzz.io';

export const REQUIRED_RUNTIME_FILES = [
  'unkernel.wasm',
  'arch.erofs',
  'data.kwsparse.gz',
] as const;

export type RuntimeAssetName = (typeof REQUIRED_RUNTIME_FILES)[number];

export const STORAGE_KEYS = {
  cpus: 'arch-cpus',
  fontSize: 'arch-font-size',
  language: 'arch-language',
  memory: 'arch-memory',
  swReloaded: 'arch-sw-reloaded',
  wisp: 'arch-wisp',
} as const;
