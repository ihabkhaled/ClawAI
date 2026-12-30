import { Module } from '@nestjs/common';

import { AuthRepository } from '../auth/repositories/auth.repository';
import { EntitlementInboxRepository } from '../entitlements/repositories/entitlement-inbox.repository';
import { ThreadJobBudgetFreeMeterRepository } from './repositories/thread-job-budget-free-meter.repository';
import { ThreadJobBudgetRepository } from '../entitlements/repositories/thread-job-budget.repository';
import { PlansModule } from '../plans/plans.module';
import { QuotaModule } from '../quota/quota.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ConnectorPolicyClient } from './clients/connector-policy.client';
import { ModelRateClient } from './clients/model-rate.client';
import { CreditTopupConsumer } from './consumers/credit-topup.consumer';
import { ModelCostPublishedConsumer } from './consumers/model-cost-published.consumer';
import { AdminCreditController } from './controllers/admin-credit.controller';
import { AdminCreditLateSettleController } from './controllers/admin-credit-late-settle.controller';
import { CreditController } from './controllers/credit.controller';
import { CreditInternalController } from './controllers/credit-internal.controller';
import { CreditNoticeController } from './controllers/credit-notice.controller';
import { PricingStageController } from './controllers/pricing-stage.controller';
import { CreditReservationManager } from './managers/credit-reservation.manager';
import { CreditFreeAllowanceRepository } from './repositories/credit-free-allowance.repository';
import { CreditLateSettleRepository } from './repositories/credit-late-settle.repository';
import { CreditLedgerRepository } from './repositories/credit-ledger.repository';
import { CreditPackageRepository } from './repositories/credit-package.repository';
import { CreditWalletRepository } from './repositories/credit-wallet.repository';
import { CreditNoticeService } from './services/credit-notice.service';
import { CreditBillingModeService } from './services/credit-billing-mode.service';
import { CreditAccountService } from './services/credit-account.service';
import { CreditDebitLookupService } from './services/credit-debit-lookup.service';
import { CreditJobRefundService } from './services/credit-job-refund.service';
import { CreditMediaQuoteService } from './services/credit-media-quote.service';
import { CreditEventService } from './services/credit-event.service';
import { CreditPlanCeilingService } from './services/credit-plan-ceiling.service';
import { CreditPlatformCostService } from './services/credit-platform-cost.service';
import { CreditStartGateService } from './services/credit-start-gate.service';
import { CreditFreeAllowanceService } from './services/credit-free-allowance.service';
import { PlanCallLimitService } from './services/plan-call-limit.service';
import { PricingStageService } from './services/pricing-stage.service';
import { CreditGrantService } from './services/credit-grant.service';
import { CreditLateSettleService } from './services/credit-late-settle.service';
import { CreditPackageService } from './services/credit-package.service';
import { CreditSweeperService } from './services/credit-sweeper.service';
import { CreditTopupInboxService } from './services/credit-topup-inbox.service';
import { CreditWalletService } from './services/credit-wallet.service';
import { ThreadJobBudgetCreditLinkService } from './services/thread-job-budget-credit-link.service';

/**
 * PAYG credit: the wallet, its ledger, the reservation chokepoint and the
 * top-up catalog.
 *
 * `QuotaModule` is imported for `WeightedUsageRepository` — the PAYG hold IS a
 * weighted usage record, not a second reservation table with its own lifecycle
 * (ADR-080). `PlansModule` supplies the plan whose provider-cost ceiling is the
 * period grant. `SystemSettingsModule` supplies the kill switch.
 *
 * `AuthRepository` and `EntitlementInboxRepository` are provided directly
 * rather than by importing their modules, following `EntitlementsModule`: auth
 * already depends on plans and roles, and importing either here would close a
 * cycle. Both are stateless data access, so a second provider instance is
 * harmless — a service with in-memory state would not be.
 *
 * The credit inbox shares `entitlement_inbox_events` with the entitlement
 * consumer on purpose: one table, one unique `eventId`, so a single
 * reconciliation sweep covers every at-least-once billing event rather than
 * two half-sweeps that each believe the other is watching.
 */
@Module({
  imports: [QuotaModule, PlansModule, SystemSettingsModule, TunableSettingsModule],
  controllers: [
    CreditInternalController,
    CreditController,
    CreditNoticeController,
    PricingStageController,
    AdminCreditController,
    AdminCreditLateSettleController,
  ],
  providers: [
    CreditNoticeService,
    PricingStageService,
    CreditWalletRepository,
    CreditLedgerRepository,
    CreditLateSettleRepository,
    CreditFreeAllowanceRepository,
    CreditPackageRepository,
    CreditWalletService,
    CreditFreeAllowanceService,
    PlanCallLimitService,
    CreditPlanCeilingService,
    CreditPlatformCostService,
    CreditStartGateService,
    CreditGrantService,
    CreditLateSettleService,
    CreditBillingModeService,
    CreditAccountService,
    CreditPackageService,
    CreditDebitLookupService,
    CreditJobRefundService,
    CreditMediaQuoteService,
    CreditEventService,
    CreditSweeperService,
    CreditTopupInboxService,
    CreditReservationManager,
    ThreadJobBudgetRepository,
    ThreadJobBudgetFreeMeterRepository,
    ThreadJobBudgetCreditLinkService,
    ModelRateClient,
    ConnectorPolicyClient,
    ModelCostPublishedConsumer,
    CreditTopupConsumer,
    AuthRepository,
    EntitlementInboxRepository,
  ],
  // CreditLedgerRepository is exported READ-side only by construction: the class
  // has no update or delete, so handing it to another module cannot let that
  // module write the append-only ledger behind CreditWalletRepository's back.
  exports: [
    CreditReservationManager,
    CreditWalletService,
    CreditGrantService,
    CreditLedgerRepository,
    CreditFreeAllowanceService,
    CreditFreeAllowanceRepository,
    CreditJobRefundService,
    CreditDebitLookupService,
    ModelRateClient,
  ],
})
export class CreditModule {}
