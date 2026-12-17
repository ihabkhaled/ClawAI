import { Injectable, Logger, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  EventPattern,
  UserNotificationAudience,
  UserNotificationKind,
  type UserNotificationRequestedPayload,
} from '@claw/shared-types';

import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import {
  CREDIT_NOTICE_KEY_PREFIX,
  CREDIT_NOTICE_LINK,
  SEARCH_PROVIDER_SYSTEM_ACTOR,
} from '../constants/search-provider-audit.constants';
import { GenericHttpFailure, GenericHttpSearchError } from '../errors/generic-http-search.error';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { SearchProviderAuditService } from './search-provider-audit.service';
import type { SearchProvider } from '../../../generated/prisma';

/**
 * A custom provider that says it is out of credit is skipped (search never asks it again) until an administrator
 * clears the mark. One administrator notice per event: only the call that sets the mark raises it, so a burst of
 * failures in parallel makes one. Other providers keep answering: this never throws into the search.
 */
@Injectable()
export class SearchProviderCreditService {
  private readonly logger = new Logger(SearchProviderCreditService.name);

  constructor(
    private readonly providers: SearchProviderRepository,
    private readonly audit: SearchProviderAuditService,
    @Optional() private readonly rabbit?: RabbitMQService,
  ) {}

  static isOutOfCredit(error: unknown): boolean {
    return (
      error instanceof GenericHttpSearchError && error.failure === GenericHttpFailure.OUT_OF_CREDIT
    );
  }

  /** Marks the row when the error is the typed out-of-credit error; anything else is ignored. Never throws. */
  async onSearchFailure(provider: SearchProvider, error: unknown): Promise<void> {
    if (!SearchProviderCreditService.isOutOfCredit(error)) {
      return;
    }
    await this.markExhausted(provider);
  }

  /**
   * The one place a row is marked out of credit, whatever kind it is and whoever saw it (a search, a vendor read): sets
   * the mark, audits it and tells the admins once. Never throws.
   */
  async markExhausted(provider: SearchProvider): Promise<void> {
    try {
      const at = new Date();
      const first = await this.providers.markCreditExhausted(provider.id, at);
      if (first) {
        this.audit.record(SearchProviderAuditEvent.CREDIT_EXHAUSTED, SEARCH_PROVIDER_SYSTEM_ACTOR, {
          providerId: provider.id,
          providerName: provider.name,
          ...(provider.vendor === null ? {} : { vendor: provider.vendor }),
        });
        // One notice per vendor per outage: a second row of a vendor that is already out adds none.
        if (await this.isFirstOutOfItsVendor(provider, at)) {
          await this.notifyAdmins(provider, at);
        }
      }
    } catch (failure) {
      this.logger.warn(
        `search_provider.credit_mark_failed provider=${provider.id} ${describeErrorForLog(failure)}`,
      );
    }
  }

  /** The earliest row of the vendor to be marked (ties by id) is the one that tells the admins, so a burst makes one notice. */
  private async isFirstOutOfItsVendor(provider: SearchProvider, at: Date): Promise<boolean> {
    if (provider.vendor === null) {
      return true;
    }
    const rows = await this.providers.findActiveByVendor(provider.vendor);
    return rows.every((row) => {
      const other = row.creditExhaustedAt ?? null;
      return row.id === provider.id || other === null
        ? true
        : other.getTime() > at.getTime() ||
            (other.getTime() === at.getTime() && row.id > provider.id);
    });
  }

  /** Fixed copy, no vendor text: the notice names no key and no reply. Never throws. */
  private async notifyAdmins(provider: SearchProvider, at: Date): Promise<void> {
    const notification: UserNotificationRequestedPayload = {
      dedupeKey: `${CREDIT_NOTICE_KEY_PREFIX}${provider.vendor ?? provider.id}:${at.toISOString()}`,
      userId: '',
      audience: UserNotificationAudience.ADMINS,
      kind: UserNotificationKind.SEARCH_PROVIDER_OUT_OF_CREDIT,
      link: CREDIT_NOTICE_LINK,
      params: {},
    };
    try {
      await this.rabbit?.publishConfirmed(EventPattern.USER_NOTIFICATION_REQUESTED, notification);
    } catch (failure) {
      this.logger.warn(
        `search_provider.credit_notice_not_sent provider=${provider.id} ${describeErrorForLog(failure)}`,
      );
    }
  }
}
