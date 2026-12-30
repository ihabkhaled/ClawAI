import { Injectable, Logger } from '@nestjs/common';

import { UsersRepository } from '../../users/repositories/users.repository';
import { MS_PER_DAY, SUSPENSION_LEVEL_MAX } from '../constants/abuse-defense.constants';
import {
  ATTACK_BLOCK_START_TOLERANCE_MS,
  ATTACK_LOOKBACK_MAX_DAYS,
} from '../constants/attack-block.constants';
import type { AttackBlockBodyDto, AttackUnblockBodyDto } from '../dto/attack-block.dto';
import { AbuseSignalCode } from '../enums/abuse-signal-code.enum';
import { AbuseSuspensionRepository } from '../repositories/abuse-suspension.repository';
import { AttackSourceRepository } from '../repositories/attack-source.repository';
import type {
  AttackBlockResult,
  AttackedAccountOutcome,
  AttackUnblockResult,
} from '../types/abuse-defense.types';
import { autoSuspensionReason } from '../utilities/auto-suspension.utility';
import { isAdministrator } from '../utilities/is-administrator.utility';
import { AbuseAuditService } from './abuse-audit.service';
import { AbuseSuspensionService } from './abuse-suspension.service';
import { BannedDeviceService } from './banned-device.service';

/**
 * The watchdog saw an attack from an address. Every non-administrator account seen on it is banned
 * until the block ends and its devices are marked ATTACK_BLOCK, so neither it nor a new account on
 * the same device gets in. An administrator is never blocked, not even on a marked device
 * (LoginScreeningService). `unblock` undoes one block; the ordinary unban of an account still works.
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
    const result: AttackBlockResult = { blockedUserIds: [], accountIds: [], markedDevices: 0 };
    for (const userId of await this.sources.findUserIdsByIp(request.ip, since)) {
      try {
        const outcome = await this.blockAccount(userId, request.attackKind, now, endsAt);
        if (outcome.touched) result.accountIds.push(userId);
        if (outcome.banned) result.blockedUserIds.push(userId);
        result.markedDevices += outcome.markedDevices;
      } catch (error: unknown) {
        // It may have been banned before the failure: an unblock must still reach it.
        result.accountIds.push(userId);
        this.logger.error(
          `blockByIp: user ${userId} could not be blocked`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return result;
  }

  /**
   * An administrator undid a block of the watchdog. Lifts only what that block did: a ban another
   * block, another rule or an administrator set stays. Safe to repeat; a failure throws, so the
   * watchdog keeps its block and the administrator can try again.
   */
  async unblock(
    request: AttackUnblockBodyDto,
    now: Date = new Date(),
  ): Promise<AttackUnblockResult> {
    const blockedAt = new Date(request.blockedAt).getTime();
    const accountIds =
      request.accountIds ??
      (await this.sources.findUserIdsByIp(
        request.ip,
        new Date(blockedAt - ATTACK_LOOKBACK_MAX_DAYS * MS_PER_DAY),
      ));
    const result: AttackUnblockResult = { unblockedUserIds: [], liftedDevices: 0 };
    for (const userId of new Set(accountIds)) {
      const lifted = await this.suspensions.liftAttackBan(
        {
          userId,
          startedFrom: new Date(blockedAt - ATTACK_BLOCK_START_TOLERANCE_MS),
          startedTo: new Date(blockedAt + ATTACK_BLOCK_START_TOLERANCE_MS),
        },
        request.actorUserId,
        now,
      );
      if (lifted) {
        result.unblockedUserIds.push(userId);
        this.audit.suspensionLifted({ userId, actorUserId: request.actorUserId, lifted: 1 });
        await this.suspensionService.publishUpdated(userId);
      }
      if (!(await this.suspensions.hasLiveAttackBan(userId, now))) {
        result.liftedDevices += await this.devices.liftAttackMarks(userId, now);
      }
    }
    this.logger.log(
      `unblock: accounts=${String(result.unblockedUserIds.length)} devices=${String(result.liftedDevices)} by actor ${request.actorUserId}`,
    );
    return result;
  }

  private async blockAccount(
    userId: string,
    attackKind: string,
    now: Date,
    endsAt: Date,
  ): Promise<AttackedAccountOutcome> {
    const user = await this.users.findById(userId);
    if (user === null || isAdministrator(user)) {
      return { touched: false, banned: false, markedDevices: 0 };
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
      touched: true,
      banned: applied !== null,
      markedDevices: await this.devices.markForAttack(userId, endsAt),
    };
  }
}
