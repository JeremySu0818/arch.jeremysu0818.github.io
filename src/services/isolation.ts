import { STORAGE_KEYS } from '../shared/constants';

export async function ensureIsolatedEnvironment(
  onStatus: (message: string) => void,
): Promise<boolean> {
  if (
    !isSecureContext ||
    typeof navigator.storage.getDirectory !== 'function' ||
    typeof navigator.locks.request !== 'function' ||
    typeof WebAssembly !== 'object'
  ) {
    throw new Error('此環境需要 HTTPS、WebAssembly、Web Locks 與 OPFS 支援。');
  }
  if (!('serviceWorker' in navigator)) {
    throw new Error('瀏覽器未提供 Service Worker，無法建立離線與隔離環境。');
  }

  const registration = await navigator.serviceWorker.register('./sw.js', {
    scope: './',
  });
  await navigator.serviceWorker.ready;

  if (!navigator.serviceWorker.controller) {
    if (
      registration.active &&
      !sessionStorage.getItem(STORAGE_KEYS.swReloaded)
    ) {
      sessionStorage.setItem(STORAGE_KEYS.swReloaded, '1');
      onStatus('正在啟用本機隔離環境…');
      location.reload();
      return false;
    }
    if (!registration.active) {
      onStatus('正在啟用本機隔離環境…');
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      location.reload();
      return false;
    }
  }

  sessionStorage.removeItem(STORAGE_KEYS.swReloaded);
  if (!crossOriginIsolated) {
    throw new Error(
      '跨來源隔離尚未啟用，無法配置 SharedArrayBuffer。請關閉同網域舊分頁後重新開啟。',
    );
  }
  if (
    typeof WebAssembly.Suspending !== 'function' ||
    typeof WebAssembly.promising !== 'function'
  ) {
    throw new Error('此瀏覽器缺少 WebAssembly JSPI，無法啟動核心。');
  }
  return true;
}
