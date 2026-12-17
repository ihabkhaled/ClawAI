import { HttpStatus, Injectable } from '@nestjs/common';

import { BusinessException } from '../../../common/errors/business.exception';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { SearchProviderService } from '../../search/services/search-provider.service';
import type { ProviderTryResult } from '../../search/types/search-provider-admin.types';
import type { ProviderHealthResult } from '../../search/types/search.types';
import type { SearchProvider } from '../../../generated/prisma';
import {
  VENDOR_TRY_MESSAGES,
  VENDOR_TRY_SAMPLE_MAX_CHARS,
  VENDOR_TRY_SNIPPET_MAX_CHARS,
} from '../constants/vendor-try-samples.constants';
import { VendorReadFailure } from '../types/vendor-read-error';
import {
  type VendorRow,
  VendorSkipReason,
  type VendorTryOutcome,
} from '../types/vendor-read.types';
import { trySampleFor } from '../utilities/try-sample.utility';
import { vendorQueryOf } from '../utilities/vendor-input.utility';
import { refusalOf } from '../utilities/vendor-refusal-detail.utility';
import { toVendorRow } from '../utilities/vendor-row.utility';
import { VendorReadService } from './vendor-read.service';

/**
 * The admin Try and Test of one provider row (ADR-309). A paid vendor row is proved with a safe sample for what it
 * reads, sent through the same read path a job uses (same checks, money hold, request and reading of the reply),
 * under its own tiny cap that is counted in the daily vendor spend. Any other row keeps the search adapter's path
 * with the fixed sentence or the admin's own search words. The admin's text is vetted like a job's input, and an
 * answer shows only fixed sentences and the first few excerpts, never a word of a raw error.
 */
@Injectable()
export class ProviderTryService {
  constructor(
    private readonly providers: SearchProviderService,
    private readonly vendor: VendorReadService,
  ) {}

  async tryOut(id: string, sample?: string): Promise<ProviderTryResult> {
    const provider = await this.providers.loadOrThrow(id);
    const row = toVendorRow(provider);
    if (row === null) {
      return this.providers.tryOut(id, this.searchWords(sample));
    }
    const prepared = this.sampleOf(row, sample);
    return this.readSample(provider, row, prepared.input, prepared.shown);
  }

  /**
   * A mapped vendor row is tested with the same sample read (a few thousandths of a cent to a cent, counted); an
   * actor row keeps the free key check, because a run is never started to test (and a Try is the way to prove it).
   */
  async test(id: string): Promise<ProviderHealthResult> {
    const provider = await this.providers.loadOrThrow(id);
    const row = toVendorRow(provider);
    if (row?.actor !== null) {
      return this.providers.testConnection(id);
    }
    return this.providers.testConnection(id, async (current) => {
      const prepared = this.sampleOf(row, undefined);
      const tried = await this.readSample(current, row, prepared.input, prepared.shown);
      return tried.ok
        ? { healthy: true, latencyMs: tried.latencyMs }
        : { healthy: false, latencyMs: tried.latencyMs, errorMessage: tried.errorMessage };
    });
  }

  /** The admin's search words, vetted like a job's, or undefined for the fixed sentence. */
  private searchWords(sample: string | undefined): string | undefined {
    const typed = sample?.trim() ?? '';
    if (typed === '') {
      return undefined;
    }
    const words = typed.length > VENDOR_TRY_SAMPLE_MAX_CHARS ? null : vendorQueryOf(typed);
    return words ?? this.refuse();
  }

  private sampleOf(row: VendorRow, sample: string | undefined): { shown: string; input: string } {
    return trySampleFor(row.what, row.platform, sample) ?? this.refuse();
  }

  private refuse(): never {
    throw new BusinessException(
      'research.search_provider.try_sample_invalid',
      ResearchErrorCode.CONFIG_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }

  private async readSample(
    provider: SearchProvider,
    row: VendorRow,
    input: string,
    shown: string,
  ): Promise<ProviderTryResult> {
    const started = Date.now();
    const finish = (message: string): ProviderTryResult => ({
      ok: false,
      latencyMs: Date.now() - started,
      query: shown,
      results: [],
      errorMessage: message,
      reason: message,
    });
    const context = await this.providers.buildContext(provider);
    if ((context.credentials.apiKey ?? '') === '') {
      return finish(VENDOR_TRY_MESSAGES.keyMissing);
    }
    const tried = await this.vendor.tryCall({ row, provider }, input);
    const { result } = tried.outcome;
    if (result === null) {
      return finish(this.messageOf(tried));
    }
    return {
      ok: true,
      latencyMs: Date.now() - started,
      query: shown,
      results: result.items.map((item) => ({
        title: item.title ?? item.author ?? item.url ?? row.name,
        url: item.url ?? '',
        snippet: item.text === undefined ? null : item.text.slice(0, VENDOR_TRY_SNIPPET_MAX_CHARS),
      })),
    };
  }

  /** A fixed sentence for why a row did not deliver; nothing of the vendor's reply or of an error. */
  private messageOf(tried: VendorTryOutcome): string {
    switch (tried.outcome.skipped) {
      case VendorSkipReason.JOB_CAP:
      case VendorSkipReason.DAY_CAP: {
        return VENDOR_TRY_MESSAGES.cap;
      }
      case VendorSkipReason.CAP_UNREADABLE: {
        return VENDOR_TRY_MESSAGES.counter;
      }
      case VendorSkipReason.OUT_OF_CREDIT: {
        return VENDOR_TRY_MESSAGES.credit;
      }
      case VendorSkipReason.NOT_PUBLIC: {
        return VENDOR_TRY_MESSAGES.notPublic;
      }
      default: {
        return this.failureMessage(tried.failure, tried.detail);
      }
    }
  }

  /** The sentence for a failure, with the status and kind of refusal the vendor named (never its text) when it gave one. */
  private failureMessage(failure: VendorReadFailure | null, detail: string | undefined): string {
    const base = this.failureSentence(failure);
    const refusal = refusalOf(detail);
    return refusal === null
      ? base
      : `${this.refusalSentence(refusal.status, base)} (${refusal.text})`;
  }

  private refusalSentence(status: number, base: string): string {
    if (status === 404) {
      return VENDOR_TRY_MESSAGES.notFound;
    }
    if (status === 400 || status === 422) {
      return VENDOR_TRY_MESSAGES.badInput;
    }
    return status >= 500 ? VENDOR_TRY_MESSAGES.vendorError : base.replace(/\.$/u, '');
  }

  private failureSentence(failure: VendorReadFailure | null): string {
    switch (failure) {
      case VendorReadFailure.REJECTED:
      case VendorReadFailure.BLOCKED: {
        return VENDOR_TRY_MESSAGES.rejected;
      }
      case VendorReadFailure.RATE_LIMITED: {
        return VENDOR_TRY_MESSAGES.rate;
      }
      case VendorReadFailure.TIMED_OUT: {
        return VENDOR_TRY_MESSAGES.slow;
      }
      case VendorReadFailure.UNREADABLE:
      case VendorReadFailure.TOO_LARGE: {
        return VENDOR_TRY_MESSAGES.unreadable;
      }
      default: {
        return VENDOR_TRY_MESSAGES.failed;
      }
    }
  }
}
