import { PaygSurface } from '@claw/shared-types';

import { HighlightChargeKind } from '../../../../generated/prisma';
import { LIVE_OWED_FIRST_ATTEMPT_MS } from '../../../billing/constants/live-billing.constants';
import type { LiveOwedChargeInput } from '../../../billing/types/live-billing.types';
import {
  HIGHLIGHT_PAYG_ANALYSIS_WORKFLOW,
  HIGHLIGHT_PAYG_RENDER_WORKFLOW,
} from '../constants/highlight-billing.constants';
import type { HighlightFixedLedgerEntry } from '../types/highlight-billing.types';

/** The auth workflow label of a fixed unit. */
export function highlightWorkflow(kind: HighlightChargeKind): string {
  return kind === HighlightChargeKind.RENDER
    ? HIGHLIGHT_PAYG_RENDER_WORKFLOW
    : HIGHLIGHT_PAYG_ANALYSIS_WORKFLOW;
}

/** The owed-charge row of a fixed unit that was delivered and written to the ledger. */
export function highlightOwedCharge(
  entry: HighlightFixedLedgerEntry,
  reservationId: string,
): LiveOwedChargeInput {
  return {
    chargeKey: entry.idempotencyKey,
    userId: entry.userId,
    surface: PaygSurface.HIGHLIGHT_STUDIO,
    workflow: highlightWorkflow(entry.kind),
    microUsd: entry.microUsd,
    reservationId,
    nextAttemptAt: new Date(Date.now() + LIVE_OWED_FIRST_ATTEMPT_MS),
  };
}
