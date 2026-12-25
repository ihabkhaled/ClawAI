import { Inject, Injectable } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';
import { HighlightErrorCode, PaygSurface } from '@claw/shared-types';

import { askPlanStart, planStartRefusal } from '../../../../common/utilities/plan-start.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightStartGatePort } from '../../contracts/ports/highlight-start-gate.port';
import { HIGHLIGHT_PAYG_METER } from '../constants/highlight-billing-tokens.constants';

/**
 * `may-start` for a new job. The hold of a fixed price does not refuse while credit charging is off,
 * so the job asks itself. Once per job: a job that has started is never cut off by the limit.
 */
@Injectable()
export class HighlightStartGateManager implements HighlightStartGatePort {
  constructor(@Inject(HIGHLIGHT_PAYG_METER) private readonly payg: PaygMeter) {}

  async assertMayStart(userId: string): Promise<void> {
    const answer = await askPlanStart(() =>
      this.payg.mayStart({ userId, surface: PaygSurface.HIGHLIGHT_STUDIO }),
    );
    const refusal = planStartRefusal(
      answer,
      () => new HighlightError(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE),
    );
    if (refusal !== null) throw refusal;
  }
}
