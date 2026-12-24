import { Module } from '@nestjs/common';
import { AuthRepository } from '../auth/repositories/auth.repository';
import { RolesModule } from '../roles/roles.module';
import { PlansModule } from '../plans/plans.module';
import { CreditModule } from '../credit/credit.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { QuotaModule } from '../quota/quota.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { EntitlementsInternalController } from './controllers/entitlements-internal.controller';
import { MeEntitlementsController } from './controllers/me-entitlements.controller';
import { QuotaInternalController } from '../quota/controllers/quota-internal.controller';
import { EntitlementsService } from './services/entitlements.service';
import { SettledUsagePricingService } from './services/settled-usage-pricing.service';
import { UsageViewService } from './services/usage-view.service';
import { EntitlementApplierService } from './services/entitlement-applier.service';
import { EntitlementInboxService } from './services/entitlement-inbox.service';
import { EntitlementInboxRepository } from './repositories/entitlement-inbox.repository';
import { BillingEntitlementConsumer } from './consumers/billing-entitlement.consumer';
import { BillingEntitlementReconcileConsumer } from './consumers/billing-entitlement-reconcile.consumer';
import { EntitlementReconciliationService } from './services/entitlement-reconciliation.service';
import { PaymentEntitlementClient } from './clients/payment-entitlement.client';
import { FeatureUsageConsumptionService } from '../quota/services/feature-usage-consumption.service';
import { FileTryRefundService } from './services/file-try-refund.service';
import { FileTryRefundSweeperService } from './services/file-try-refund-sweeper.service';
import { RuntimeAdmissionInternalController } from './controllers/runtime-admission-internal.controller';
import { RuntimeAdmissionService } from './services/runtime-admission.service';
import { ThreadJobBudgetInternalController } from './controllers/thread-job-budget-internal.controller';
import { ThreadJobBudgetRepository } from './repositories/thread-job-budget.repository';
import { ThreadJobBudgetFreeMeterRepository } from '../credit/repositories/thread-job-budget-free-meter.repository';
import { ThreadJobBudgetService } from '../credit/services/thread-job-budget.service';
import { ThreadJobBudgetSweeperService } from '../credit/services/thread-job-budget-sweeper.service';
import { DeepResearchAllowanceModule } from '../deep-research-allowance/deep-research-allowance.module';

@Module({
  imports: [
    RolesModule,
    PlansModule,
    QuotaModule,
    CreditModule,
    SystemSettingsModule,
    TunableSettingsModule,
    DeepResearchAllowanceModule,
  ],
  controllers: [
    EntitlementsInternalController,
    MeEntitlementsController,
    QuotaInternalController,
    RuntimeAdmissionInternalController,
    ThreadJobBudgetInternalController,
  ],
  providers: [
    EntitlementsService,
    SettledUsagePricingService,
    UsageViewService,
    AuthRepository,
    EntitlementInboxService,
    EntitlementApplierService,
    EntitlementInboxRepository,
    BillingEntitlementConsumer,
    BillingEntitlementReconcileConsumer,
    EntitlementReconciliationService,
    PaymentEntitlementClient,
    FeatureUsageConsumptionService,
    FileTryRefundService,
    FileTryRefundSweeperService,
    RuntimeAdmissionService,
    ThreadJobBudgetRepository,
    ThreadJobBudgetFreeMeterRepository,
    ThreadJobBudgetService,
    ThreadJobBudgetSweeperService,
  ],
  exports: [EntitlementsService, EntitlementInboxService, UsageViewService],
})
export class EntitlementsModule {}
