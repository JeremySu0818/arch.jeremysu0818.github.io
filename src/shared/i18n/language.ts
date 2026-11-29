export const SUPPORTED_LANGUAGES = [
  'ar',
  'cs',
  'de',
  'en',
  'es',
  'fr',
  'hi',
  'hu',
  'id',
  'it',
  'ja',
  'ko',
  'nl',
  'pl',
  'pt-br',
  'ru',
  'tr',
  'vi',
  'zh-Hans',
  'zh-Hant',
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const LEGACY_LANGUAGES: Record<string, SupportedLanguage> = {
  'zh-cn': 'zh-Hans',
  'zh-tw': 'zh-Hant',
};

export function isSupportedLanguage(value: string): value is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

function resolveSavedLanguage(value: string): SupportedLanguage | null {
  const normalized = value.trim().toLowerCase();
  const exact = SUPPORTED_LANGUAGES.find(
    (lang) => lang.toLowerCase() === normalized,
  );
  if (exact) return exact;
  return LEGACY_LANGUAGES[normalized] ?? null;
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
  if (base === 'pt') return 'pt-br';
  return isSupportedLanguage(base) ? base : null;
}

export function getBrowserLanguage(
  saved: string | null,
  languages: readonly string[],
): SupportedLanguage {
  if (saved) {
    const resolved = resolveSavedLanguage(saved);
    if (resolved) return resolved;
  }

  for (const tag of languages) {
    const matched = matchLanguageTag(tag);
    if (matched) return matched;
  }

  return 'en';
}
