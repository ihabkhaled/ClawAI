import { requireRow } from '@claw/shared-utilities';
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

  async listSpeech(jobId: string): Promise<HighlightTimedText[]> {
    return this.prisma.orm.public.HighlightTranscriptSegment.where({ jobId })
      .select('startMs', 'text')
      .orderBy((segment) => segment.seq.asc())
      .limit(HIGHLIGHT_SAMPLE_MAX_SEGMENTS)
      .all();
  }

  async listNotes(jobId: string): Promise<HighlightStoredNote[]> {
    return this.prisma.orm.public.HighlightResearchNote.where({ jobId })
      .select('query', 'title', 'snippet', 'host', 'url')
      .orderBy([
        (note) => note.query.asc(),
        (note) => note.createdAt.asc(),
        (note) => note.id.asc(),
      ])
      .all();
  }

  /** Replaces the notes of one query, so a repeated unit leaves no duplicate. */
  async replaceNotes(
    tx: FencedTx,
    jobId: string,
    query: string,
    notes: readonly HighlightStoredNote[],
  ): Promise<void> {
    await tx.orm.public.HighlightResearchNote.where({ jobId, query }).deleteAndCount();
    if (notes.length === 0) return;
    await tx.orm.public.HighlightResearchNote.createAndCount(
      notes.map((note) => ({ ...note, jobId, query })),
    );
  }

  async saveBrief(tx: FencedTx, jobId: string, brief: HighlightResearchBrief): Promise<void> {
    requireRow(
      await tx.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ contextBrief: brief }),
      'HighlightJob',
    );
  }
}
