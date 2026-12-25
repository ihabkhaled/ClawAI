import { Module } from '@nestjs/common';

import { BillingModule } from '../billing/billing.module';
import { GatewaysModule } from '../gateways/gateways.module';
import { OutboxModule } from '../outbox/outbox.module';
import { CreditWalletClient } from './clients/credit-wallet.client';
import { RefundController } from './controllers/refund.controller';
import { RefundManager } from './managers/refund.manager';
import { AutomaticCompensationManager } from './managers/automatic-compensation.manager';
import { RefundRepository } from './repositories/refund.repository';
import { RefundCompletionService } from './services/refund-completion.service';
import { PaymentCompensationService } from './services/payment-compensation.service';
import { RefundQueryService } from './services/refund-query.service';
import { RefundWebhookService } from './services/refund-webhook.service';
import { TopupRefundCapService } from './services/topup-refund-cap.service';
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
  controllers: [RefundController],
  providers: [
    RefundManager,
    RefundRepository,
    RefundCompletionService,
    TopupRefundCapService,
    CreditWalletClient,
    RefundQueryService,
    RefundWebhookService,
    PaymentCompensationService,
    AutomaticCompensationManager,
  ],
  exports: [RefundWebhookService, PaymentCompensationService],
})
export class RefundsModule {}
