import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { CachedSettingsReader } from '@claw/shared-settings';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { BillingIntervalKind } from '../../../generated/prisma';
import { PriceChangeMailer } from '../adapters/price-change-mailer.adapter';
import { SubscriptionRenewalClient } from '../clients/subscription-renewal.client';
import {
  PRICE_CHANGE_GRACE_CEILING_DAYS,
  PRICE_CHANGE_NOTICE_INTERVAL_MS,
  PRICE_CHANGE_NOTICE_LOCK_KEY,
  PRICE_CHANGE_NOTICE_LOCK_TTL_SECONDS,
} from '../constants/price-change-notice.constants';
import { PriceChangeNoticeRepository } from '../repositories/price-change-notice.repository';
import { priceChangeNoticeSettingDefinitions as settings } from '../settings/price-change-notice.settings';
import type {
  DueNotice,
  NoticeCandidate,
  NoticeRunLimits,
  PriceChange,
  PriceChangeNoticeStatusView,
  RenderedPriceChangeEmail,
} from '../types/price-change-notice.types';
import { decidePriceChange } from '../utilities/price-change-decision.utility';
import { renderPriceChangeEmail } from '../utilities/price-change-email-render.utility';
import { versionMonthlyCredit } from '../utilities/price-version-terms.utility';

/** Tells a paying user, before their term ends, that the next one costs more. It never charges anybody. */
@Injectable()
export class PriceChangeNoticeService {
  private readonly logger = new Logger(PriceChangeNoticeService.name);

  constructor(
    private readonly repository: PriceChangeNoticeRepository,
    private readonly mailer: PriceChangeMailer,
    private readonly renewals: SubscriptionRenewalClient,
    private readonly redis: RedisService,
    private readonly reader: CachedSettingsReader,
  ) {}

  @Interval(PRICE_CHANGE_NOTICE_INTERVAL_MS)
  async tick(): Promise<void> {
    await this.run(new Date()).catch((error: unknown) => {
      this.logger.error(`run: failed - ${(error as Error).message}`);
    });
  }

  /** One pass; returns the mails sent. */
  async run(now: Date): Promise<number> {
    if (!this.reader.get(settings.priceChangeNoticeEnabled) || !this.mailer.isAvailable()) {
      return 0;
    }
    const ownerToken = randomUUID();
    const acquired = await this.redis.acquireLock(
      PRICE_CHANGE_NOTICE_LOCK_KEY,
      ownerToken,
      PRICE_CHANGE_NOTICE_LOCK_TTL_SECONDS,
    );
    if (!acquired) {
      return 0;
    }
    try {
      if (!(await this.mailer.isReachable())) {
        this.logger.warn('run: the mail server cannot be reached; nobody was claimed');
        return 0;
      }
      return await this.sendDue(now, {
        days: this.reader.get(settings.priceChangeNoticeDaysBeforeEnd),
        batchSize: this.reader.get(settings.priceChangeNoticeBatchSize),
        maxAttempts: this.reader.get(settings.priceChangeNoticeMaxAttempts),
      });
    } finally {
      await this.redis.releaseLock(PRICE_CHANGE_NOTICE_LOCK_KEY, ownerToken).catch(() => false);
    }
  }

  /** Who would be told now. Reads only: nothing is claimed or sent, so it also answers while off. */
  async status(now: Date): Promise<PriceChangeNoticeStatusView> {
    const days = this.reader.get(settings.priceChangeNoticeDaysBeforeEnd);
    let recipients = 0;
    for await (const _due of this.due(now, days)) {
      recipients += 1;
    }
    return {
      enabled: this.reader.get(settings.priceChangeNoticeEnabled),
      mailConfigured: this.mailer.isAvailable(),
      daysBeforeEnd: days,
      recipients,
    };
  }

  private async sendDue(now: Date, limits: NoticeRunLimits): Promise<number> {
    let sent = 0;
    for await (const due of this.due(now, limits.days)) {
      const delivered = await this.notify(due, now, limits.maxAttempts);
      sent += delivered === true ? 1 : 0;
      // A refused send with the server gone: stop, so the others keep their attempts.
      const serverGone = delivered === false && !(await this.mailer.isReachable());
      if (serverGone || sent >= limits.batchSize) {
        break;
      }
    }
    return sent;
  }

  private async *due(now: Date, days: number): AsyncGenerator<DueNotice> {
    const until = new Date(now.getTime() + days * 86_400_000);
    const graceUntil = new Date(until.getTime() + PRICE_CHANGE_GRACE_CEILING_DAYS * 86_400_000);
    let after: string | null = null;
    for (;;) {
      const page: NoticeCandidate[] = await this.repository.findCandidates(now, graceUntil, after);
      for (const candidate of page) {
        const due = await this.dueFor(candidate, now, until);
        if (due !== null) {
          yield due;
        }
      }
      const last = page.at(-1);
      if (last === undefined) {
        return;
      }
      after = last.assignmentId;
    }
  }

  private async dueFor(
    candidate: NoticeCandidate,
    now: Date,
    until: Date,
  ): Promise<DueNotice | null> {
    // Asked at send time, so a cancellation is obeyed and a resumed subscription is due again.
    const term = await this.renewals.findTerm(candidate.subscriptionId, candidate.userId);
    if (term === null || term.endsAt <= now || term.endsAt > until) {
      return null;
    }
    const { interval } = term;
    const change = decidePriceChange(
      candidate,
      candidate.pinned.billingInterval === interval
        ? candidate.pinned
        : await this.repository.findPaidVersion(candidate.planId, interval, candidate.startsAt),
      await this.repository.findOnSale(candidate.planId, interval),
    );
    return change === null
      ? null
      : { candidate: { ...candidate, validUntil: term.endsAt }, change, interval };
  }

  private async notify(
    { candidate, change, interval }: DueNotice,
    now: Date,
    maxAttempts: number,
  ): Promise<boolean | null> {
    const id = await this.claim(candidate, change, maxAttempts);
    // null = nothing to send: told already, or another run holds it.
    return id === null ? null : this.deliver(candidate, change, interval, id, now);
  }

  private claim(
    candidate: NoticeCandidate,
    change: PriceChange,
    maxAttempts: number,
  ): Promise<string | null> {
    return this.repository.claim(
      {
        userId: candidate.userId,
        assignmentId: candidate.assignmentId,
        newPriceVersionId: change.newPrice.id,
        oldPriceVersionId: change.oldPrice.id,
        oldAmountMinor: change.oldPrice.amountMinor,
        newAmountMinor: change.newPrice.amountMinor,
        currency: change.newPrice.currency,
        periodEnd: candidate.validUntil,
      },
      maxAttempts,
    );
  }

  /** Sends one claimed notice and records what happened to it. */
  private async deliver(
    candidate: NoticeCandidate,
    change: PriceChange,
    interval: BillingIntervalKind,
    id: string,
    now: Date,
  ): Promise<boolean> {
    try {
      await this.mailer.send(candidate.email, await this.compose(candidate, change, interval));
    } catch (error) {
      // The class name only: a mail server's message can carry the address.
      this.logger.warn(`notify: send failed for user=${candidate.userId}`);
      await this.repository.markFailed(id, (error as Error).name);
      return false;
    }
    await this.repository.markSent(id, now);
    this.logger.log(`notify: price change notice sent to user=${candidate.userId}`);
    return true;
  }

  private async compose(
    candidate: NoticeCandidate,
    change: PriceChange,
    interval: BillingIntervalKind,
  ): Promise<RenderedPriceChangeEmail> {
    const monthly = await this.repository.findOnSale(candidate.planId, BillingIntervalKind.MONTHLY);
    return renderPriceChangeEmail({
      locale: candidate.locale,
      firstName: candidate.firstName,
      planName: candidate.planName,
      endsAt: candidate.validUntil,
      oldAmountMinor: change.oldPrice.amountMinor,
      newAmountMinor: change.newPrice.amountMinor,
      currency: change.newPrice.currency,
      creditMicroUsd: versionMonthlyCredit(
        change.newPrice,
        monthly?.amountMinor ?? 0,
        candidate.planCreditPercentBps,
      ),
      interval,
      siteUrl: this.mailer.siteUrl(),
    });
  }
}
