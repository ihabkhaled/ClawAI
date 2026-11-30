import {
  type AdminUsageClientLine,
  type ClientSurface,
  resolveClientSurface,
} from '@claw/shared-types';

import { type UsageClientRow } from '../types/admin-usage-analytics.types';
import { toCount } from './usage-row-mapper.utility';

/**
 * Ledger rows grouped by client as the admin pages show them. A row with no
 * client (every row from before the shared meter, and calls by services that do
 * not say) is UNKNOWN, folded together with a stored UNKNOWN. Busiest first.
 */
export function toClientLines(rows: readonly UsageClientRow[]): AdminUsageClientLine[] {
  const lines = new Map<ClientSurface, AdminUsageClientLine>();
  for (const row of rows) {
    const client = resolveClientSurface(row.client_kind);
    const previous = lines.get(client);
    lines.set(client, {
      client,
      requests: (previous?.requests ?? 0) + toCount(row.requests),
      inputTokens: (previous?.inputTokens ?? 0) + toCount(row.input_tokens),
      outputTokens: (previous?.outputTokens ?? 0) + toCount(row.output_tokens),
      weightedTokens: (previous?.weightedTokens ?? 0) + toCount(row.weighted_tokens),
      costMicroUsd: (BigInt(previous?.costMicroUsd ?? '0') + BigInt(row.cost_micro_usd)).toString(),
    });
  }
  return [...lines.values()].sort(
    (a, b) => b.requests - a.requests || a.client.localeCompare(b.client),
  );
}
