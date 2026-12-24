import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import {
  type HighlightAdminPolicyView,
  HighlightErrorCode,
  type HighlightPolicySettings,
} from '@claw/shared-types';

import { PlatformModelChoiceProblem } from '../../../model-choice/enums/platform-model-choice-problem.enum';
import { PlatformModelChoiceService } from '../../../model-choice/services/platform-model-choice.service';
import type { PlatformModelChoiceRefusal } from '../../../model-choice/types/platform-model-choice.types';
import {
  HIGHLIGHT_DEFAULT_CANDIDATES_PER_CLIP,
  HIGHLIGHT_DEFAULT_FREE_DAILY_BUDGET_MICRO_USD,
  HIGHLIGHT_DEFAULT_FREE_UPLOAD_SHARE_PERCENT,
  HIGHLIGHT_DEFAULT_MAX_CANDIDATES,
  HIGHLIGHT_DEFAULT_MAX_OPEN_UPLOAD_BYTES_PER_USER,
  HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
  HIGHLIGHT_DEFAULT_OPEN_PUBLICATIONS_PER_USER,
  HIGHLIGHT_DEFAULT_PARTIAL_UPLOAD_RETENTION_HOURS,
  HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY,
  HIGHLIGHT_DEFAULT_PROVIDER_WORD_MIN_MATCH_PERCENT,
  HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS,
  HIGHLIGHT_DEFAULT_SCHEDULE_LATE_LEAD_MINUTES,
  HIGHLIGHT_DEFAULT_SCHEDULE_MAX_DAYS_AHEAD,
  HIGHLIGHT_DEFAULT_SCHEDULE_MAX_GAP_MINUTES,
  HIGHLIGHT_DEFAULT_SCHEDULE_MIN_LEAD_MINUTES,
  HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB,
  HIGHLIGHT_DEFAULT_TIKTOK_DAILY_POSTS,
  HIGHLIGHT_DEFAULT_TIKTOK_GAP_MINUTES,
  HIGHLIGHT_DEFAULT_TIKTOK_HELD_BYTES,
  HIGHLIGHT_DEFAULT_TIKTOK_LATE_GRACE_MINUTES,
  HIGHLIGHT_DEFAULT_TIKTOK_MAX_ACCOUNTS,
  HIGHLIGHT_DEFAULT_TIKTOK_MAX_GAP_MINUTES,
  HIGHLIGHT_DEFAULT_TIKTOK_MAX_HOLD_HOURS,
  HIGHLIGHT_DEFAULT_TIKTOK_PENDING_POSTS,
  HIGHLIGHT_DEFAULT_TIKTOK_POST_ATTEMPTS,
  HIGHLIGHT_DEFAULT_TIKTOK_PROCESSING_HOURS,
  HIGHLIGHT_DEFAULT_TIKTOK_PULL_URL_MINUTES,
  HIGHLIGHT_DEFAULT_TIKTOK_RETRY_MINUTES,
  HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD,
  HIGHLIGHT_DEFAULT_UPLOADS_PER_DAY_FLOOR,
  HIGHLIGHT_DEFAULT_YOUTUBE_MAX_ACCOUNTS,
} from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_DEFAULT_FAILED_UPLOAD_RETENTION_HOURS } from '../../contracts/constants/highlight-retry.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { highlightFreeOpenUploadMaxBytes } from '../../contracts/utilities/highlight-upload-limit.utility';
import { HIGHLIGHT_POLICY_BOUNDS } from '../constants/highlight-policy-bounds.constants';
import { HIGHLIGHT_POLICY_MODEL_ERROR_CODES } from '../constants/highlight-policy-model-errors.constants';
import { HIGHLIGHT_POLICY_ERROR_LIMIT } from '../constants/highlight-policy-schema.constants';
import { HighlightPolicyRepository } from '../repositories/highlight-policy.repository';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';
import type {
  HighlightPolicyRollback,
  HighlightPolicyWrite,
  NewHighlightPolicyVersion,
  StoredHighlightPolicyVersion,
} from '../types/highlight-policy.types';
import { highlightPolicyChains } from '../utilities/highlight-policy-chains.utility';

/**
 * Admin writes. Versions are immutable: a change and a rollback each write a NEW row with the
 * admin's id, which is the audit record. The config holds no secret. A saved model chain is checked
 * against its connector and the model catalog (rules/71); reading a stored version never is.
 */
@Injectable()
export class HighlightPolicyAdminService {
  private readonly logger = new Logger(HighlightPolicyAdminService.name);

  constructor(
    private readonly repository: HighlightPolicyRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    private readonly modelChoice: PlatformModelChoiceService,
  ) {}

  async current(): Promise<HighlightAdminPolicyView> {
    const row = await this.repository.findActive();
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE);
    const parsed = highlightPolicySchema.safeParse(row.config);
    if (!parsed.success) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_INVALID);
    return this.toView(row, parsed.data);
  }

  async update(input: HighlightPolicyWrite): Promise<HighlightAdminPolicyView> {
    const config = this.parse(input.config);
    this.refuse(
      await this.modelChoice.refusalOf(highlightPolicyChains(config, await this.savedConfig())),
    );
    return this.activate({
      config,
      note: input.note,
      createdBy: input.adminId,
      expectedActiveVersion: input.baseVersion,
    });
  }

  async rollback(input: HighlightPolicyRollback): Promise<HighlightAdminPolicyView> {
    const source = await this.repository.findVersion(input.version);
    if (source === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    const config = this.parse(source.config);
    // A saved version is not asked about again, but it may not bring back a wrong request style.
    this.refuse(this.modelChoice.styleRefusalOf(highlightPolicyChains(config, null)));
    return this.activate({
      config,
      note: `Rollback to version ${String(input.version)}`,
      createdBy: input.adminId,
      expectedActiveVersion: null,
    });
  }

  /** What the active version holds. Unreadable means every chain entry counts as new. */
  private async savedConfig(): Promise<HighlightPolicySettings | null> {
    const parsed = highlightPolicySchema.safeParse((await this.repository.findActive())?.config);
    return parsed.success ? parsed.data : null;
  }

  private refuse(refusal: PlatformModelChoiceRefusal | null): void {
    if (refusal === null) return;
    const code = HIGHLIGHT_POLICY_MODEL_ERROR_CODES[refusal.problem];
    if (refusal.problem === PlatformModelChoiceProblem.CATALOG_UNAVAILABLE) {
      throw new HighlightError(code);
    }
    throw new BadRequestException({
      message: code,
      errorCode: code,
      errors: refusal.fields.map((field) => ({ field, message: code })),
    });
  }

  private parse(config: unknown): HighlightPolicySettings {
    const parsed = highlightPolicySchema.safeParse(config);
    if (parsed.success) return parsed.data;
    throw new BadRequestException({
      message: HighlightErrorCode.HIGHLIGHT_POLICY_INVALID,
      errorCode: HighlightErrorCode.HIGHLIGHT_POLICY_INVALID,
      errors: parsed.error.issues.slice(0, HIGHLIGHT_POLICY_ERROR_LIMIT).map((found) => ({
        field: found.path.join('.') || '<root>',
        message: found.message,
      })),
    });
  }

  private async activate(input: NewHighlightPolicyVersion): Promise<HighlightAdminPolicyView> {
    const row = await this.repository.createAndActivate(input);
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_CHANGED);
    this.policy.invalidate();
    this.logger.log(`policy version ${String(row.version)} activated by admin ${input.createdBy}`);
    return this.toView(row, input.config);
  }

  private toView(
    row: StoredHighlightPolicyVersion,
    config: HighlightPolicySettings,
  ): HighlightAdminPolicyView {
    return {
      version: row.version,
      config,
      bounds: HIGHLIGHT_POLICY_BOUNDS,
      defaults: this.defaultsFor(config),
      note: row.note,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** What the admin sees for a setting this version does not name. */
  private defaultsFor(config: HighlightPolicySettings): HighlightAdminPolicyView['defaults'] {
    return {
      platformFreeDailyBudgetMicroUsd: HIGHLIGHT_DEFAULT_FREE_DAILY_BUDGET_MICRO_USD,
      probesPerUserPerDay: HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY,
      resultRetentionHours: HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS,
      maxUploadBytes: HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
      maxOpenUploadBytesPerUser: HIGHLIGHT_DEFAULT_MAX_OPEN_UPLOAD_BYTES_PER_USER,
      // Not a constant: one largest file of this version, within the cap of every user.
      freeMaxOpenUploadBytesPerUser: highlightFreeOpenUploadMaxBytes({
        ...config,
        freeMaxOpenUploadBytesPerUser: undefined,
      }),
      freeUploadSharePercent: HIGHLIGHT_DEFAULT_FREE_UPLOAD_SHARE_PERCENT,
      failedUploadRetentionHours: HIGHLIGHT_DEFAULT_FAILED_UPLOAD_RETENTION_HOURS,
      partialUploadRetentionHours: HIGHLIGHT_DEFAULT_PARTIAL_UPLOAD_RETENTION_HOURS,
      uploadsPerDayFloor: HIGHLIGHT_DEFAULT_UPLOADS_PER_DAY_FLOOR,
      youtubeMaxAccountsPerUser: HIGHLIGHT_DEFAULT_YOUTUBE_MAX_ACCOUNTS,
      youtubeOpenPublicationsPerUser: HIGHLIGHT_DEFAULT_OPEN_PUBLICATIONS_PER_USER,
      maxSearchesPerJob: HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB,
      candidatesPerClip: HIGHLIGHT_DEFAULT_CANDIDATES_PER_CLIP,
      maxCandidates: HIGHLIGHT_DEFAULT_MAX_CANDIDATES,
      unpaidDailyLimitMicroUsd: HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD,
      youtubeScheduleMaxGapMinutes: HIGHLIGHT_DEFAULT_SCHEDULE_MAX_GAP_MINUTES,
      youtubeScheduleMinLeadMinutes: HIGHLIGHT_DEFAULT_SCHEDULE_MIN_LEAD_MINUTES,
      youtubeScheduleLateLeadMinutes: HIGHLIGHT_DEFAULT_SCHEDULE_LATE_LEAD_MINUTES,
      youtubeScheduleMaxDaysAhead: HIGHLIGHT_DEFAULT_SCHEDULE_MAX_DAYS_AHEAD,
      tiktokScheduleMaxGapMinutes: HIGHLIGHT_DEFAULT_TIKTOK_MAX_GAP_MINUTES,
      tiktokDefaultGapMinutes: HIGHLIGHT_DEFAULT_TIKTOK_GAP_MINUTES,
      tiktokScheduleMaxHoldHours: HIGHLIGHT_DEFAULT_TIKTOK_MAX_HOLD_HOURS,
      tiktokScheduleLateGraceMinutes: HIGHLIGHT_DEFAULT_TIKTOK_LATE_GRACE_MINUTES,
      tiktokDailyPostsPerAccount: HIGHLIGHT_DEFAULT_TIKTOK_DAILY_POSTS,
      tiktokMaxAccountsPerUser: HIGHLIGHT_DEFAULT_TIKTOK_MAX_ACCOUNTS,
      tiktokMaxPendingPostsPerUser: HIGHLIGHT_DEFAULT_TIKTOK_PENDING_POSTS,
      tiktokMaxHeldBytes: HIGHLIGHT_DEFAULT_TIKTOK_HELD_BYTES,
      tiktokPullUrlMinutes: HIGHLIGHT_DEFAULT_TIKTOK_PULL_URL_MINUTES,
      tiktokMaxPostAttempts: HIGHLIGHT_DEFAULT_TIKTOK_POST_ATTEMPTS,
      tiktokProcessingTimeoutHours: HIGHLIGHT_DEFAULT_TIKTOK_PROCESSING_HOURS,
      tiktokRetryDelayMinutes: HIGHLIGHT_DEFAULT_TIKTOK_RETRY_MINUTES,
      providerWordMinMatchPercent: HIGHLIGHT_DEFAULT_PROVIDER_WORD_MIN_MATCH_PERCENT,
    };
  }
}
