import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors/business.exception';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import {
  DEEP_MODEL_CHARS_PER_TOKEN_UPPER,
  DEEP_NOTES_ROLE,
} from '../../deep-research/constants/deep-planner.constants';
import { ResearchJobRepository } from '../../deep-research/repositories/research-job.repository';
import { publicReportTextOf } from '../../deep-research/utilities/deep-share.utility';
import { deepReportSettings } from '../../tunable-settings/settings/deep-report.settings';
import { ClaimModelClient } from '../../validation/clients/claim-model.client';
import {
  addModelCall,
  modelCostMicroUsd,
  NO_MODEL_SPEND,
} from '../../validation/utilities/claim-model-cost.utility';
import {
  DEEP_TRANSLATION_LIMIT_CODE,
  DEEP_TRANSLATION_LIMIT_KEY,
  DEEP_TRANSLATION_OFF_CODE,
  DEEP_TRANSLATION_OFF_KEY,
  DEEP_TRANSLATION_UNAVAILABLE_CODE,
  DEEP_TRANSLATION_UNAVAILABLE_KEY,
  MS_PER_MINUTE,
  MS_PER_SECOND,
} from '../constants/deep-report.constants';
import { ReportTranslationClaim } from '../enums/report-translation-claim.enum';
import { ReportTranslationStatus } from '../enums/report-translation-status.enum';
import { DeepReportRepository } from '../repositories/deep-report.repository';
import { ownedReportJob } from '../utilities/report-job.utility';
import { DeepReportTranslationCache } from './deep-report-translation-cache.service';
import {
  translationMaxOutputOf as maxOutputOf,
  translationPromptOf as promptOf,
} from '../utilities/report-translation-prompt.utility';
import {
  preservesFacts,
  splitForTranslation,
  translationOf,
} from '../utilities/report-translation.utility';
import type {
  ReportTranslationClaimResult,
  ReportTranslationJob,
  ReportTranslationModel,
  ReportTranslationPlan,
  ReportTranslationRun,
  ReportTranslationView,
  ReportTranslationWork,
} from '../types/deep-report.types';

/**
 * A report in another language, made when its owner or a signed-in reader of its link asks, and saved for that version. The platform pays: the model is
 * the cheap research role an admin picked, with its published price, and the worst case of the WHOLE report is held
 * against the day's limit before the first call. Off by default. Never logs report text or a key.
 */
@Injectable()
export class DeepReportTranslationService {
  private readonly logger = new Logger(DeepReportTranslationService.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly reports: DeepReportRepository,
    private readonly models: ClaimModelClient,
    private readonly reader: CachedSettingsReader,
    private readonly cache: DeepReportTranslationCache,
  ) {}

  async get(userId: string, id: string, locale: string): Promise<ReportTranslationView> {
    return this.saved(await ownedReportJob(this.jobs, userId, id), locale);
  }

  async request(userId: string, id: string, locale: string): Promise<ReportTranslationView> {
    return this.start(userId, await ownedReportJob(this.jobs, userId, id), locale);
  }

  /** What is stored for this version and language. The caller has already checked who may read the job. */
  async saved(job: ReportTranslationJob, locale: string): Promise<ReportTranslationView> {
    const view = { locale, revision: job.reportRevision };
    const cached = await this.cache.read(job.id, job.reportRevision, locale);
    if (cached !== null) {
      return { ...view, status: ReportTranslationStatus.READY, markdown: cached };
    }
    const row = await this.reports.findTranslation(job.id, job.reportRevision, locale);
    const status = (row?.status ?? ReportTranslationStatus.NONE) as ReportTranslationStatus;
    const markdown = row?.markdown ?? null;
    if (status === ReportTranslationStatus.READY && markdown !== null) {
      await this.cache.write(job.id, job.reportRevision, locale, markdown);
    }
    return { ...view, status, markdown };
  }

  /**
   * Answers at once; the work runs on and the page reads until it is ready or failed. A stored or running
   * translation is returned as it is, so one version is never paid for twice in one language.
   */
  async start(
    requesterId: string,
    job: ReportTranslationJob,
    locale: string,
  ): Promise<ReportTranslationView> {
    const kept = await this.saved(job, locale);
    if (kept.status === ReportTranslationStatus.READY) {
      return kept;
    }
    if (!this.reader.get(deepReportSettings.translationEnabled)) {
      throw new BusinessException(
        DEEP_TRANSLATION_OFF_KEY,
        DEEP_TRANSLATION_OFF_CODE,
        HttpStatus.CONFLICT,
      );
    }
    const run = await this.prepare(job, locale);
    const held = await this.hold(requesterId, job, run);
    if (
      held.claim === ReportTranslationClaim.CLAIMED &&
      held.translationId !== undefined &&
      held.spendId !== undefined
    ) {
      void this.run({ ...run, translationId: held.translationId, spendId: held.spendId });
      return {
        locale,
        revision: job.reportRevision,
        status: ReportTranslationStatus.PENDING,
        markdown: null,
      };
    }
    return this.saved(job, locale);
  }

  /** The worst case of the whole report, held against the day before anything is sent. */
  private async hold(
    requesterId: string,
    job: ReportTranslationJob,
    run: ReportTranslationWork,
  ): Promise<ReportTranslationClaimResult> {
    const now = new Date();
    const staleMs = this.reader.get(deepReportSettings.translationStaleMinutes) * MS_PER_MINUTE;
    const held = await this.reports.claimTranslation({
      jobId: job.id,
      userId: job.userId,
      requesterId,
      revision: job.reportRevision,
      locale: run.locale,
      heldMicroUsd: this.worstOf(run),
      model: run.choice.model,
      dailyCapMicroUsd: this.reader.get(deepReportSettings.translationDailyCapMicroUsd),
      perUserPerDay: this.reader.get(deepReportSettings.translationsPerUserPerDay),
      staleBefore: new Date(now.getTime() - staleMs),
      now,
    });
    if (
      held.claim === ReportTranslationClaim.DAILY_LIMIT ||
      held.claim === ReportTranslationClaim.USER_LIMIT
    ) {
      throw new BusinessException(
        DEEP_TRANSLATION_LIMIT_KEY,
        DEEP_TRANSLATION_LIMIT_CODE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (held.claim === ReportTranslationClaim.GONE) {
      throw this.unavailable();
    }
    return held;
  }

  private unavailable(): BusinessException {
    return new BusinessException(
      DEEP_TRANSLATION_UNAVAILABLE_KEY,
      DEEP_TRANSLATION_UNAVAILABLE_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  /** The admin's model with its own price and key. Throws when it cannot be priced or dialled. */
  private async prepare(job: ReportTranslationJob, locale: string): Promise<ReportTranslationPlan> {
    const markdown =
      job.reportRevision === 0
        ? job.reportMarkdown
        : (await this.reports.findRevision(job.id, job.reportRevision))?.markdown;
    const timeoutMs = this.reader.get(deepReportSettings.translationCallSeconds) * MS_PER_SECOND;
    const candidate = await this.models.candidate(timeoutMs, DEEP_NOTES_ROLE);
    const choice = candidate === null ? null : await this.models.choice(candidate, timeoutMs);
    const connection =
      choice === null ? null : await this.models.connection(choice.connector, timeoutMs);
    if (markdown === undefined || choice === null || connection === null) {
      throw this.unavailable();
    }
    // The one stored translation serves the owner and shared readers, so it is made from the text anyone may see.
    const parts = splitForTranslation(
      publicReportTextOf(markdown),
      this.reader.get(deepReportSettings.translationChunkChars),
    );
    return { locale, parts, choice, connection, timeoutMs };
  }

  private worstPart(run: ReportTranslationModel, part: string): number {
    const prompt = promptOf(run.locale, part);
    return modelCostMicroUsd(
      run.choice,
      Math.ceil((prompt.system.length + prompt.user.length) / DEEP_MODEL_CHARS_PER_TOKEN_UPPER),
      maxOutputOf(part),
    );
  }

  private worstOf(run: ReportTranslationWork): number {
    return run.parts.reduce((sum, part) => sum + this.worstPart(run, part), 0);
  }

  private async run(run: ReportTranslationRun): Promise<void> {
    let cost = 0;
    let translated: string | null = null;
    try {
      const done: string[] = [];
      for (const part of run.parts) {
        if (!(await this.reports.stillClaimed(run.translationId, run.spendId))) {
          break;
        }
        const prompt = promptOf(run.locale, part);
        const reply = await this.models.complete(
          run.choice,
          run.connection,
          prompt,
          run.timeoutMs,
          maxOutputOf(part),
        );
        // Sent with no usable answer: it may be billed, so it counts at its worst.
        cost +=
          reply.sent && reply.content === null
            ? this.worstPart(run, part)
            : addModelCall(NO_MODEL_SPEND, run.choice, prompt, reply, maxOutputOf(part))
                .costMicroUsd;
        const text = translationOf(reply.content);
        if (text === null || !preservesFacts(part, text)) {
          break;
        }
        done.push(text);
      }
      translated = done.length === run.parts.length ? done.join('\n\n') : null;
    } catch (error) {
      this.logger.warn(`research.deep translation failed: ${describeErrorForLog(error)}`);
    }
    try {
      await this.reports.finishTranslation({
        translationId: run.translationId,
        spendId: run.spendId,
        markdown: translated,
        costMicroUsd: cost,
        now: new Date(),
      });
    } catch (error) {
      // The hold stays counted for the day, so a lost booking can never let more be spent.
      this.logger.error(
        `research.deep translation not booked costMicroUsd=${String(cost)}: ${describeErrorForLog(error)}`,
      );
    }
  }
}
