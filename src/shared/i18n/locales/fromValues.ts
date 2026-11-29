import { enCopy } from './en';
import type { MessageKey, Messages } from '../types';

const messageKeys = Object.keys(enCopy) as MessageKey[];

export function fromLocaleValues<
  const Values extends readonly string[] & { readonly length: 125 },
>(values: Values): Messages {
  if (values.length !== messageKeys.length) {
    throw new Error(
      'Locale has ' +
        values.length +
        ' messages; expected ' +
        messageKeys.length +
        '.',
    );
  }

  return Object.fromEntries(
    messageKeys.map((key, index) => [key, values[index]]),
  ) as Messages;
}
