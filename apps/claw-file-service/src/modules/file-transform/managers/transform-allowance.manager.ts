import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  type FileReservationKeyParts,
} from '@claw/shared-entitlements';
import { FileErrorCode, type FileFormat, Permission } from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { FileSlotMiss } from '../../../common/enums/file-slot-miss.enum';
import { FileSlotManager } from '../../files/managers/file-slot.manager';
import { type TransformDone, transformDoneSchema } from '../dto/file-transform.dto';
import { TransformReason } from '../enums/transform-reason.enum';
import type {
  TransformAttempt,
  TransformRefusal,
  TransformResult,
  TransformSlotJob,
} from '../types/file-transform.types';
import { transformEndCode } from '../utilities/transform-end-code.utility';
import { refuse } from '../utilities/transform-refusal.utility';

/** What an account may do, and the daily slot each delivered file takes. */
@Injectable()
export class TransformAllowanceManager {
  private readonly logger = new Logger(TransformAllowanceManager.name);

  constructor(
    private readonly slots: FileSlotManager,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  /** Null when the account may use files at all. Permissions that cannot be read refuse. */
  async barred(userId: string): Promise<TransformRefusal | null> {
    try {
      const granted = await this.entitlements.getEntitlements(userId, { enforceTrial: false });
      return granted.isAdmin || granted.permissions.includes(Permission.FILES_USE)
        ? null
        : refuse(FileErrorCode.PLAN_LIMIT, { reason: TransformReason.FILES_NOT_ALLOWED });
    } catch {
      this.logger.warn('barred: permissions could not be read, refusing');
      return refuse(FileErrorCode.BUSY, { reason: TransformReason.PERMISSIONS_UNREAD });
    }
  }

  /** The kept answer of a finished format, or null. */
  finished(userId: string, slot: FileReservationKeyParts): Promise<TransformDone | null> {
    return this.slots.kept(userId, slot, transformDoneSchema);
  }

  /** Makes one output format under its daily slot, or says why it was not made. */
  async run(job: TransformSlotJob, format: FileFormat): Promise<TransformResult> {
    const outcome = await this.slots.run<TransformAttempt>({
      ...job,
      isDelivered: (result) => result.ok,
      isTurnedAway: (result) => result.turnedAway === true,
      failureCode: (result) => (result.ok ? undefined : transformEndCode(result.errorCode)),
      answerSchema: transformDoneSchema,
    });
    if ('value' in outcome) {
      const { turnedAway: _, ...result } = outcome.value;
      return result;
    }
    if ('planLimit' in outcome) {
      const stated = Object.entries(outcome.planLimit).filter(
        (entry): entry is [string, string | number] => entry[1] !== null && entry[1] !== undefined,
      );
      return { format, ...refuse(FileErrorCode.PLAN_LIMIT, Object.fromEntries(stated)) };
    }
    return { format, ...this.missed(outcome.miss) };
  }

  private missed(miss: FileSlotMiss): TransformRefusal {
    switch (miss) {
      case FileSlotMiss.RUNNING:
        return refuse(FileErrorCode.BUSY, { reason: TransformReason.ALREADY_RUNNING });
      case FileSlotMiss.GONE:
        return refuse(FileErrorCode.EXPIRED, { reason: TransformReason.ALREADY_FINISHED });
      case FileSlotMiss.UNREAD:
        return refuse(FileErrorCode.BUSY);
    }
  }
}
