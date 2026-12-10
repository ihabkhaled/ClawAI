import { PaygSurface } from '@claw/shared-types';

import {
  HIGHLIGHT_PAYG_MODEL,
  HIGHLIGHT_PAYG_PROVIDER,
} from '../../highlights/billing/constants/highlight-billing.constants';
import { LIVE_PAYG_MODEL, LIVE_PAYG_PROVIDER } from './live-billing.constants';

/** The ledger labels a new hold for an owed charge is taken under, per fixed-price surface. */
export const LIVE_OWED_PAYG_LABELS: ReadonlyMap<string, { provider: string; model: string }> =
  new Map([
    [PaygSurface.LIVE_INTELLIGENCE, { provider: LIVE_PAYG_PROVIDER, model: LIVE_PAYG_MODEL }],
    [
      PaygSurface.HIGHLIGHT_STUDIO,
      { provider: HIGHLIGHT_PAYG_PROVIDER, model: HIGHLIGHT_PAYG_MODEL },
    ],
  ]);
