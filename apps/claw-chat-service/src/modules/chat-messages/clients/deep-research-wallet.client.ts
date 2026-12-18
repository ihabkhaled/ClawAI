import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { HttpMethod } from '@claw/shared-types';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DEEP_RESEARCH_WALLET_PATH } from '../constants/deep-research.constants';
import type { DeepResearchWalletFacts } from '../types/deep-research.types';

const count = z.number().int().nonnegative();

/** Only the figures the check reads; anything else auth sends is left out. */
const walletSchema = z.object({
  availableMicroUsd: count,
  purchasedMicroUsd: count,
  adminBypass: z.boolean(),
  meteringEnabled: z.boolean(),
  freeAllowance: z
    .object({
      limit: count.nullable(),
      used: count,
      remaining: count.nullable(),
      meterUsedPercent: z.number().nullable(),
    })
    .nullable()
    .optional(),
});

/**
 * Reads the user's credit wallet and free credit-model requests from auth-service, for the Deep research start
 * check. A read only: nothing is held, counted or deducted (the token chokepoint is untouched). It never throws: no
 * answer is `null`, and the caller then lets the start through, because a blip must not block every job and the
 * reservation at the write step stays the real gate.
 */
@Injectable()
export class DeepResearchWalletClient {
  private readonly logger = new Logger(DeepResearchWalletClient.name);

  constructor(@Optional() private readonly settings?: CachedSettingsReader) {}

  async read(userId: string): Promise<DeepResearchWalletFacts | null> {
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().AUTH_SERVICE_URL}${DEEP_RESEARCH_WALLET_PATH}/${encodeURIComponent(userId)}`,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: readChatSetting(
          this.settings,
          chatSettingsRegistry.settings.deepResearchStartTimeoutMs,
        ),
      });
      const parsed = response.ok ? walletSchema.safeParse(response.data) : null;
      if (parsed?.success !== true) {
        this.logger.warn(
          `read: auth-service wallet not usable (status ${String(response.status)}); the start is not refused for it`,
        );
        return null;
      }
      return parsed.data;
    } catch (error: unknown) {
      this.logger.warn(
        `read: auth-service wallet unreachable (${error instanceof Error ? error.message : 'error'}); the start is not refused for it`,
      );
      return null;
    }
  }
}
