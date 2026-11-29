import { enCopy } from './en';
import { jaCopy } from './ja';
import { zhHansCopy } from './zh-Hans';
import { zhHantCopy } from './zh-Hant';
import type { SupportedLanguage } from '../language';
import type { Messages } from '../types';

export const localeCopies: Record<SupportedLanguage, Messages> = {
  en: enCopy,
  ja: jaCopy,
  'zh-Hans': zhHansCopy,
  'zh-Hant': zhHantCopy,
};
