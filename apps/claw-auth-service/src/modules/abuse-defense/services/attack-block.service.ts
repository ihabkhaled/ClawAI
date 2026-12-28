import { Injectable, Logger } from '@nestjs/common';

import { UserRole } from '../../../common/enums';
import { UsersRepository } from '../../users/repositories/users.repository';
import { MS_PER_DAY, SUSPENSION_LEVEL_MAX } from '../constants/abuse-defense.constants';
import type { AttackBlockBodyDto } from '../dto/attack-block.dto';
import { AbuseSignalCode } from '../enums/abuse-signal-code.enum';
import { AbuseSuspensionRepository } from '../repositories/abuse-suspension.repository';
import { AttackSourceRepository } from '../repositories/attack-source.repository';
import type { AttackBlockResult, AttackedAccountOutcome } from '../types/abuse-defense.types';
import { autoSuspensionReason } from '../utilities/auto-suspension.utility';
import { AbuseAuditService } from './abuse-audit.service';
import { AbuseSuspensionService } from './abuse-suspension.service';
import { BannedDeviceService } from './banned-device.service';

/**
 * The watchdog saw an attack from an address. Every non-administrator account seen on it is banned
 * until the block ends and its devices are marked ATTACK_BLOCK, so neither it nor a new account on
 * the same device gets in. Lifting is the ordinary unban, which also lifts the marks.
 */
@Injectable()
export class AttackBlockService {
  private readonly logger = new Logger(AttackBlockService.name);

  constructor(
    private readonly sources: AttackSourceRepository,
    private readonly users: UsersRepository,
    private readonly suspensions: AbuseSuspensionRepository,
    private readonly suspensionService: AbuseSuspensionService,
    private readonly devices: BannedDeviceService,
    private readonly audit: AbuseAuditService,
  ) {}

  async blockByIp(request: AttackBlockBodyDto, now: Date = new Date()): Promise<AttackBlockResult> {
    const since = new Date(now.getTime() - request.lookbackDays * MS_PER_DAY);
    const endsAt = new Date(now.getTime() + request.blockDays * MS_PER_DAY);
    const result: AttackBlockResult = { blockedUserIds: [], markedDevices: 0 };
    for (const userId of await this.sources.findUserIdsByIp(request.ip, since)) {
      try {
        const outcome = await this.blockAccount(userId, request.attackKind, now, endsAt);
        if (outcome.banned) result.blockedUserIds.push(userId);
        result.markedDevices += outcome.markedDevices;
      } catch (error: unknown) {
        this.logger.error(
          `blockByIp: user ${userId} could not be blocked`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return result;
  }

  private async blockAccount(
    userId: string,
    attackKind: string,
    now: Date,
    endsAt: Date,
  ): Promise<AttackedAccountOutcome> {
    const user = await this.users.findById(userId);
    if (user === null || user.role === UserRole.ADMIN || user.isSuperAdmin) {
      return { banned: false, markedDevices: 0 };
    }
    const applied = await this.suspensions.apply({
      userId,
      level: SUSPENSION_LEVEL_MAX,
      reasonCode: AbuseSignalCode.ATTACK_BLOCK,
      evidence: {},
      startedAt: now,
      endsAt,
      banReason: autoSuspensionReason(AbuseSignalCode.ATTACK_BLOCK),
    });
    if (applied !== null) {
      await this.suspensionService.closeAccess(userId, now);
      await this.suspensionService.publishUpdated(userId);
      this.audit.suspended({
        userId,
        level: SUSPENSION_LEVEL_MAX,
        code: `${AbuseSignalCode.ATTACK_BLOCK}:${attackKind}`,
        endsAt,
        evidence: {},
      });
    }
    // An account already banned still gets its devices blocked.
    return {
      banned: applied !== null,
      markedDevices: await this.devices.markForAttack(userId, endsAt),
    };
  }
}
