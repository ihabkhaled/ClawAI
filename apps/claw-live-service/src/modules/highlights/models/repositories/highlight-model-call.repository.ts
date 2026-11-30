import { Injectable } from '@nestjs/common';

import type { HighlightModelCall } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightRecordedCallInput } from '../types/highlight-models.types';

/** `highlight_model_calls`: one answered pick call per request id. */
@Injectable()
export class HighlightModelCallRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByRequestId(requestId: string): Promise<HighlightModelCall | null> {
    return this.prisma.highlightModelCall.findUnique({ where: { requestId } });
  }

  /** False when the request id already has a record: the first one stands. */
  async record(input: HighlightRecordedCallInput): Promise<boolean> {
    const created = await this.prisma.highlightModelCall.createMany({
      data: [input],
      skipDuplicates: true,
    });
    return created.count === 1;
  }

  /** The plan a job was admitted under; it says who pays the job's picks and which daily cap. */
  async jobPlanSlug(jobId: string): Promise<string | null> {
    const job = await this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: { planSlug: true },
    });
    return job?.planSlug ?? null;
  }
}
