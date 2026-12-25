import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { CachedSettingsReader } from '@claw/shared-settings';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { BillingIntervalKind } from '../../../generated/prisma';
import { PriceChangeMailer } from '../adapters/price-change-mailer.adapter';
import { SubscriptionRenewalClient } from '../clients/subscription-renewal.client';
import {
  PRICE_CHANGE_ANY_END,
  PRICE_CHANGE_GRACE_CEILING_DAYS,
  PRICE_CHANGE_NOTICE_INTERVAL_MS,
  PRICE_CHANGE_NOTICE_LAST_RUN_KEY,
  PRICE_CHANGE_NOTICE_LOCK_KEY,
  PRICE_CHANGE_NOTICE_LOCK_TTL_SECONDS,
} from '../constants/price-change-notice.constants';
import { PriceChangeNoticeRepository } from '../repositories/price-change-notice.repository';
import { priceChangeLastRunSchema } from '../schemas/price-change-last-run.schema';
import { priceChangeNoticeSettingDefinitions as settings } from '../settings/price-change-notice.settings';
import type {
  DueNotice,
  NoticeCandidate,
  NoticeRunCounts,
  NoticeRunLimits,
  NoticeRunTally,
  PaidTerm,
  PriceChange,
  PriceChangeLastRun,
  PriceChangeNoticeStatusView,
  RenderedPriceChangeEmail,
  RetryRules,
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
        await this.keepLastRun(now, { sent: 0, refused: 0 }, false);
        return 0;
      }
      await this.warnAboutStuck(now);
      const counts = await this.sendDue(now, {
        days: this.reader.get(settings.priceChangeNoticeDaysBeforeEnd),
        batchSize: this.reader.get(settings.priceChangeNoticeBatchSize),
        maxAttempts: this.reader.get(settings.priceChangeNoticeMaxAttempts),
        maxRefusalsInRow: this.reader.get(settings.priceChangeNoticeMaxRefusalsInRow),
        retryBaseHours: this.reader.get(settings.priceChangeNoticeRetryBaseHours),
        retryMaxHours: this.reader.get(settings.priceChangeNoticeRetryMaxHours),
      });
      await this.keepLastRun(now, counts, true);
      return counts.sent;
    } finally {
      await this.redis.releaseLock(PRICE_CHANGE_NOTICE_LOCK_KEY, ownerToken).catch(() => false);
    }
  }

  /** Who would be told now. Reads only: nothing is claimed or sent, so it also answers while off. */
  async status(now: Date): Promise<PriceChangeNoticeStatusView> {
    const days = this.reader.get(settings.priceChangeNoticeDaysBeforeEnd);
    const tally: NoticeRunTally = { unanswered: 0 };
    let recipients = 0;
    for await (const _due of this.due(now, days, tally)) {
      recipients += 1;
    }
    return {
      enabled: this.reader.get(settings.priceChangeNoticeEnabled),
      mailConfigured: this.mailer.isAvailable(),
      daysBeforeEnd: days,
      recipients,
      unanswered: tally.unanswered,
      notTold: await this.countNotTold(now),
      stuck: await this.countStuck(now),
      lastRun: await this.readLastRun(),
    };
  }

  /**
   * For the admin card only: losing it loses nothing about who was mailed. An hourly run with nothing to do
   * does not replace the last run that mailed or was refused.
   */
  private async keepLastRun(
    now: Date,
    counts: NoticeRunCounts,
    mailReached: boolean,
  ): Promise<void> {
    if (mailReached && counts.sent + counts.refused === 0) {
      const previous = await this.readLastRun();
      if (previous?.mailReached === true && previous.sent + previous.refused > 0) {
        return;
      }
    }
    const lastRun: PriceChangeLastRun = { at: now.toISOString(), ...counts, mailReached };
    try {
      await this.redis.set(PRICE_CHANGE_NOTICE_LAST_RUN_KEY, JSON.stringify(lastRun));
    } catch {
      this.logger.warn('run: the run result could not be kept');
    }
  }

  private async readLastRun(): Promise<PriceChangeLastRun | null> {
    try {
      const stored = await this.redis.get(PRICE_CHANGE_NOTICE_LAST_RUN_KEY);
      return priceChangeLastRunSchema.parse(JSON.parse(stored ?? 'null'));
    } catch {
      return null;
    }
  }

  /** Older than the run lock lives: no run can still be sending it. */
  private countStuck(now: Date): Promise<number> {
    const before = new Date(now.getTime() - PRICE_CHANGE_NOTICE_LOCK_TTL_SECONDS * 1000);
    return this.repository.countStuck(before);
  }

  private async warnAboutStuck(now: Date): Promise<void> {
    const stuck = await this.countStuck(now);
    if (stuck > 0) {
      this.logger.warn(`run: ${String(stuck)} price mail(s) stuck in SENDING are not sent again`);
    }
  }

  /** Every running bought term, however far its end, with no price mail sent since it started. */
  private async countNotTold(now: Date): Promise<number> {
    let notTold = 0;
    let after: string | null = null;
    for (;;) {
      const page: NoticeCandidate[] = await this.repository.findCandidates(
        now,
        PRICE_CHANGE_ANY_END,
        after,
      );
      const last = page.at(-1);
      if (last === undefined) {
        return notTold;
      }
      const told = await this.repository.toldSince(page.map((candidate) => candidate.userId));
      notTold += page.filter(
        (candidate) =>
          !told.some((row) => row.userId === candidate.userId && row.sentAt >= candidate.startsAt),
      ).length;
      after = last.assignmentId;
    }
  }

  private async sendDue(now: Date, limits: NoticeRunLimits): Promise<NoticeRunCounts> {
    let sent = 0;
    let refused = 0;
    let inRow = 0;
    for await (const due of this.due(now, limits.days)) {
      const delivered = await this.notify(due, now, limits);
      sent += delivered === true ? 1 : 0;
      // Nobody to send to (null) says nothing about the mail server.
      if (delivered !== null) {
        refused += delivered ? 0 : 1;
        inRow = delivered ? 0 : inRow + 1;
      }
      if (inRow >= limits.maxRefusalsInRow) {
        this.logger.warn('run: stopped, the mail server refused too many sends in a row');
        break;
      }
      // A refused send with the server gone: stop, so the others keep their attempts.
      const serverGone = delivered === false && !(await this.mailer.isReachable());
      if (serverGone || sent >= limits.batchSize) {
        break;
      }
    }
    return { sent, refused };
  }

  private async *due(
    now: Date,
    days: number,
    tally: NoticeRunTally = { unanswered: 0 },
  ): AsyncGenerator<DueNotice> {
    const until = new Date(now.getTime() + days * 86_400_000);
    const graceUntil = new Date(until.getTime() + PRICE_CHANGE_GRACE_CEILING_DAYS * 86_400_000);
    let after: string | null = null;
    for (;;) {
      const page: NoticeCandidate[] = await this.repository.findCandidates(now, graceUntil, after);
      for (const candidate of page) {
        const due = await this.dueFor(candidate, now, until, tally);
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
    tally: NoticeRunTally,
  ): Promise<DueNotice | null> {
    // Asked at send time, so a cancellation is obeyed and a resumed subscription is due again.
    let term: PaidTerm | null;
    try {
      term = await this.renewals.findTerm(candidate.subscriptionId, candidate.userId);
    } catch (error) {
      // No mail on any doubt; the next run asks again.
      this.logger.warn(
        `dueFor: no usable answer from payment-service - ${(error as Error).message}`,
      );
      tally.unanswered += 1;
      return null;
    }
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
    rules: RetryRules,
  ): Promise<boolean | null> {
    const id = await this.claim(candidate, change, rules, now);
    // null = nothing to send: told already, or another run holds it.
    return id === null ? null : this.deliver(candidate, change, interval, id, now);
  }

  private claim(
    candidate: NoticeCandidate,
    change: PriceChange,
    { maxAttempts, retryBaseHours, retryMaxHours }: RetryRules,
    now: Date,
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
      { maxAttempts, retryBaseHours, retryMaxHours },
      now,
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
