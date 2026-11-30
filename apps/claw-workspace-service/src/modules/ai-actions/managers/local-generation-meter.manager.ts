import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  EntitlementsRequestError,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import { estimateTextTokens } from '@claw/shared-utilities';

import { BusinessException } from '../../../common/errors/business.exception';
import { AI_ACTION_FALLBACK_LOCAL_PROVIDER } from '../constants/ai-action-prompts.constants';
import type { LocalGenerationInput, OllamaGenerateOutput } from '../types/ai-action.types';
import { assertTokenQuotaRoom } from '../utilities/token-quota.utility';

/**
 * A local (Ollama) workspace action spends the user's token allowance like a local chat reply (owner decision
 * 2026-11-30): checked before the call, counted after it. No credit: the model runs on the operator's hardware.
 * Cloud actions are checked and counted inside chat-service's internal generate.
 */
@Injectable()
export class LocalGenerationMeterManager {
  private readonly logger = new Logger(LocalGenerationMeterManager.name);

  constructor(@Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter) {}

  async run(
    input: LocalGenerationInput,
    generate: () => Promise<OllamaGenerateOutput>,
  ): Promise<OllamaGenerateOutput> {
    const { quota } = await this.resolve(input.userId);
    const promptTokens = estimateTextTokens(input.prompt);
    assertTokenQuotaRoom(quota, promptTokens);
    const result = await generate();
    await this.record(input, result, promptTokens);
    return result;
  }

  // Fails closed, as chat's quota gate does: an unreadable allowance generates nothing.
  private async resolve(userId: string): Promise<UserEntitlements> {
    try {
      return await this.entitlements.getEntitlements(userId);
    } catch (error: unknown) {
      if (error instanceof EntitlementsRequestError) {
        throw new BusinessException(error.message, error.errorCode, error.status);
      }
      throw new BusinessException(
        'Entitlements are temporarily unavailable',
        'ENTITLEMENTS_UNAVAILABLE',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  // The answer exists already, so a failed record is logged, never thrown.
  private async record(
    input: LocalGenerationInput,
    result: OllamaGenerateOutput,
    promptTokens: number,
  ): Promise<void> {
    try {
      await this.entitlements.finalizeQuota({
        userId: input.userId,
        planId: null,
        estimatedTokens: 0,
        inputTokens: result.promptEvalCount ?? promptTokens,
        outputTokens: result.evalCount ?? estimateTextTokens(result.content),
        provider: AI_ACTION_FALLBACK_LOCAL_PROVIDER,
        model: input.model,
      });
    } catch (error: unknown) {
      this.logger.warn(
        `record: local usage not counted for model=${input.model} - ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }
}
