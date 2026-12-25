import { Injectable } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';

import { FeatureAccessUnavailableException } from '../../../common/errors/feature-access.exceptions';
import { askPlanStart, planStartRefusal } from '../../../common/utilities/plan-start.utility';

/**
 * Asks auth, before a viewer's new analysed session, whether their plan's money limit lets it
 * start. A session that is running is never asked again. Auth decides who passes.
 */
@Injectable()
export class LiveStartGateManager {
  constructor(private readonly payg: PaygMeter) {}

  async assertMayStart(userId: string): Promise<void> {
    const answer = await askPlanStart(() =>
      this.payg.mayStart({ userId, surface: PaygSurface.LIVE_INTELLIGENCE }),
    );
    const refusal = planStartRefusal(answer, () => new FeatureAccessUnavailableException());
    if (refusal !== null) throw refusal;
  }
}
