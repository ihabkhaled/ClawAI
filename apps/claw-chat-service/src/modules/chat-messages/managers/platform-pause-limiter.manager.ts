import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';

/**
 * How many answers may wait on a connect or approval card at once. A waiting answer runs inside the handler of its
 * queue message, which is acknowledged only at the end, and a server takes a fixed number of unacknowledged messages:
 * cards nobody answers must not be able to fill them. Counted per user and per server (this process); over either
 * limit the turn answers at once without the platform. Both limits are registry settings.
 */
@Injectable()
export class PlatformPauseLimiter {
  private readonly perUser = new Map<string, number>();
  private total = 0;

  constructor(@Optional() private readonly settings?: CachedSettingsReader) {}

  /** A slot for one waiting answer, or null when the user or the server already has as many as allowed. Release it once. */
  enter(userId: string): (() => void) | null {
    const { platformPausesPerUser, platformPausesPerReplica } = chatSettingsRegistry.settings;
    const mine = this.perUser.get(userId) ?? 0;
    if (
      mine >= readChatSetting(this.settings, platformPausesPerUser) ||
      this.total >= readChatSetting(this.settings, platformPausesPerReplica)
    ) {
      return null;
    }
    this.perUser.set(userId, mine + 1);
    this.total += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.total -= 1;
      const left = (this.perUser.get(userId) ?? 1) - 1;
      if (left <= 0) this.perUser.delete(userId);
      else this.perUser.set(userId, left);
    };
  }
}
