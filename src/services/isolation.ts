import { STORAGE_KEYS } from '../shared/constants';
import { t } from '../shared/i18n';

export async function ensureIsolatedEnvironment(
  onStatus: (message: string) => void,
): Promise<boolean> {
  if (
    !isSecureContext ||
    typeof navigator.storage.getDirectory !== 'function' ||
    typeof navigator.locks.request !== 'function' ||
    typeof WebAssembly !== 'object'
  ) {
    throw new Error(t('isolation.unsupportedEnv'));
  }
  if (!('serviceWorker' in navigator)) {
    throw new Error(t('isolation.noServiceWorker'));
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
      onStatus(t('isolation.enabling'));
      location.reload();
      return false;
    }
    if (!registration.active) {
      onStatus(t('isolation.enabling'));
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
    throw new Error(t('isolation.notIsolated'));
  }
  if (
    typeof WebAssembly.Suspending !== 'function' ||
    typeof WebAssembly.promising !== 'function'
  ) {
    throw new Error(t('isolation.noJspi'));
  }
  return true;
}
