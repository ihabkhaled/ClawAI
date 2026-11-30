import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import {
  type HighlightAdminPolicyView,
  HighlightErrorCode,
  type HighlightPolicySettings,
} from '@claw/shared-types';

import {
  HIGHLIGHT_DEFAULT_FREE_DAILY_BUDGET_MICRO_USD,
  HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY,
} from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_POLICY_BOUNDS } from '../constants/highlight-policy-bounds.constants';
import { HIGHLIGHT_POLICY_ERROR_LIMIT } from '../constants/highlight-policy-schema.constants';
import { HighlightPolicyRepository } from '../repositories/highlight-policy.repository';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';
import type {
  HighlightPolicyRollback,
  HighlightPolicyWrite,
  NewHighlightPolicyVersion,
  StoredHighlightPolicyVersion,
} from '../types/highlight-policy.types';

/**
 * Admin writes. Versions are immutable: a change and a rollback each write a NEW row with the
 * admin's id, which is the audit record. The config holds no secret.
 */
@Injectable()
export class HighlightPolicyAdminService {
  private readonly logger = new Logger(HighlightPolicyAdminService.name);

  constructor(
    private readonly repository: HighlightPolicyRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async current(): Promise<HighlightAdminPolicyView> {
    const row = await this.repository.findActive();
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE);
    const parsed = highlightPolicySchema.safeParse(row.config);
    if (!parsed.success) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_INVALID);
    return this.toView(row, parsed.data);
  }

  async update(input: HighlightPolicyWrite): Promise<HighlightAdminPolicyView> {
    return this.activate({
      config: this.parse(input.config),
      note: input.note,
      createdBy: input.adminId,
      expectedActiveVersion: input.baseVersion,
    });
  }

  async rollback(input: HighlightPolicyRollback): Promise<HighlightAdminPolicyView> {
    const source = await this.repository.findVersion(input.version);
    if (source === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return this.activate({
      config: this.parse(source.config),
      note: `Rollback to version ${String(input.version)}`,
      createdBy: input.adminId,
      expectedActiveVersion: null,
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
      defaults: {
        platformFreeDailyBudgetMicroUsd: HIGHLIGHT_DEFAULT_FREE_DAILY_BUDGET_MICRO_USD,
        probesPerUserPerDay: HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY,
      },
      note: row.note,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
