import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type ReplayCase } from '../../../generated/prisma';
import { withDecimals } from '../../../common/utilities/decimal.utility';
import { REPLAY_CASE_DECIMAL_FIELDS } from '../constants/routing-decimal-columns.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { CreateReplayCaseData } from '../types/replay-run.types';

@Injectable()
export class ReplayCasesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(cases: CreateReplayCaseData[]): Promise<void> {
    await this.prisma.orm.public.ReplayCase.createAndCount(
      cases.map((entry) => withDecimals(entry, REPLAY_CASE_DECIMAL_FIELDS)),
    );
  }

  async findByRunId(runId: string): Promise<ReplayCase[]> {
    return this.prisma.orm.public.ReplayCase.where({ runId })
      .orderBy((caseRow) => caseRow.createdAt.asc())
      .all();
  }

  async findSuspiciousByRunId(runId: string): Promise<ReplayCase[]> {
    return this.prisma.orm.public.ReplayCase.where({ runId, isSuspicious: true })
      .orderBy((caseRow) => caseRow.improvementScore.asc())
      .all();
  }

  async findById(id: string): Promise<ReplayCase | null> {
    return this.prisma.orm.public.ReplayCase.where({ id }).first();
  }

  async review(
    id: string,
    isConfirmedRegression: boolean,
    reviewNotes: string | undefined,
  ): Promise<ReplayCase> {
    return this.prisma.orm.public.ReplayCase.where({ id })
      .updateFirst({
        isConfirmedRegression,
        reviewNotes: reviewNotes ?? null,
        reviewedAt: new Date(),
      })
      .then((row) => requireRow(row, 'ReplayCase'));
  }

  async promote(id: string): Promise<ReplayCase> {
    return this.prisma.orm.public.ReplayCase.where({ id })
      .updateFirst({ isPromoted: true })
      .then((row) => requireRow(row, 'ReplayCase'));
  }

  async findConfirmedRegressionsByRunId(runId: string): Promise<ReplayCase[]> {
    return this.prisma.orm.public.ReplayCase.where({ runId, isConfirmedRegression: true })
      .orderBy((caseRow) => caseRow.createdAt.asc())
      .all();
  }
}
