import { Module } from '@nestjs/common';

import { BillingModule } from '../billing/billing.module';
import { GatewaysModule } from '../gateways/gateways.module';
import { OutboxModule } from '../outbox/outbox.module';
import { CreditWalletClient } from './clients/credit-wallet.client';
import { RefundController } from './controllers/refund.controller';
import { TopupRefundController } from './controllers/topup-refund.controller';
import { RefundManager } from './managers/refund.manager';
import { AutomaticCompensationManager } from './managers/automatic-compensation.manager';
import { RefundRepository } from './repositories/refund.repository';
import { TopupRefundReadRepository } from './repositories/topup-refund-read.repository';
import { RefundCompletionService } from './services/refund-completion.service';
import { RefundResolutionAuditService } from './services/refund-resolution-audit.service';
import { RefundResolutionService } from './services/refund-resolution.service';
import { PaymentCompensationService } from './services/payment-compensation.service';
import { RefundQueryService } from './services/refund-query.service';
import { RefundWebhookService } from './services/refund-webhook.service';
import { TopupRefundCapService } from './services/topup-refund-cap.service';
import { TopupRefundQueryService } from './services/topup-refund-query.service';
import { ScheduledJobsModule } from '../scheduled-jobs/scheduled-jobs.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';

@Module({
  imports: [
    BillingModule,
    GatewaysModule,
    OutboxModule,
    ScheduledJobsModule,
    TunableSettingsModule,
  ],
  controllers: [RefundController, TopupRefundController],
  providers: [
    RefundManager,
    RefundRepository,
    RefundCompletionService,
    TopupRefundCapService,
    TopupRefundQueryService,
    TopupRefundReadRepository,
    CreditWalletClient,
    RefundResolutionService,
    RefundResolutionAuditService,
    RefundQueryService,
    RefundWebhookService,
    PaymentCompensationService,
    AutomaticCompensationManager,
  ],
  exports: [RefundWebhookService, PaymentCompensationService],
})
export class RefundsModule {}
