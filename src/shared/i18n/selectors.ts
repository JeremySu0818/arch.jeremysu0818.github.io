import { localeCopies } from './locales';
import type { SupportedLanguage } from './language';
import type { MessageKey } from './types';

let currentLocale: SupportedLanguage = 'en';

export function setLocale(locale: SupportedLanguage): void {
  currentLocale = locale;
}

export function getLocale(): SupportedLanguage {
  return currentLocale;
}

export function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(localeCopies.en, key);
}

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const template = localeCopies[currentLocale][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name)
      ? String(params[name])
      : match,
  );
}
