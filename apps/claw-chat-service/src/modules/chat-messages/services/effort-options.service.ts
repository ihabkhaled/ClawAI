import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { ModelCapabilityClient } from '../clients/model-capability.client';
import { PICKABLE_EFFORTS } from '../constants/turn-effort.constants';
import type { EffortOptions } from '../types/effort-options.types';
import {
  defaultSentLevel,
  selectableEfforts,
  sentLevelsByPick,
} from '../utilities/turn-effort.utility';

/** Answers the composer: is the effort choice on, and which levels does the picked model take. */
@Injectable()
export class EffortOptionsService {
  constructor(
    private readonly capabilities: ModelCapabilityClient,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  async resolve(provider?: string, model?: string): Promise<EffortOptions> {
    if (!readChatSetting(this.settings, chatSettingsRegistry.settings.effortEnabled)) {
      return { enabled: false, levels: [] };
    }
    if (provider === undefined || model === undefined) {
      return { enabled: true, levels: PICKABLE_EFFORTS };
    }
    const supported = await this.capabilities.resolveEffortValues(provider, model);
    const byDefault = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.lowestEffortByDefault,
    );
    return {
      enabled: true,
      levels: selectableEfforts(supported),
      applied: sentLevelsByPick(provider, supported),
      defaultLevel: byDefault ? defaultSentLevel(provider, supported) : null,
    };
  }
}
