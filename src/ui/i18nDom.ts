import { getLocale, isMessageKey, t } from '../shared/i18n';

function applyTextTranslations(root: ParentNode): void {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    if (key && isMessageKey(key)) {
      el.textContent = t(key);
    }
  }
}

function applyAttributeTranslations(
  root: ParentNode,
  dataAttr: string,
  targetAttr: string,
): void {
  for (const el of root.querySelectorAll(`[${dataAttr}]`)) {
    const key = el.getAttribute(dataAttr);
    if (key && isMessageKey(key)) {
      el.setAttribute(targetAttr, t(key));
    }
  }
}

export function applyTranslations(root: ParentNode = document): void {
  document.documentElement.lang = getLocale();
  document.documentElement.dir = getLocale() === 'ar' ? 'rtl' : 'ltr';
  applyTextTranslations(root);
  applyAttributeTranslations(root, 'data-i18n-title', 'title');
  applyAttributeTranslations(root, 'data-i18n-aria-label', 'aria-label');
  applyAttributeTranslations(root, 'data-i18n-placeholder', 'placeholder');
}
