import { Injectable, Logger } from '@nestjs/common';

import { ACCOUNT_DELETION_FINAL_ROUND } from '../constants/account-deletion.constants';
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
   * Erases the billing data of a deleted account: provider subscriptions are cancelled, non-
   * ledger rows are deleted, and the ledger is kept with every identifier stripped. A failed cancel
   * throws before the ledger is anonymised (the provider id stays decryptable, so the broker and
   * the +1h/+24h rounds retry); only the final round goes on, with an error log.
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
    this.assertGatewayCleared(eventId, parsed.data.round ?? 0, gateway.failed);
    const ledger = await this.repository.anonymiseLedger(userId, erasedUserId(eventId, userId));

    this.logger.log(
      `handle: event=${eventId} round=${String(parsed.data.round ?? 0)} gatewayCancelled=${String(gateway.cancelled)} gatewayFailed=${String(gateway.failed)} checkouts=${String(removed.checkoutSessions.removed)} quotes=${String(removed.prorationQuotes.removed)} idempotency=${String(removed.idempotencyRecords.removed)} methods=${String(removed.paymentMethods.removed)} outbox=${String(removed.outboxEvents.removed)} invoices=${String(ledger.invoices)} transactions=${String(ledger.transactions)} refunds=${String(ledger.refunds)} subscriptions=${String(ledger.subscriptions)} customers=${String(ledger.billingCustomers)}`,
    );
    if (Object.values(removed).some((outcome) => outcome.exhausted)) {
      throw new Error('Account deletion incomplete: batch cap reached');
    }
  }

  /** A subscription the gateway still bills keeps its decryptable id until the final round. */
  private assertGatewayCleared(eventId: string, round: number, failed: number): void {
    if (failed === 0) return;
    if (round < ACCOUNT_DELETION_FINAL_ROUND) {
      this.logger.warn(
        `handle: event=${eventId} round=${String(round)} gatewayFailed=${String(failed)} retrying`,
      );
      throw new Error('Account deletion incomplete: gateway cancellation failed');
    }
    this.logger.error(
      `handle: event=${eventId} gatewayFailed=${String(failed)} left uncancelled after the final round`,
    );
  }
}
