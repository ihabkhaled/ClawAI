import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  CompleteAutoSuggestRunInput,
  CreateAutoSuggestRunInput,
} from '../types/auto-suggest.types';
import type { AutoSuggestRun } from '../../../generated/prisma';

@Injectable()
export class AutoSuggestRunRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateAutoSuggestRunInput): Promise<AutoSuggestRun> {
    return this.prisma.orm.public.AutoSuggestRun.create({
      jobType: input.jobType,
      status: 'RUNNING',
    });
  }

  async complete(input: CompleteAutoSuggestRunInput): Promise<AutoSuggestRun> {
    return this.prisma.orm.public.AutoSuggestRun.where({ id: input.id })
      .updateFirst({
        status: input.status,
        candidateCount: input.candidateCount,
        suggestionsCreated: input.suggestionsCreated,
        durationMs: input.durationMs,
        errorMessage: input.errorMessage,
        completedAt: new Date(),
      })
      .then((row) => requireRow(row, 'AutoSuggestRun'));
  }

  async listRecent(limit: number): Promise<AutoSuggestRun[]> {
    return this.prisma.orm.public.AutoSuggestRun.orderBy((run) => run.startedAt.desc())
      .limit(limit)
      .all();
  }
}
