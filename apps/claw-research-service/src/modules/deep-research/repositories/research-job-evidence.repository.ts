import { or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { ResearchRunStatus } from '../../../common/enums/research-run-status.enum';
import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { withoutNul, withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import {
  ResearchCostStatus,
  type ResearchJob,
  type ResearchJobSource,
  ResearchJobStatus,
} from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { byFetched } from '../utilities/deep-job-source-order.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import {
  DEEP_EVIDENCE_TEXT_ROWS,
  DEEP_PLAN_CATALOG_CANDIDATES,
} from '../constants/deep-planner.constants';
import { DeepReportSaveResult } from '../enums/deep-report-save-result.enum';
import { knownPricePolicy } from '../utilities/deep-price-policy.utility';
import type { DeepCatalogRow } from '../utilities/deep-plan-schedule.utility';
import { DEEP_JOB_TX_OPTIONS as TX_OPTIONS } from '../utilities/deep-job-queries.utility';
import type {
  DeepHandOver,
  DeepNotePage,
  DeepNoteResult,
  DeepPlanSave,
  DeepReportSave,
  DeepResearchPlanDocument,
} from '../types/deep-planner.types';

/**
 * What the planner, notes, gap and hand-over steps write on a job. Every write of a RUNNING job is fenced by the
 * lease token, so a worker that lost the job changes nothing. The write-back writes are fenced by the job's state:
 * the first report wins and a second one changes nothing.
 */
@Injectable()
export class ResearchJobEvidenceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async addCost(id: string, costMicroUsd: number): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where({ id }).updateAndCount((job, { fns }) => ({
      costMicroUsd: fns.add(job.costMicroUsd, BigInt(costMicroUsd)),
    }));
  }

  /** The plan, the queue it fed and the job's language columns, in one fenced write. Null when the lease is lost. */
  async savePlan(input: DeepPlanSave): Promise<ResearchJob | null> {
    const fenced = await this.prisma.orm.public.ResearchJob.where({
      id: input.jobId,
      leaseToken: input.leaseToken,
      status: ResearchJobStatus.RUNNING,
    }).updateAndCount({
      researchPlan: toInputJson(withoutNulDeep(input.document)),
      stage: input.stage,
      ...(input.planState === undefined ? {} : { planState: toInputJson(input.planState) }),
      ...(input.columns ?? {}),
    });
    return fenced === 1
      ? this.prisma.orm.public.ResearchJob.where({ id: input.jobId }).first()
      : null;
  }

  async saveStage(jobId: string, leaseToken: string, stage: string): Promise<boolean> {
    const fenced = await this.prisma.orm.public.ResearchJob.where({
      id: jobId,
      leaseToken,
      status: ResearchJobStatus.RUNNING,
    }).updateAndCount({ stage });
    return fenced === 1;
  }

  /** Bookkeeping of a job that is no longer run by a worker (publish attempts). */
  async savePlanDocument(id: string, document: DeepResearchPlanDocument): Promise<void> {
    await this.prisma.orm.public.ResearchJob.where({
      id,
      deletedAt: null,
      status: ResearchJobStatus.WRITING,
    }).updateAndCount({ researchPlan: toInputJson(withoutNulDeep(document)) });
  }

  /** Pages read and not yet tried for a note, best first. Their text is untrusted. */
  async pagesWithoutNote(jobId: string, take: number): Promise<DeepNotePage[]> {
    return this.prisma.orm.public.ResearchJobSource.where({ jobId, fetched: true, note: null })
      .select('id', 'url', 'host', 'title', 'snippet', 'score', 'language')
      .orderBy([(source) => source.score.desc(), (source) => source.id.asc()])
      .limit(take)
      .all();
  }

  /** How many pages already have a note or were kept without one. */
  async countTried(jobId: string): Promise<number> {
    return this.prisma.orm.public.ResearchJobSource.where({ jobId, fetched: true })
      .where((source) => source.note.isNotNull())
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** What the job's pages say, one string per page read: its note, or its title and the start of its text. */
  async evidenceTexts(
    jobId: string,
    snippetChars: number,
  ): Promise<Array<{ host: string; text: string }>> {
    const rows = await this.prisma.orm.public.ResearchJobSource.where({ jobId, fetched: true })
      .select('host', 'note', 'title', 'snippet')
      .limit(DEEP_EVIDENCE_TEXT_ROWS)
      .all();
    return rows.map((row) => ({
      host: row.host,
      text:
        row.note !== null && row.note !== ''
          ? `${row.title ?? ''} ${row.note}`
          : `${row.title ?? ''} ${row.snippet.slice(0, snippetChars)}`,
    }));
  }

  /**
   * Saves the notes of one call, fenced by the lease. A page the model gave nothing for is saved with an empty note,
   * which means "tried, kept as a plain source". Returns how many real notes were written, or null when the lease is lost.
   */
  async saveNotes(
    jobId: string,
    leaseToken: string,
    results: readonly DeepNoteResult[],
  ): Promise<number | null> {
    return this.prisma.transaction(async (tx) => {
      const held = (
        await tx.orm.public.ResearchJob.where({
          id: jobId,
          leaseToken,
          status: ResearchJobStatus.RUNNING,
        }).aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (held !== 1) {
        return null;
      }
      for (const result of results) {
        await tx.orm.public.ResearchJobSource.where({
          id: result.id,
          jobId,
          note: null,
        }).updateAndCount({ note: withoutNul(result.note) });
      }
      const written = results.filter((result) => result.note !== '').length;
      if (written > 0) {
        requireRow(
          await tx.orm.public.ResearchJob.where({ id: jobId }).updateFirst((job, { fns }) => ({
            notesWritten: fns.add(job.notesWritten, written),
          })),
          'ResearchJob',
        );
      }
      return written;
    }, TX_OPTIONS);
  }

  /** Every source of the job, notes first, then read pages, then the best hits (the order citation numbers follow). */
  async sourcesForEvidence(jobId: string): Promise<ResearchJobSource[]> {
    return this.prisma.orm.public.ResearchJobSource.where({ jobId })
      .orderBy([byFetched, (source) => source.score.desc(), (source) => source.id.asc()])
      .all();
  }

  /**
   * The job leaves the worker: sources numbered, status WRITING, the report asked for, the research run closed with
   * its bundle and the cost row finished. One transaction fenced by the lease; false when the lease is lost.
   */
  async handOver(input: DeepHandOver): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const fenced = await tx.orm.public.ResearchJob.where({
        id: input.job.id,
        leaseToken: input.leaseToken,
      })
        .where((job) => job.status.in([ResearchJobStatus.QUEUED, ResearchJobStatus.RUNNING]))
        .updateAndCount({
          status: ResearchJobStatus.WRITING,
          stage: 'WRITING',
          stopReason: input.stopReason,
          reportRequestedAt: input.now,
          researchPlan: toInputJson(withoutNulDeep(input.document)),
          leaseToken: null,
          leaseUntil: null,
          reservedMicroUsd: 0n,
        });
      if (fenced !== 1) {
        return false;
      }
      await tx.orm.public.ResearchJobSource.where({ jobId: input.job.id }).updateAndCount({
        citationIndex: null,
      });
      for (const [id, index] of input.numbers) {
        await tx.orm.public.ResearchJobSource.where({ id, jobId: input.job.id }).updateAndCount({
          citationIndex: index,
        });
      }
      await this.closeRun(tx, input);
      return true;
    }, TX_OPTIONS);
  }

  /** Jobs that wait for a report and whose price rule this image runs, the longest-waiting first. */
  async listWriting(take: number): Promise<ResearchJob[]> {
    return this.prisma.orm.public.ResearchJob.where({
      status: ResearchJobStatus.WRITING,
      deletedAt: null,
    })
      .where(knownPricePolicy())
      .orderBy((job) => job.reportRequestedAt.asc())
      .limit(take)
      .all();
  }

  /** Enabled catalogue outlets of these countries, for the planner's site searches. */
  async catalogRows(countries: readonly string[]): Promise<DeepCatalogRow[]> {
    return countries.length === 0
      ? []
      : this.prisma.orm.public.ResearchCatalogSource.where({ enabled: true })
          .where((source, { fns }) =>
            or(
              ...countries.map((country) =>
                fns.raw`${source.countries} @> ARRAY[${country}]::text[]`.returns('pg/bool@1'),
              ),
            ),
          )
          .select(
            'domain',
            'countries',
            'ownershipLabel',
            'feedUrl',
            'lastVerdict',
            'successCount',
            'failureCount',
          )
          .limit(DEEP_PLAN_CATALOG_CANDIDATES)
          .all();
  }

  /** The numbers the evidence gave out, for removing a citation of a source that does not exist. */
  async citationNumbers(jobId: string): Promise<number[]> {
    const rows = await this.prisma.orm.public.ResearchJobSource.where({ jobId })
      .where((source) => source.citationIndex.isNotNull())
      .select('citationIndex')
      .all();
    return rows.flatMap((row) => (row.citationIndex === null ? [] : [row.citationIndex]));
  }

  /**
   * The first report wins. A job still Writing takes it and ends; a job the fallback already ended with the source
   * list alone takes it once and keeps its end time. Anything else is a repeat or not a job that waits for a report.
   */
  async saveReport(input: DeepReportSave): Promise<DeepReportSaveResult> {
    const status = input.partial
      ? ResearchJobStatus.COMPLETED_PARTIAL
      : ResearchJobStatus.COMPLETED;
    const data = {
      status,
      stage: 'DONE',
      reportMarkdown: withoutNul(input.markdown),
      reportProvider: input.provider,
      reportModel: input.model,
      reportWordCount: input.wordCount,
    };
    const writing = await this.prisma.orm.public.ResearchJob.where({
      id: input.id,
      status: ResearchJobStatus.WRITING,
      reportMarkdown: null,
      deletedAt: null,
    })
      .where(knownPricePolicy())
      .updateAndCount({ ...data, finishedAt: input.now, leaseToken: null, leaseUntil: null });
    if (writing === 1) {
      return DeepReportSaveResult.APPLIED;
    }
    const late = await this.prisma.orm.public.ResearchJob.where({
      id: input.id,
      status: ResearchJobStatus.COMPLETED_PARTIAL,
      reportMarkdown: null,
      // Removed since the caller looked: its text must not come back.
      deletedAt: null,
    })
      .where(knownPricePolicy())
      .updateAndCount(data);
    if (late === 1) {
      return DeepReportSaveResult.LATE;
    }
    const job = await this.prisma.orm.public.ResearchJob.where({ id: input.id })
      .select('reportMarkdown')
      .first();
    return job?.reportMarkdown === null || job === null
      ? DeepReportSaveResult.WRONG_STATE
      : DeepReportSaveResult.DUPLICATE;
  }

  /** The report did not come: the job ends partial, keeping its organised source list and notes. */
  async endWithoutReport(id: string, stopReason: string, now: Date): Promise<boolean> {
    const ended = await this.prisma.orm.public.ResearchJob.where({
      id,
      status: ResearchJobStatus.WRITING,
      reportMarkdown: null,
    })
      .where(knownPricePolicy())
      .updateAndCount({
        status: ResearchJobStatus.COMPLETED_PARTIAL,
        stage: 'DONE',
        stopReason,
        finishedAt: now,
      });
    return ended === 1;
  }

  private async closeRun(tx: PrismaSession, input: DeepHandOver): Promise<void> {
    // Read under the job's row lock: a call booked since the worker read its copy is in here, later ones add to it.
    const { costMicroUsd } = requireRow(
      await tx.orm.public.ResearchJob.where({ id: input.job.id }).select('costMicroUsd').first(),
      'ResearchJob',
    );
    await tx.orm.public.ResearchRun.where({ id: input.job.runId }).updateAndCount({
      status: ResearchRunStatus.COMPLETED,
      completedAt: input.now,
      errorMessage: null,
      bundle: toInputJson(withoutNulDeep(input.bundle)),
    });
    await tx.orm.public.ResearchCostEntry.where({
      ledgerKey: runLedgerKey(input.job.runId),
    }).updateAndCount({
      status: ResearchCostStatus.COMPLETED,
      searchCalls: input.job.searchCalls,
      platformCalls: input.job.platformCalls,
      pageFetches: input.job.pageFetches,
      costMicroUsd,
      heldMicroUsd: 0n,
      completedAt: input.now,
    });
  }
}
