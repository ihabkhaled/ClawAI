import { isTransactionConflict, isUniqueViolation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ROUTINE_SECRET_METADATA_COLUMNS } from '../constants/routine-secret.constants';
import type {
  RoutineSecretMetadata,
  RoutineSecretRow,
  RoutineSecretWriteOutcome,
  SealedRoutineSecret,
} from '../types/routine-secret.types';

/**
 * Every query is scoped by routine AND owner. Methods that return rows for the owner
 * select metadata only; `listSealed` is the one that returns ciphertext, and only the
 * claim path and the output scrubber call it.
 */
@Injectable()
export class RoutineSecretRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listMetadata(routineId: string, userId: string): Promise<RoutineSecretMetadata[]> {
    return this.prisma.orm.public.RoutineSecret.where({ routineId, userId })
      .select(...ROUTINE_SECRET_METADATA_COLUMNS)
      .orderBy((secret) => secret.name.asc())
      .all();
  }

  async listSealed(routineId: string, userId: string): Promise<RoutineSecretRow[]> {
    return this.prisma.orm.public.RoutineSecret.where({ routineId, userId })
      .orderBy((secret) => secret.name.asc())
      .all();
  }

  /**
   * Creates one secret unless the name is taken or the routine is at its limit. The
   * count and the insert share a serializable transaction, so two parallel creates
   * cannot both slip under the limit; a loser of that race is reported as `exists`
   * and the caller retries.
   */
  async createWithinLimit(
    data: SealedRoutineSecret,
    limit: number,
  ): Promise<RoutineSecretWriteOutcome> {
    return this.prisma
      .transaction(
        async (tx): Promise<RoutineSecretWriteOutcome> => {
          const taken = await tx.orm.public.RoutineSecret.where({
            routineId: data.routineId,
            name: data.name,
          })
            .select('id')
            .first();
          if (taken !== null) return { status: 'exists' };
          const count = (
            await tx.orm.public.RoutineSecret.where({
              routineId: data.routineId,
              userId: data.userId,
            }).aggregate((agg) => ({ total: agg.count() }))
          ).total;
          if (count >= limit) return { status: 'limit' };
          const secret = await tx.orm.public.RoutineSecret.select(
            ...ROUTINE_SECRET_METADATA_COLUMNS,
          ).create(data);
          return { status: 'ok', secret };
        },
        { isolationLevel: 'Serializable' },
      )
      .catch((error: unknown) => this.onWriteFailure(error));
  }

  /** Replaces the ciphertext of an existing secret; `missing` when there is none to replace. */
  async replace(data: SealedRoutineSecret): Promise<RoutineSecretWriteOutcome> {
    const updated = await this.prisma.orm.public.RoutineSecret.where({
      routineId: data.routineId,
      userId: data.userId,
      name: data.name,
    }).updateAndCount({ ciphertext: data.ciphertext });
    if (updated === 0) return { status: 'missing' };
    const secret = await this.prisma.orm.public.RoutineSecret.where({
      routineId: data.routineId,
      userId: data.userId,
      name: data.name,
    })
      .select(...ROUTINE_SECRET_METADATA_COLUMNS)
      .first();
    return secret === null ? { status: 'missing' } : { status: 'ok', secret };
  }

  async remove(routineId: string, userId: string, name: string): Promise<boolean> {
    const removed = await this.prisma.orm.public.RoutineSecret.where({
      routineId,
      userId,
      name,
    }).deleteAndCount();
    return removed > 0;
  }

  /** Contention means another writer won: report it. Anything else is not ours to hide. */
  private onWriteFailure(error: unknown): Promise<RoutineSecretWriteOutcome> {
    return this.isContention(error)
      ? Promise.resolve({ status: 'exists' })
      : Promise.reject(error instanceof Error ? error : new Error('routine secret write failed'));
  }

  /** A unique violation or a serialization failure. */
  private isContention(error: unknown): boolean {
    return isUniqueViolation(error) || isTransactionConflict(error);
  }
}
