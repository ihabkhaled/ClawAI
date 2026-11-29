import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_SAMPLE_MAX_SEGMENTS } from '../constants/highlight-research.constants';
import type {
  HighlightStoredNote,
  HighlightTimedText,
} from '../types/highlight-research-stage.types';

/** What RESEARCH reads (speech and notes) and writes (notes and the job's brief). */
@Injectable()
export class HighlightResearchRepository {
  constructor(private readonly prisma: PrismaService) {}

  listSpeech(jobId: string): Promise<HighlightTimedText[]> {
    return this.prisma.highlightTranscriptSegment.findMany({
      where: { jobId },
      orderBy: { seq: 'asc' },
      take: HIGHLIGHT_SAMPLE_MAX_SEGMENTS,
      select: { startMs: true, text: true },
    });
  }

  listNotes(jobId: string): Promise<HighlightStoredNote[]> {
    return this.prisma.highlightResearchNote.findMany({
      where: { jobId },
      orderBy: [{ query: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { query: true, title: true, snippet: true, host: true, url: true },
    });
  }

  /** Replaces the notes of one query, so a repeated unit leaves no duplicate. */
  async replaceNotes(
    tx: FencedTx,
    jobId: string,
    query: string,
    notes: readonly HighlightStoredNote[],
  ): Promise<void> {
    await tx.highlightResearchNote.deleteMany({ where: { jobId, query } });
    if (notes.length === 0) return;
    await tx.highlightResearchNote.createMany({
      data: notes.map((note) => ({ ...note, jobId, query })),
    });
  }

  async saveBrief(tx: FencedTx, jobId: string, brief: HighlightResearchBrief): Promise<void> {
    await tx.highlightJob.update({ where: { id: jobId }, data: { contextBrief: brief } });
  }
}
