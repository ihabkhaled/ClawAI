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
    const where = { createdAt: { lt: cutoff } };
    const rows = await this.prisma.pluginInvocation.findMany({
      where,
      select: { id: true },
      take: limit,
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.pluginInvocation.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, ...where },
    });
    return result.count;
  }

  /** By deadline, not creation: a request that is still open is never old enough. */
  async deleteConsentRequestsBefore(cutoff: Date, limit: number): Promise<number> {
    const where = { expiresAt: { lt: cutoff } };
    const rows = await this.prisma.pluginConsentRequest.findMany({
      where,
      select: { id: true },
      take: limit,
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.pluginConsentRequest.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, ...where },
    });
    return result.count;
  }

  /**
   * Closed or lapsed connect requests past the cutoff. A "do not suggest again" row is the user's standing
   * choice, so it is kept however old it is.
   */
  async deleteConnectRequestsBefore(cutoff: Date, limit: number): Promise<number> {
    const where = { expiresAt: { lt: cutoff }, neverSuggest: false };
    const rows = await this.prisma.pluginConnectRequest.findMany({
      where,
      select: { id: true },
      take: limit,
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.pluginConnectRequest.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, ...where },
    });
    return result.count;
  }

  async deleteExpiredOAuthStates(now: Date): Promise<number> {
    const result = await this.prisma.pluginOAuthState.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return result.count;
  }
}
