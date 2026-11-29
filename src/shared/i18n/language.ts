const SUPPORTED_LANGUAGES = ['en', 'ja', 'zh-Hans', 'zh-Hant'] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];
export type LanguageSetting = 'auto' | SupportedLanguage;

function isSupportedLanguage(value: string): value is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export function isLanguageSetting(value: string): value is LanguageSetting {
  return value === 'auto' || isSupportedLanguage(value);
}

function matchLanguageTag(tag: string): SupportedLanguage | null {
  const normalized = tag.trim().toLowerCase();
  if (!normalized) return null;
  const exact = SUPPORTED_LANGUAGES.find(
    (lang) => lang.toLowerCase() === normalized,
  );
  if (exact) return exact;

  const base = normalized.split('-')[0];
  if (base === 'zh') {
    if (
      normalized.includes('-cn') ||
      normalized.includes('-sg') ||
      normalized.includes('-my') ||
      normalized.includes('-hans')
    ) {
      return 'zh-Hans';
    }
    return 'zh-Hant';
  }
  return isSupportedLanguage(base) ? base : null;
}

export function resolveLocale(
  setting: LanguageSetting,
  languages: readonly string[],
): SupportedLanguage {
  if (setting !== 'auto') return setting;
  for (const tag of languages) {
    const matched = matchLanguageTag(tag);
    if (matched) return matched;
  }
  return 'en';
}
