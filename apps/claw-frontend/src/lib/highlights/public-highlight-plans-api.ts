import 'server-only';

import type { HighlightPlanLimitsView } from '@claw/shared-types';

import {
  HIGHLIGHT_PLANS_FETCH_TIMEOUT_MS,
  HIGHLIGHT_PLANS_PUBLIC_PATH,
  HIGHLIGHT_PLANS_REVALIDATE_SECONDS,
} from '@/constants/highlight-plan-limits.constants';
import { parseHighlightPlanLimits } from '@/utilities/highlight-plan-limits.utility';

/** The live-service address on the internal network. Never sent to a browser. */
export function getLiveServiceOrigin(): string | null {
  const raw = process.env['LIVE_SERVICE_URL'];
  return raw === undefined || raw.trim() === '' ? null : raw.trim().replace(/\/$/u, '');
}

/**
 * The Highlight limits of every plan, read live from the policy (`GET /highlights/plans`) and
 * asked again after 60 seconds. Null on ANY failure (no address, unreachable, 503, a body that is
 * not the contract): the caller then draws no numbers. A figure that was not just read is never
 * invented and never kept past its minute.
 */
export async function fetchPublicHighlightPlanLimits(): Promise<HighlightPlanLimitsView[] | null> {
  const origin = getLiveServiceOrigin();
  if (origin === null) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HIGHLIGHT_PLANS_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(`${origin}${HIGHLIGHT_PLANS_PUBLIC_PATH}`, {
      next: { revalidate: HIGHLIGHT_PLANS_REVALIDATE_SECONDS },
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return null;
    }
    return parseHighlightPlanLimits(await response.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
