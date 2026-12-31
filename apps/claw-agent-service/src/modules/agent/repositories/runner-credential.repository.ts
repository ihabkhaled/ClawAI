import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { AgentSessionStatus } from '../../../common/enums/agent-session-status.enum';
import { RUNNER_METADATA_KIND } from '../constants/runner.constants';
import type { RunnerCredentialIdentity } from '../types/runner.types';

/**
 * F100 runner credentials. Stores and matches only the token digest; no read
 * here ever returns the hash to a caller outside the guard path.
 */
@Injectable()
export class RunnerCredentialRepository {
  constructor(private readonly prisma: PrismaService) {}

  async issue(
    sessionId: string,
    userId: string,
    tokenHash: string,
    tokenPrefix: string,
  ): Promise<void> {
    await this.prisma.orm.public.RunnerCredential.create({
      sessionId,
      userId,
      tokenHash,
      tokenPrefix,
    });
  }

  /**
   * Replaces the digest in place, so the previous token stops working the
   * moment this returns. Also clears a revocation: rotating is how an owner
   * re-admits a runner it had cut off. A runner registered before
   * credentials existed gets its first one here.
   */
  async rotate(
    sessionId: string,
    userId: string,
    tokenHash: string,
    tokenPrefix: string,
  ): Promise<void> {
    await this.prisma.orm.public.RunnerCredential.upsert({
      create: { sessionId, userId, tokenHash, tokenPrefix },
      update: { tokenHash, tokenPrefix, rotatedAt: new Date(), revokedAt: null },
      conflictOn: ['sessionId'],
    });
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.orm.public.RunnerCredential.where({
      sessionId,
      revokedAt: null,
    }).updateAndCount({ revokedAt: new Date() });
  }

  /**
   * The runner a live token belongs to: not revoked, still a runner session,
   * and not disconnected by its owner. An EXPIRED session still authenticates
   * so its heartbeat can bring it back; claiming checks freshness separately.
   */
  async findActiveByHash(tokenHash: string): Promise<RunnerCredentialIdentity | null> {
    return this.prisma.orm.public.RunnerCredential.where({ tokenHash, revokedAt: null })
      .where((credential, { fns }) =>
        credential.session.some((session) =>
          and(
            session.status.neq(AgentSessionStatus.DISCONNECTED),
            fns.raw`${session.metadata} ->> 'kind' = ${RUNNER_METADATA_KIND}`.returns('pg/bool@1'),
          ),
        ),
      )
      .select('sessionId', 'userId')
      .first();
  }

  async touch(sessionId: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.RunnerCredential.where({ sessionId }).updateFirst({
        lastUsedAt: new Date(),
      }),
      'RunnerCredential',
    );
  }
}
