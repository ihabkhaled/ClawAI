import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { type AuthenticatedUser } from '../../../common/types';
import { PlanTermsService } from '../../plans/services/plan-terms.service';
import { EntitlementsService } from '../services/entitlements.service';
import { type MyEntitlements } from '../types/entitlements.types';
import { UsageViewService } from '../services/usage-view.service';
import { type UserUsageView } from '../types/usage-view.types';

// Auth-guarded self-lookup the frontend uses to render the user's plan, daily
// quota meter and allowed-model list (/plan, /usage). Distinct from the @Public
// /internal/users/:id/entitlements that downstream services consume. Routed via
// nginx under the already-exposed /api/v1/auth/* prefix.
@Controller('auth/me')
export class MeEntitlementsController {
  constructor(
    private readonly entitlementsService: EntitlementsService,
    private readonly usageView: UsageViewService,
    private readonly planTerms: PlanTermsService,
  ) {}

  @Get('entitlements')
  async getMyEntitlements(@CurrentUser() user: AuthenticatedUser): Promise<MyEntitlements> {
    const entitlements = await this.entitlementsService.getForUser(user.id);
    // The user sees the credit in force, never the money limit. Administrators are on no plan terms.
    const terms = entitlements.isAdmin ? null : await this.planTerms.forUser(user.id);
    return {
      ...entitlements,
      planTerms:
        terms === null
          ? null
          : {
              priceVersion: terms.priceVersion,
              monthlyCreditMicroUsd: terms.monthlyCreditMicroUsd.toString(),
            },
    };
  }

  // Day/week/month token windows plus metered-feature allowances. Read-only:
  // opening the billing page must never consume quota.
  @Get('usage')
  async getMyUsage(@CurrentUser() user: AuthenticatedUser): Promise<UserUsageView> {
    return this.usageView.getForUser(user.id);
  }
}
