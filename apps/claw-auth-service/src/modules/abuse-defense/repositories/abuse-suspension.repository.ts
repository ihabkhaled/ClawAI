import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ADMIN_SUSPENSION_LIMIT } from '../constants/abuse-defense.constants';
import { AbuseSignalCode } from '../enums/abuse-signal-code.enum';
import type {
  AbuseSuspensionRow,
  ApplySuspensionInput,
  AttackBanWindow,
} from '../types/abuse-defense.types';
import { autoSuspensionReason } from '../utilities/auto-suspension.utility';

/** The audit rows of automatic suspensions, and the one transaction that starts one. */
@Injectable()
export class AbuseSuspensionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The ban columns and the audit row in ONE transaction, so an account is never blocked with
   * no record of why, and never recorded as suspended while it can still sign in. `bannedByUserId`
   * stays null: the system acted, and that null is how the ban gate and the admin list tell an
   * automatic suspension from an administrator's ban.
   */
  /**
   * Suspends the account ONLY while it carries no live ban, in one transaction. The condition is
   * part of the write, so a ban an admin set after the caller's check (lifetime, or longer) is never
   * downgraded to this timed one. Returns null when the account was already banned.
   */
  async apply(input: ApplySuspensionInput): Promise<AbuseSuspensionRow | null> {
    return this.prisma.transaction(async (tx) => {
      const updated = await tx.orm.public.User.where({ id: input.userId })
        .where((user) => or(user.bannedAt.isNull(), user.bannedUntil.lte(input.startedAt)))
        .updateAndCount({
          bannedAt: input.startedAt,
          bannedUntil: input.endsAt,
          banReason: input.banReason,
          bannedByUserId: null,
        });
      if (updated !== 1) {
        return null;
      }
      return tx.orm.public.AbuseSuspension.create({
        userId: input.userId,
        level: input.level,
        reasonCode: input.reasonCode,
        evidence: input.evidence,
        startedAt: input.startedAt,
        endsAt: input.endsAt,
      });
    });
  }

  /** Suspensions that still count towards the next rung: started inside the window and not lifted. */
  async countLiveSince(userId: string, since: Date): Promise<number> {
    return this.prisma.orm.public.AbuseSuspension.where({ userId, liftedAt: null })
      .where((suspension) => suspension.startedAt.gte(since))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * An administrator unbanned the account: every suspension still running is marked lifted, with
   * who and when. One that already ended on its own is left as served (it stays on the ladder).
   */
  async liftActive(userId: string, actorUserId: string, now: Date): Promise<number> {
    const result = await this.prisma.orm.public.AbuseSuspension.where({ userId, liftedAt: null })
      .where((suspension) => suspension.endsAt.gt(now))
      .updateAndCount({ liftedAt: now, liftedByUserId: actorUserId });
    return result;
  }

  /**
   * Lifts the ban one attack block started, in one transaction. The ban columns are cleared only
   * while they still hold that automatic ban, so a ban an administrator set later stays. False when
   * this account has no such running ban.
   */
  async liftAttackBan(ban: AttackBanWindow, actorUserId: string, now: Date): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const lifted = await tx.orm.public.AbuseSuspension.where({
        userId: ban.userId,
        reasonCode: AbuseSignalCode.ATTACK_BLOCK,
        liftedAt: null,
      })
        .where((suspension) =>
          and(
            suspension.endsAt.gt(now),
            suspension.startedAt.gte(ban.startedFrom),
            suspension.startedAt.lte(ban.startedTo),
          ),
        )
        .updateAndCount({ liftedAt: now, liftedByUserId: actorUserId });
      if (lifted === 0) {
        return false;
      }
      await tx.orm.public.User.where({
        id: ban.userId,
        bannedByUserId: null,
        banReason: autoSuspensionReason(AbuseSignalCode.ATTACK_BLOCK),
      }).updateAndCount({ bannedAt: null, bannedUntil: null, banReason: null });
      return true;
    });
  }

  /** Whether a ban from any attack block is still running on this account. */
  async hasLiveAttackBan(userId: string, now: Date): Promise<boolean> {
    const live = (
      await this.prisma.orm.public.AbuseSuspension.where({
        userId,
        reasonCode: AbuseSignalCode.ATTACK_BLOCK,
        liftedAt: null,
      })
        .where((suspension) => suspension.endsAt.gt(now))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return live > 0;
  }

  async listRecent(userId: string, limit = ADMIN_SUSPENSION_LIMIT): Promise<AbuseSuspensionRow[]> {
    return this.prisma.orm.public.AbuseSuspension.where({ userId })
      .orderBy((suspension) => suspension.startedAt.desc())
      .limit(limit)
      .all();
  }
}
