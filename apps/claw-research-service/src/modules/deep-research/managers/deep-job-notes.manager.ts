import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { type ResearchJob, ResearchJobSize } from '../../../generated/prisma';
import {
  DEEP_NOTES_CALLS_WITHOUT_ANSWER as CALLS_WITHOUT_ANSWER,
  DEEP_NOTES_CANDIDATE_ROWS as CANDIDATE_ROWS,
  DEEP_NOTE_NONE,
  DEEP_NOTES_ROLE,
} from '../constants/deep-planner.constants';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { DeepModelCallService } from '../services/deep-model-call.service';
import {
  notesFromReply,
  notesPrompt,
  pageAddressesAModel,
  selectPagesToStudy,
} from '../utilities/deep-notes.utility';
import type {
  DeepModelSession,
  DeepNotePage,
  DeepNoteResult,
  DeepNotesOutcome,
  DeepPlannerLimits,
} from '../types/deep-planner.types';

/**
 * Stage NOTES. A free relevance filter (words shared with the topic and sub-questions, then the search score) picks
 * the pages worth studying, up to the size's limit. A cheap platform model writes one short note per page, several
 * pages per call. Page text goes only between random markers as hostile input; a page that talks to a model is kept
 * as a plain source and never sent; a note that talks to a model is dropped. Empty role = the step is skipped.
 * Every call is held inside the job's money cap. A failure leaves the pages as plain sources.
 */
@Injectable()
export class DeepJobNotesManager {
  private readonly logger = new Logger(DeepJobNotesManager.name);

  constructor(
    private readonly models: DeepModelCallService,
    private readonly evidence: ResearchJobEvidenceRepository,
  ) {}

  /** `keepLease` renews the lease and answers false when the job is cancelled or lost. Never throws. */
  async run(
    job: ResearchJob,
    leaseToken: string,
    questions: readonly string[],
    limits: DeepPlannerLimits,
    keepLease: () => Promise<boolean>,
  ): Promise<DeepNotesOutcome> {
    try {
      return await this.write(job, leaseToken, questions, limits, keepLease);
    } catch (error) {
      this.logger.warn(`research.deep notes failed job=${job.id}: ${describeErrorForLog(error)}`);
      return { lost: false, written: 0 };
    }
  }

  private async write(
    job: ResearchJob,
    leaseToken: string,
    questions: readonly string[],
    limits: DeepPlannerLimits,
    keepLease: () => Promise<boolean>,
  ): Promise<DeepNotesOutcome> {
    // The off switch is read before anything is looked up or paid for.
    if (!limits.notesEnabled) {
      return { lost: false, written: 0 };
    }
    const session = await this.models.open(job, DEEP_NOTES_ROLE, limits.notesCallTimeoutMs);
    const budget =
      job.size === ResearchJobSize.LARGE ? limits.notesPagesLarge : limits.notesPagesStandard;
    const room = budget - (await this.evidence.countTried(job.id));
    if (session === null || room <= 0) {
      return { lost: false, written: 0 };
    }
    const chosen = selectPagesToStudy(
      await this.evidence.pagesWithoutNote(job.id, CANDIDATE_ROWS),
      [job.topic, ...questions],
      room,
    );
    const instructing = chosen.filter((page) => pageAddressesAModel(page));
    if (instructing.length > 0) {
      // Kept as plain sources with no note, and never shown to a model.
      const none = instructing.map((page) => ({ id: page.id, note: DEEP_NOTE_NONE }));
      if ((await this.evidence.saveNotes(job.id, leaseToken, none)) === null) {
        return { lost: true, written: 0 };
      }
    }
    return this.callsFor(
      { job, leaseToken, limits, session, keepLease },
      chosen.filter((page) => !pageAddressesAModel(page)),
      [job.topic, ...questions].join(' | ').slice(0, 500),
    );
  }

  private async callsFor(
    run: {
      job: ResearchJob;
      leaseToken: string;
      limits: DeepPlannerLimits;
      session: DeepModelSession;
      keepLease: () => Promise<boolean>;
    },
    pages: readonly DeepNotePage[],
    question: string,
  ): Promise<DeepNotesOutcome> {
    const { job, limits } = run;
    const endsAt = Date.now() + limits.notesStageSeconds * 1000;
    let written = 0;
    let unanswered = 0;
    for (let start = 0; start < pages.length; start += limits.notesPagesPerCall) {
      if (Date.now() >= endsAt || unanswered >= CALLS_WITHOUT_ANSWER) {
        break;
      }
      if (!(await run.keepLease())) {
        return { lost: true, written };
      }
      const batch = pages.slice(start, start + limits.notesPagesPerCall);
      const reply = await this.models.call(
        job,
        run.session,
        {
          ...notesPrompt(question, batch, limits, randomUUID()),
          maxOutputTokens: limits.notesMaxOutputTokens,
          timeoutMs: limits.notesCallTimeoutMs,
        },
        limits,
      );
      if (reply === null) {
        // Refused (cap, hold or limit): nothing more can be paid for.
        break;
      }
      const notes = reply.content === null ? [] : notesFromReply(reply.content, batch, limits);
      unanswered = notes.length === 0 ? unanswered + 1 : 0;
      const toSave = this.withEveryPage(batch, notes, reply.content !== null);
      const saved =
        toSave.length === 0 ? 0 : await this.evidence.saveNotes(job.id, run.leaseToken, toSave);
      if (saved === null) {
        return { lost: true, written };
      }
      written += saved;
    }
    this.logger.log(`research.deep notes job=${job.id} written=${String(written)}`);
    return { lost: false, written };
  }

  /** A readable answer that skipped a page means "nothing to note"; an unreadable answer leaves its pages untried. */
  private withEveryPage(
    batch: readonly DeepNotePage[],
    notes: readonly DeepNoteResult[],
    answered: boolean,
  ): DeepNoteResult[] {
    if (!answered || notes.length === 0) {
      return [];
    }
    const named = new Set(notes.map((note) => note.id));
    return [
      ...notes,
      ...batch
        .filter((page) => !named.has(page.id))
        .map((page) => ({ id: page.id, note: DEEP_NOTE_NONE })),
    ];
  }
}
