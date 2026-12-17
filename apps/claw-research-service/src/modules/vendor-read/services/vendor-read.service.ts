import { randomUUID } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';

import { CREDIT_OUT_VALIDATION_ERROR } from '../../search/constants/search-provider-audit.constants';
import { SearchProviderRepository } from '../../search/repositories/search-provider.repository';
import { SearchProviderCreditService } from '../../search/services/search-provider-credit.service';
import { SearchProviderService } from '../../search/services/search-provider.service';
import { ActorRunClient } from '../clients/actor-run.client';
import { MappedReadClient } from '../clients/mapped-read.client';
import {
  PlatformReadKind,
  PlatformReadMode,
  type VendorPlatform,
} from '../enums/platform-read-kind.enum';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import {
  type VendorCallOutcome,
  type VendorCallResult,
  type VendorRow,
  type VendorRowEntry,
  VendorSkipReason,
  type VendorTryOutcome,
} from '../types/vendor-read.types';
import { VENDOR_TRY_JOB_PREFIX } from '../constants/vendor-try-samples.constants';
import { limitedForTry } from '../utilities/try-limits.utility';
import { redditPostParts } from '../utilities/reddit-post-link.utility';
import { extractVendorItems } from '../utilities/vendor-items.utility';
import { toVendorRow } from '../utilities/vendor-row.utility';
import { VendorReadSettingsService } from './vendor-read-settings.service';
import { VendorSpendService } from './vendor-spend.service';

/**
 * Calls vendor rows, for Deep research jobs only (ADR-309). It owns the order of checks for one call: the platform
 * switch, then the money hold (job, day, Facebook's own pair), then the call, then the settlement with the charge
 * the vendor reported. A failed call never fails the job: it is a skip with a reason, and an out-of-credit answer
 * switches the row off so nothing keeps asking an empty account.
 */
@Injectable()
export class VendorReadService {
  private readonly logger = new Logger(VendorReadService.name);

  constructor(
    private readonly repository: SearchProviderRepository,
    private readonly providers: SearchProviderService,
    private readonly settings: VendorReadSettingsService,
    private readonly spend: VendorSpendService,
    private readonly actors: ActorRunClient,
    private readonly mapped: MappedReadClient,
    @Optional() private readonly credit?: SearchProviderCreditService,
  ) {}

  /** The usable vendor rows for a platform and mode, in priority order; none when the platform is switched off. */
  async rowsFor(platform: VendorPlatform, mode: PlatformReadMode): Promise<VendorRowEntry[]> {
    if (!this.settings.platformEnabled(platform)) {
      return [];
    }
    const entries: VendorRowEntry[] = [];
    for (const provider of await this.repository.findEnabledVendorRows()) {
      const row = toVendorRow(provider);
      if (row?.platform === platform && row.mode === mode) {
        entries.push({ row, provider });
      }
    }
    return entries;
  }

  /**
   * One vendor call: `input` is the search words or the public link, already vetted by the caller. `jobId` is the
   * Deep research job the money is counted against; it is never sent to a vendor.
   */
  async call(
    entry: VendorRowEntry,
    jobId: string,
    input: string,
    signal?: AbortSignal,
  ): Promise<VendorCallOutcome> {
    return (await this.callChecked(entry, jobId, input, signal, false)).outcome;
  }

  /**
   * One admin Try or Test of a vendor row: the very same call a job makes (same checks, same money hold, same
   * request, same reading of the reply), with three differences. The row is cut to its own tiny cap and item count
   * (registry settings), the money is counted against a fresh one-off id so the day counter and the platform caps
   * still see it, and the platform switch is not asked: an admin proves a row before turning its platform on.
   * Chat research never reaches this: only the admin routes call it.
   */
  async tryCall(
    entry: VendorRowEntry,
    input: string,
    signal?: AbortSignal,
  ): Promise<VendorTryOutcome> {
    const limited = limitedForTry(entry, this.settings.tryLimits());
    if (limited === null) {
      return {
        outcome: { skipped: VendorSkipReason.JOB_CAP, result: null, costMicroUsd: 0 },
        failure: null,
      };
    }
    return this.callChecked(
      limited,
      `${VENDOR_TRY_JOB_PREFIX}${randomUUID()}`,
      input,
      signal,
      true,
    );
  }

  private async callChecked(
    entry: VendorRowEntry,
    jobId: string,
    input: string,
    signal: AbortSignal | undefined,
    skipPlatformSwitch: boolean,
  ): Promise<VendorTryOutcome> {
    const { row } = entry;
    const refusal = this.refusalOf(row, input, skipPlatformSwitch);
    if (refusal !== null) {
      return {
        outcome: { skipped: refusal, result: null, costMicroUsd: 0 },
        failure: null,
      };
    }
    const held = await this.spend.reserve(jobId, row.platform, row.reserveMicroUsd);
    if (typeof held === 'string') {
      return { outcome: { skipped: held, result: null, costMicroUsd: 0 }, failure: null };
    }
    try {
      const result = await this.fetchItems(entry, input, signal);
      await this.spend.settle(held, result.costMicroUsd);
      return {
        outcome: { skipped: null, result, costMicroUsd: result.costMicroUsd },
        failure: null,
      };
    } catch (error) {
      const failure = error instanceof VendorReadError ? error : null;
      // A run that was started may still have been charged: book what the vendor reports, else give the hold back.
      const booked = failure?.costMicroUsd ?? 0;
      await this.spend.settle(held, booked);
      return {
        outcome: {
          skipped: await this.skipOf(entry, failure),
          result: null,
          costMicroUsd: booked,
        },
        failure: failure?.failure ?? null,
        ...(failure === null ? {} : { detail: failure.message }),
      };
    }
  }

  /** Why a call is not made before any money is held, or null. */
  private refusalOf(
    row: VendorRow,
    input: string,
    skipPlatformSwitch: boolean,
  ): VendorSkipReason | null {
    if (!skipPlatformSwitch && !this.settings.platformEnabled(row.platform)) {
      return VendorSkipReason.PLATFORM_OFF;
    }
    return row.what === PlatformReadKind.REDDIT_POST && redditPostParts(input) === null
      ? VendorSkipReason.NOT_PUBLIC
      : null;
  }

  /** The vendor request and the reading of its reply. Throws a `VendorReadError` carrying any charge already incurred. */
  private async fetchItems(
    entry: VendorRowEntry,
    input: string,
    signal: AbortSignal | undefined,
  ): Promise<VendorCallResult> {
    const { row, provider } = entry;
    const call = this.settings.call();
    const context = await this.providers.buildContext(provider);
    const key = context.credentials.apiKey ?? '';
    if (key.length === 0) {
      throw new VendorReadError(VendorReadFailure.BLOCKED, 'Vendor key is missing');
    }
    const limit = Math.min(call.resultsPerPlatform, row.spec.maxItems);
    const { body, cost } =
      row.actor === null
        ? await this.readMapped(entry, key, input, limit, signal)
        : await this.runActor(entry, key, input, limit, signal);
    const items = extractVendorItems(
      body,
      { ...row.spec, maxItems: limit },
      { textMaxChars: call.textMaxChars },
    );
    if (items === null) {
      throw new VendorReadError(
        VendorReadFailure.UNREADABLE,
        'Vendor answer was not readable',
        cost,
      );
    }
    return { items, costMicroUsd: cost };
  }

  private async readMapped(
    entry: VendorRowEntry,
    key: string,
    input: string,
    limit: number,
    signal: AbortSignal | undefined,
  ): Promise<{ body: unknown; cost: number }> {
    const { row } = entry;
    const reddit = row.what === PlatformReadKind.REDDIT_POST ? redditPostParts(input) : null;
    const body = await this.readMappedBody(entry, key, input, limit, signal, reddit);
    return { body, cost: row.reserveMicroUsd };
  }

  /** A mapped call that timed out or answered with something unreadable may still have been billed: it books the flat price. */
  private async readMappedBody(
    entry: VendorRowEntry,
    key: string,
    input: string,
    limit: number,
    signal: AbortSignal | undefined,
    reddit: { subreddit: string; postId: string } | null,
  ): Promise<unknown> {
    const { provider } = entry;
    try {
      return await this.mapped.read(
        provider.publicConfig,
        provider.baseUrl,
        key,
        reddit === null ? input : reddit.postId,
        limit,
        Math.min(provider.timeoutMs, this.settings.call().runTimeoutSeconds * 1_000),
        signal,
        reddit === null ? undefined : { subreddit: reddit.subreddit },
      );
    } catch (error) {
      const billed =
        error instanceof VendorReadError &&
        (error.failure === VendorReadFailure.TIMED_OUT ||
          error.failure === VendorReadFailure.UNREADABLE ||
          error.failure === VendorReadFailure.TOO_LARGE);
      throw billed
        ? new VendorReadError(error.failure, error.message, entry.row.reserveMicroUsd)
        : error;
    }
  }

  private async runActor(
    entry: VendorRowEntry,
    key: string,
    input: string,
    limit: number,
    signal: AbortSignal | undefined,
  ): Promise<{ body: unknown; cost: number }> {
    const { row } = entry;
    const call = this.settings.call();
    const run = await this.actors.run(
      key,
      row.actor as NonNullable<typeof row.actor>,
      input,
      {
        runTimeoutSeconds: call.runTimeoutSeconds,
        pollIntervalMs: call.pollIntervalMs,
        callTimeoutMs: call.callTimeoutMs,
        limit,
      },
      signal,
    );
    if (run.costMicroUsd > row.reserveMicroUsd) {
      this.logger.warn(`vendor charge above the row cap row=${row.name} cap-breach`);
    }
    return { body: run.items, cost: run.costMicroUsd };
  }

  private async skipOf(
    entry: VendorRowEntry,
    failure: VendorReadError | null,
  ): Promise<VendorSkipReason> {
    this.logger.warn(
      `vendor read skipped row=${entry.row.name} platform=${entry.row.platform} failure=${failure?.failure ?? 'UNKNOWN'}`,
    );
    if (failure?.failure === VendorReadFailure.OUT_OF_CREDIT) {
      await this.switchOff(entry);
      return VendorSkipReason.OUT_OF_CREDIT;
    }
    return VendorSkipReason.FAILED;
  }

  /** Out of credit: the row is switched off and the time is kept, so an admin sees why. Never throws. */
  private async switchOff(entry: VendorRowEntry): Promise<void> {
    this.logger.error(
      `ADMIN NOTICE: vendor row "${entry.row.name}" is out of credit and was switched off`,
    );
    // The mark, the audit line and the one admin notice per vendor outage (never throws), before the row is switched off.
    await this.credit?.markExhausted(entry.provider);
    try {
      await this.repository.update(entry.provider.id, {
        enabled: false,
        creditExhaustedAt: new Date(),
        validationError: CREDIT_OUT_VALIDATION_ERROR,
      });
    } catch {
      this.logger.warn('vendor row could not be switched off');
    }
  }
}
