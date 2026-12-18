import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { modelMatchKey } from '@claw/shared-utilities';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DEEP_RESEARCH_SPEED_SHORTEST_ANSWER_TOKENS } from '../constants/deep-research.constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { medianTokensPerSecond } from '../utilities/deep-research-preflight.utility';

/**
 * How fast a model streams, measured from this service's own stored answers (output tokens over the provider call's
 * wall time): the one speed figure chat-service holds, because the model catalogue's latency class never reaches it.
 * Null when too few long answers exist to say. The answer is kept for a while so the start check does not read the
 * message table on every look. Never throws: an unknown speed is no warning, not a refusal.
 */
@Injectable()
export class ModelSpeedManager {
  private static readonly cache = new Map<string, { value: number | null; expiresAt: number }>();

  constructor(
    private readonly messages: ChatMessagesRepository,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** Test-only reset of the process-wide measurements. */
  static forgetAll(): void {
    ModelSpeedManager.cache.clear();
  }

  async tokensPerSecond(provider: string, model: string): Promise<number | null> {
    const key = modelMatchKey(provider, model);
    const hit = ModelSpeedManager.cache.get(key);
    if (hit !== undefined && hit.expiresAt > Date.now()) {
      return hit.value;
    }
    const s = chatSettingsRegistry.settings;
    const take = readChatSetting(this.settings, s.deepResearchSpeedSamples);
    let value: number | null = null;
    try {
      const samples = await this.messages.recentSpeedSamples(
        provider,
        model,
        DEEP_RESEARCH_SPEED_SHORTEST_ANSWER_TOKENS,
        take,
      );
      value = samples.length < Math.ceil(take / 2) ? null : medianTokensPerSecond(samples);
    } catch {
      value = null;
    }
    ModelSpeedManager.cache.set(key, {
      value,
      expiresAt: Date.now() + readChatSetting(this.settings, s.deepResearchSpeedCacheMs),
    });
    return value;
  }
}
