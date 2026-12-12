import { Injectable, Logger } from '@nestjs/common';

import { GatewaySubscriptionCancelManager } from '../managers/gateway-subscription-cancel.manager';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import { erasedUserId } from '../utilities/erased-user.utility';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly repository: AccountDeletionRepository,
    private readonly gatewayCancel: GatewaySubscriptionCancelManager,
  ) {}

  /**
   * Erases the billing data of a deleted account: provider subscriptions are cancelled (best
   * effort), non-ledger rows are deleted, and the ledger is kept with every identifier stripped.
   * Throws on a bad event, a repository failure or an unfinished purge, so the broker retries.
   * The log carries the event id and counts, never the account id or a provider reference.
   */
  async handle(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { eventId, userId } = parsed.data;

    const live = await this.repository.findGatewayBoundSubscriptions(userId);
    const gateway = await this.gatewayCancel.cancelAll(live);
    const removed = await this.repository.deleteNonLedgerData(userId);
    const ledger = await this.repository.anonymiseLedger(userId, erasedUserId(eventId, userId));

    this.logger.log(
      `handle: event=${eventId} round=${String(parsed.data.round ?? 0)} gatewayCancelled=${String(gateway.cancelled)} gatewayFailed=${String(gateway.failed)} checkouts=${String(removed.checkoutSessions.removed)} quotes=${String(removed.prorationQuotes.removed)} idempotency=${String(removed.idempotencyRecords.removed)} methods=${String(removed.paymentMethods.removed)} outbox=${String(removed.outboxEvents.removed)} invoices=${String(ledger.invoices)} transactions=${String(ledger.transactions)} refunds=${String(ledger.refunds)} subscriptions=${String(ledger.subscriptions)} customers=${String(ledger.billingCustomers)}`,
    );
    if (gateway.failed > 0) {
      this.logger.warn(`handle: event=${eventId} gatewayFailed=${String(gateway.failed)}`);
    }
    if (Object.values(removed).some((outcome) => outcome.exhausted)) {
      throw new Error('Account deletion incomplete: batch cap reached');
    }
  }
}
