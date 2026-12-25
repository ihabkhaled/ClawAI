import { getAuthServiceOrigin } from '@/lib/pricing/public-pricing-api';
import type { CreditNotice } from '@/types/credit-notice.types';
import { parseCreditNotice } from '@/utilities/credit-notice.utility';

// invariant(security): how long one public page render may be held by a slow auth service; it cannot be a setting read from that service.
const NOTICE_FETCH_TIMEOUT_MS = 5_000;
const CREDIT_NOTICE_PATH = '/api/v1/credit/notice';

/** Server side, for the pricing page. Any failure shows no notice rather than a guessed one. */
export async function fetchCreditNotice(): Promise<CreditNotice | null> {
  const origin = getAuthServiceOrigin();
  if (origin === null) {
    return null;
  }
  try {
    const response = await fetch(`${origin}${CREDIT_NOTICE_PATH}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(NOTICE_FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    return response.ok ? parseCreditNotice(await response.json()) : null;
  } catch {
    return null;
  }
}
