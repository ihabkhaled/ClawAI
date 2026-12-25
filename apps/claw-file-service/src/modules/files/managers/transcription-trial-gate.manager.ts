import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  findTrialRefusal,
} from '@claw/shared-entitlements';

import {
  TRANSCRIPTION_ACCOUNT_UNREADABLE,
  TRANSCRIPTION_TRIAL_OVER_MESSAGE,
} from '../constants/transcription-trial-gate.constants';
import { type TranscriptionTrialRefusal } from '../types/transcription-trial-gate.types';

/**
 * Asked once before NEW paid transcription for a user (upload job, video sound track, the
 * stateless read). Never between two attempts of a running job. The platform-paid walks
 * (Live, Highlight, research) are refused where their own work starts, not here.
 */
@Injectable()
export class TranscriptionTrialGateManager {
  private readonly logger = new Logger(TranscriptionTrialGateManager.name);

  constructor(@Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter) {}

  async refusalFor(userId: string): Promise<TranscriptionTrialRefusal | null> {
    return this.ask(userId, { creditPays: true });
  }

  /** Before a call that takes no credit hold (our own speech container): bought credit does not count. */
  async unheldRefusalFor(userId: string): Promise<TranscriptionTrialRefusal | null> {
    return this.ask(userId);
  }

  private async ask(
    userId: string,
    options?: { creditPays: boolean },
  ): Promise<TranscriptionTrialRefusal | null> {
    try {
      const refusal = await findTrialRefusal(this.entitlements, userId, options);
      if (refusal === null) return null;
      this.logger.log(`refusalFor: user=${userId} code=${refusal.errorCode}`);
      return {
        code: refusal.errorCode,
        message: TRANSCRIPTION_TRIAL_OVER_MESSAGE,
        status: refusal.status,
        reasonCode: 'PLAN_TRIAL_EXPIRED',
      };
    } catch (error: unknown) {
      this.logger.warn(
        `refusalFor: unreadable for user=${userId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return TRANSCRIPTION_ACCOUNT_UNREADABLE;
    }
  }
}
