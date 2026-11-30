import type { AdminUsageClientLine } from '@claw/shared-types';

import { ROUTES } from '@/constants/routes.constants';
import type { ClientSplitLine } from '@/types/client-surface.types';
import { decodePathSegment, isProviderDetailPath } from '@/utilities/observability-url.utility';

/**
 * Whether an Observability page shows usage by app. The failures and tracing
 * pages read the audit log, whose failure rows name no app, so a split from the
 * usage ledger there would answer a different question.
 */
export function showsUsageByClient(pathname: string): boolean {
  return pathname !== ROUTES.OBSERVABILITY_FAILURES && pathname !== ROUTES.OBSERVABILITY_TRACING;
}

/** The provider a provider-detail page is about, which its shared filters do not carry. */
export function providerFromDetailPath(pathname: string): string | null {
  if (!isProviderDetailPath(pathname)) {
    return null;
  }
  return decodePathSegment(pathname.slice(ROUTES.OBSERVABILITY_PROVIDERS.length + 1));
}

export function toSplitLines(lines: AdminUsageClientLine[] | undefined): ClientSplitLine[] {
  return lines ?? [];
}
