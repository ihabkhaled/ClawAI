import { Global, Module } from '@nestjs/common';

import {
  HIGHLIGHT_PICK_LEASE_PORT,
  HIGHLIGHT_TOKEN_METER_PORT,
} from '../contracts/constants/highlight-tokens.constants';
import { HighlightTokenQuotaClient } from './clients/highlight-token-quota.client';
import { HighlightTokenMeterManager } from './managers/highlight-token-meter.manager';
import { HighlightTokenHoldRepository } from './repositories/highlight-token-hold.repository';
import { HighlightPickLeaseService } from './services/highlight-pick-lease.service';
import { HighlightTokenRecoveryService } from './services/highlight-token-recovery.service';

/**
 * The user's daily token allowance for Highlight Studio (ADR-257): one row per held call attempt
 * over auth-service's quota windows, and the sweep that closes what a crash left. Provides
 * and exports HIGHLIGHT_TOKEN_METER_PORT (@Global) and HIGHLIGHT_PICK_LEASE_PORT (one billed pick
 * at a time per user, over Redis). It needs the HIGHLIGHT_ENTITLEMENTS_ADAPTER of the
 * models module (global), so it loads where that does.
 */
@Global()
@Module({
  providers: [
    HighlightTokenQuotaClient,
    HighlightTokenHoldRepository,
    HighlightTokenMeterManager,
    HighlightTokenRecoveryService,
    HighlightPickLeaseService,
    { provide: HIGHLIGHT_TOKEN_METER_PORT, useExisting: HighlightTokenMeterManager },
    { provide: HIGHLIGHT_PICK_LEASE_PORT, useExisting: HighlightPickLeaseService },
  ],
  exports: [HIGHLIGHT_TOKEN_METER_PORT, HIGHLIGHT_PICK_LEASE_PORT],
})
export class HighlightTokensModule {}
