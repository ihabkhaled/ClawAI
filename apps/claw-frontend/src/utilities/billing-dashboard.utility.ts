import { isolateBidiAmount } from '@/utilities/bidi-amount.utility';

/**
 * A provider cost as money in the app language, to the last micro-USD. The exact decimal
 * string goes to `Intl` as it is, so no float ever decides what the number is.
 */
export function formatMicroUsd(value: string, locale: string): string {
  const amount = BigInt(value);
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const whole = absolute / 1_000_000n;
  const fraction = (absolute % 1_000_000n).toString().padStart(6, '0');
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
  const decimal = `${negative ? '-' : ''}${whole.toString()}.${fraction}`;
  return isolateBidiAmount(formatter.format(decimal as Intl.StringNumericLiteral));
}

export function formatBasisPoints(value: number): string {
  if (!Number.isSafeInteger(value)) {
    return '0.00%';
  }
  const whole = Math.trunc(value / 100);
  const fraction = Math.abs(value % 100)
    .toString()
    .padStart(2, '0');
  return `${String(whole)}.${fraction}%`;
}
