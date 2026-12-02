import { enCopy } from './en';
import type { MessageKey, Messages } from '../types';

const messageKeys = Object.keys(enCopy) as MessageKey[];

export function fromLocaleValues<
  const Values extends readonly string[],
>(
  values: Values & { readonly length: Values['length'] & 145 },
): Messages {
  if (values.length !== messageKeys.length) {
    throw new Error(
      JSON.stringify({
        message: 'Locale message count mismatch',
        actual: values.length,
        expected: messageKeys.length,
      }),
    );
  }

  return Object.fromEntries(
    messageKeys.map((key, index) => [key, values[index]]),
  ) as Messages;
}
