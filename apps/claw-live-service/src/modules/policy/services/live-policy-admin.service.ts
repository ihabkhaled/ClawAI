import { isUniqueViolation } from '@claw/shared-utilities';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { LiveHistoryErrorCode } from '../../../common/enums/live-history-error-code.enum';
import { PlatformModelChoiceProblem } from '../../model-choice/enums/platform-model-choice-problem.enum';
import { PlatformModelChoiceService } from '../../model-choice/services/platform-model-choice.service';
import type { PlatformModelChoiceRefusal } from '../../model-choice/types/platform-model-choice.types';
import { POLICY_HISTORY_LIMIT } from '../constants/live-policy-admin.constants';
import { LIVE_POLICY_ACTIVE_KEY } from '../constants/live-policy.constants';
import { LIVE_POLICY_MODEL_ERROR_CODES } from '../constants/live-policy-model-errors.constants';
import { LivePolicyAdminRepository } from '../repositories/live-policy-admin.repository';
import { livePolicySchema } from '../schemas/live-policy.schema';
import type {
  PolicyOverviewView,
  PolicyVersionView,
  StoredPolicyVersion,
} from '../types/live-policy-admin.types';
import type { LivePolicy } from '../types/live-policy.types';
import { livePolicyChains } from '../utilities/live-policy-chains.utility';
import { LivePolicyService } from './live-policy.service';

/**
 * Admin writes of the versioned policy. History is immutable: every change, and every rollback,
 * is a NEW version row; finalized charges keep the version they were priced under. A saved model
 * chain is checked against its connector and the model catalog (rules/71).
 */
@Injectable()
export class LivePolicyAdminService {
  constructor(
    private readonly repository: LivePolicyAdminRepository,
    private readonly policy: LivePolicyService,
    private readonly modelChoice: PlatformModelChoiceService,
  ) {}

  async overview(): Promise<PolicyOverviewView> {
    const [active, versions] = await Promise.all([
      this.repository.findActive(),
      this.repository.listRecent(POLICY_HISTORY_LIMIT),
    ]);
    return {
      active: active === null ? null : this.toView(active),
      versions: versions.map((row) => this.toView(row)),
    };
  }

  async publish(
    adminId: string,
    config: unknown,
    note: string | undefined,
    baseVersion?: number,
  ): Promise<PolicyVersionView> {
    const parsed = livePolicySchema.safeParse(config);
    if (!parsed.success) {
      throw new BadRequestException({
        message: LiveHistoryErrorCode.POLICY_INVALID,
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.') || '<root>',
          message: issue.message,
        })),
      });
    }
    this.refuse(
      await this.modelChoice.refusalOf(livePolicyChains(parsed.data, await this.savedConfig())),
    );
    return this.activate(parsed.data, note ?? null, adminId, baseVersion ?? null);
  }

  async rollback(
    adminId: string,
    version: number,
    note: string | undefined,
  ): Promise<PolicyVersionView> {
    const source = await this.repository.findVersion(version);
    if (source === null) throw new NotFoundException(LiveHistoryErrorCode.POLICY_VERSION_NOT_FOUND);
    const parsed = livePolicySchema.safeParse(source.config);
    if (!parsed.success) {
      throw new UnprocessableEntityException(LiveHistoryErrorCode.POLICY_INVALID);
    }
    // A saved version is not asked about again, but it may not bring back a wrong request style.
    this.refuse(this.modelChoice.styleRefusalOf(livePolicyChains(parsed.data, null)));
    return this.activate(
      parsed.data,
      note ?? `Rollback to version ${String(version)}`,
      adminId,
      null,
    );
  }

  /** What the active version holds. Unreadable means every chain entry counts as new. */
  private async savedConfig(): Promise<LivePolicy | null> {
    const parsed = livePolicySchema.safeParse((await this.repository.findActive())?.config);
    return parsed.success ? parsed.data : null;
  }

  private refuse(refusal: PlatformModelChoiceRefusal | null): void {
    if (refusal === null) return;
    const code = LIVE_POLICY_MODEL_ERROR_CODES[refusal.problem];
    const body = {
      message: code,
      errorCode: code,
      errors: refusal.fields.map((field) => ({ field, message: code })),
    };
    if (refusal.problem === PlatformModelChoiceProblem.CATALOG_UNAVAILABLE) {
      throw new ServiceUnavailableException(body);
    }
    throw new BadRequestException(body);
  }

  private async activate(
    config: unknown,
    note: string | null,
    adminId: string,
    expectedActiveVersion: number | null,
  ): Promise<PolicyVersionView> {
    try {
      const row = await this.repository.createAndActivate(
        config,
        note,
        adminId,
        expectedActiveVersion,
      );
      // Somebody saved since this editor read the policy: nothing was written.
      if (row === null) throw new ConflictException(LiveHistoryErrorCode.POLICY_CONFLICT);
      this.policy.invalidate();
      return this.toView(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(LiveHistoryErrorCode.POLICY_CONFLICT);
      }
      throw error;
    }
  }

  private toView(row: StoredPolicyVersion): PolicyVersionView {
    return {
      version: row.version,
      active: row.activeKey === LIVE_POLICY_ACTIVE_KEY,
      config: row.config,
      note: row.note,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
