import { Injectable } from '@nestjs/common';

import { HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD } from '../constants/highlight-models.constants';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { highlightUtcDayStart } from '../utilities/highlight-utc-day.utility';

/**
 * The policy's daily ceiling on what the platform pays for Highlight Studio. A call of unknown cost
 * counts at a fixed figure, never zero. It is checked before a call, so calls already in flight may
 * pass it by their own cost.
 */
@Injectable()
export class HighlightPlatformBudgetService {
  constructor(private readonly calls: HighlightModelCallRepository) {}

  async isSpent(budgetMicroUsd: number): Promise<boolean> {
    const spent = await this.calls.platformSpendSince(highlightUtcDayStart(new Date()));
    const total =
      spent.knownMicroUsd + BigInt(spent.unknownCalls) * HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD;
    return total >= BigInt(budgetMicroUsd);
  }
}
