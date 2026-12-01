import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENTITLEMENTS_ADAPTER, type EntitlementsAdapter } from '@claw/shared-entitlements';

import { RESEARCH_PLAN_LOOKUP_BUDGET_MS } from '../../../common/constants/research-run-budget.constants';
import { waitAtMost } from '../../../common/utilities/wait-at-most.utility';
import { MS_PER_DAY } from '../../governance/constants/research-governance.constants';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import { utcDayStart, utcMonthStart } from '../../governance/utilities/spend-cost.utility';
import { SPEECH_HOLD_TTL_MS, SPEECH_RETENTION_DAYS } from '../constants/media-speech.constants';
import { SpeechRefusal } from '../enums/speech-refusal.enum';
import { ResearchMediaTranscriptionRepository } from '../repositories/research-media-transcription.repository';
import { decideSpeech, speechPlanOf, unreadablePlan } from '../utilities/speech-budget.utility';
import type { PlanLimit } from '../../governance/types/research-governance.types';
import type {
  SpeechPlanFacts,
  SpeechReservation,
  SpeechSettlement,
} from '../types/media-speech.types';

/**
 * Whether the platform pays for one linked recording, decided BEFORE anything is downloaded, and the
 * record of what it then cost. Settings and plan allowances are database rows (research budgets
 * page). Fails closed: no readable plan or no writable record means no transcription.
 */
@Injectable()
export class SpeechAdmissionService {
  private readonly logger = new Logger(SpeechAdmissionService.name);

  constructor(
    private readonly settings: ResearchGovernanceSettingsService,
    private readonly jobs: ResearchMediaTranscriptionRepository,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  async reserve(userId: string, runId: string, now: Date): Promise<SpeechReservation> {
    const { settings, plans } = await this.settings.current();
    const plan = await this.planFacts(userId, plans);
    const window = {
      userId,
      monthStart: utcMonthStart(now),
      dayStart: utcDayStart(now),
      heldSince: new Date(now.getTime() - SPEECH_HOLD_TTL_MS),
    };
    try {
      return await this.jobs.openLocked({ userId, runId, window, startedAt: now }, (usage) =>
        decideSpeech({ enabled: settings.mediaTranscriptionEnabled, plan, usage }),
      );
    } catch (error) {
      this.logger.warn(
        `research.media reservation failed run=${runId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { allowed: false, reason: SpeechRefusal.UNAVAILABLE };
    }
  }

  /** Never throws: a row that cannot be closed keeps its hold until it expires. */
  async settle(id: string, settlement: SpeechSettlement): Promise<void> {
    const now = new Date();
    try {
      await this.jobs.close(id, settlement, now);
      await this.jobs.deleteStartedBefore(
        new Date(now.getTime() - SPEECH_RETENTION_DAYS * MS_PER_DAY),
      );
    } catch (error) {
      this.logger.warn(
        `research.media record not closed id=${id}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private async planFacts(userId: string, plans: readonly PlanLimit[]): Promise<SpeechPlanFacts> {
    try {
      const lookup = await waitAtMost(
        this.entitlements.getEntitlements(userId, { enforceTrial: false }),
        RESEARCH_PLAN_LOOKUP_BUDGET_MS,
      );
      return lookup.done ? speechPlanOf(lookup.value, plans) : unreadablePlan();
    } catch (error) {
      this.logger.warn(
        `research.media plan unreadable: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return unreadablePlan();
    }
  }
}
