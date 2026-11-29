import { Injectable } from '@nestjs/common';

import { type HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightStreamViewer } from '../types/highlight-realtime.types';

/** The cheap ownership check of an open stream (the owner is in the WHERE clause). */
@Injectable()
export class HighlightStreamJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findOwnedStatus(viewer: HighlightStreamViewer): Promise<HighlightJobStatus | null> {
    const row = await this.prisma.highlightJob.findFirst({
      where: { id: viewer.jobId, userId: viewer.userId },
      select: { status: true },
    });
    return row?.status ?? null;
  }
}
