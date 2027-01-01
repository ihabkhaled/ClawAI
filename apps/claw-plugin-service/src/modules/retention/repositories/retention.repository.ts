import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/**
 * Deletes rows past their age, one bounded batch at a time. Each delete repeats the age condition, so
 * a row that changed after it was picked survives. Safe to run on two replicas at once.
 */
@Injectable()
export class RetentionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async deleteInvocationsBefore(cutoff: Date, limit: number): Promise<number> {
    const old = this.prisma.orm.public.PluginInvocation.where((row) => row.createdAt.lt(cutoff));
    const rows = await old.select('id').limit(limit).all();
    return rows.length === 0
      ? 0
      : old.where((row) => row.id.in(rows.map((picked) => picked.id))).deleteAndCount();
  }

  /** By deadline, not creation: a request that is still open is never old enough. */
  async deleteConsentRequestsBefore(cutoff: Date, limit: number): Promise<number> {
    const old = this.prisma.orm.public.PluginConsentRequest.where((row) =>
      row.expiresAt.lt(cutoff),
    );
    const rows = await old.select('id').limit(limit).all();
    return rows.length === 0
      ? 0
      : old.where((row) => row.id.in(rows.map((picked) => picked.id))).deleteAndCount();
  }

  /**
   * Closed or lapsed connect requests past the cutoff. A "do not suggest again" row is the user's standing
   * choice, so it is kept however old it is.
   */
  async deleteConnectRequestsBefore(cutoff: Date, limit: number): Promise<number> {
    const old = this.prisma.orm.public.PluginConnectRequest.where({ neverSuggest: false }).where(
      (row) => row.expiresAt.lt(cutoff),
    );
    const rows = await old.select('id').limit(limit).all();
    return rows.length === 0
      ? 0
      : old.where((row) => row.id.in(rows.map((picked) => picked.id))).deleteAndCount();
  }

  async deleteExpiredOAuthStates(now: Date): Promise<number> {
    const result = await this.prisma.orm.public.PluginOAuthState.where((state) =>
      state.expiresAt.lt(now),
    ).deleteAndCount();
    return result;
  }
}
