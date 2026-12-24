import { Logger } from '@nestjs/common';
import { TOKENS_PER_PRICING_UNIT } from '@claw/shared-constants';
import { HttpMethod } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import {
  PROVIDER_RATE_PATH_PREFIX,
  PROVIDER_RATE_TIMEOUT_MS,
} from '../constants/provider-credit.constants';
import {
  UNBILLED_THINKING_PATH,
  UNBILLED_THINKING_TIMEOUT_MS,
} from '../constants/unbilled-thinking.constants';
import type { UnbilledThinkingCall } from '../types/unbilled-thinking.types';
import { normalizePaygProvider } from '../utilities/payg-metering.utility';

const rate = z.number().int().nonnegative().nullable().optional();

const rateCardSchema = z.object({
  inputPerMillionMicroUsd: rate,
  outputPerMillionMicroUsd: rate,
  reasoningPerMillionMicroUsd: rate,
  longContextThresholdTokens: rate,
  longContextOutputPerMillionMicroUsd: rate,
  isPriced: z.boolean(),
  isFallbackRate: z.boolean().default(false),
});

/**
 * Records hidden thinking the provider billed the platform, with what it cost.
 *
 * Nothing here reserves, settles, counts or charges: the record is the only effect. It never throws,
 * because the user's answer must not depend on it.
 */
export class UnbilledThinkingClient {
  private readonly logger = new Logger(UnbilledThinkingClient.name);

  async record(call: UnbilledThinkingCall): Promise<void> {
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().AUTH_SERVICE_URL}${UNBILLED_THINKING_PATH}`,
        method: HttpMethod.POST,
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: {
          userId: call.userId,
          provider: call.provider,
          model: call.model,
          thinkingTokens: call.thinkingTokens,
          estimatedCostMicroUsd: await this.estimateCostMicroUsd(call),
          context: call.context,
          answered: call.answered,
        },
        timeoutMs: UNBILLED_THINKING_TIMEOUT_MS,
      });
      if (!response.ok) {
        this.logger.warn(`record: auth answered ${String(response.status)}, thinking not recorded`);
      }
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`record: thinking not recorded (${reason})`);
    }
  }

  /**
   * At the model's own published output price, plus its input price when the platform paid the prompt too.
   * Null when a price it needs is missing: unknown is never zero.
   */
  private async estimateCostMicroUsd(call: UnbilledThinkingCall): Promise<number | null> {
    try {
      const provider = encodeURIComponent(normalizePaygProvider(call.provider));
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().ROUTING_SERVICE_URL}${PROVIDER_RATE_PATH_PREFIX}/${provider}/${encodeURIComponent(call.model)}`,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: PROVIDER_RATE_TIMEOUT_MS,
      });
      const card = response.ok ? rateCardSchema.safeParse(response.data) : undefined;
      return card?.success !== true || !card.data.isPriced || card.data.isFallbackRate
        ? null
        : this.costAt(card.data, call);
    } catch {
      return null;
    }
  }

  private costAt(data: z.infer<typeof rateCardSchema>, call: UnbilledThinkingCall): number | null {
    const threshold = data.longContextThresholdTokens ?? 0;
    const output =
      threshold > 0 && call.promptTokens > threshold
        ? (data.longContextOutputPerMillionMicroUsd ?? data.outputPerMillionMicroUsd)
        : data.outputPerMillionMicroUsd;
    const perMillion = data.reasoningPerMillionMicroUsd ?? output;
    const inputPerMillion = call.promptPaidByPlatform === true ? data.inputPerMillionMicroUsd : 0;
    return typeof perMillion !== 'number' || typeof inputPerMillion !== 'number'
      ? null
      : Math.ceil(
          (call.thinkingTokens * perMillion + call.promptTokens * inputPerMillion) /
            TOKENS_PER_PRICING_UNIT,
        );
  }
}
