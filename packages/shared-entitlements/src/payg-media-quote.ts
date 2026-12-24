import type { PaygMediaQuote } from './payg-meter.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Reads auth-service's media-quote answer strictly. Anything that is not exactly one verdict per asked
 * item, with safe whole micro-dollar amounts, is refused (null): a malformed price must never be read as free.
 */
export function readMediaQuote(raw: unknown, expectedItems: number): PaygMediaQuote | null {
  if (!isRecord(raw) || !Array.isArray(raw['items']) || raw['items'].length !== expectedItems) {
    return null;
  }
  const items: PaygMediaQuote['items'] = [];
  for (const entry of raw['items'] as unknown[]) {
    if (!isRecord(entry)) {
      return null;
    }
    if (entry['status'] === 'UNPRICED') {
      items.push({ status: 'UNPRICED' });
      continue;
    }
    const charge = entry['chargeMicroUsd'];
    if (
      entry['status'] !== 'PRICED' ||
      typeof charge !== 'number' ||
      !Number.isSafeInteger(charge) ||
      charge < 0
    ) {
      return null;
    }
    items.push({ status: 'PRICED', chargeMicroUsd: charge });
  }
  const total = raw['totalMicroUsd'];
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) {
    return null;
  }
  return {
    items,
    totalMicroUsd: total,
    allPriced: items.every((item) => item.status === 'PRICED'),
  };
}
