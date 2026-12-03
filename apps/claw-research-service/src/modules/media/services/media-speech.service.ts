import { Injectable, Logger } from '@nestjs/common';

import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { ResearchUsageService } from '../../../common/services/research-usage.service';
import { sha256Hex } from '../../../common/utilities/crypto.utility';
import { waitAtMost } from '../../../common/utilities/wait-at-most.utility';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { hostLaneKey } from '../../research/utilities/fetch-batch.utility';
import { MediaTranscriptionClient } from '../clients/media-transcription.client';
import {
  SPEECH_CACHE_PREFIX,
  SPEECH_CACHE_TTL_SECONDS,
  SPEECH_CRAWL_WAIT_MS,
  SPEECH_DOWNLOAD_TIMEOUT_MS,
  SPEECH_FINISH_MARGIN_MS,
  SPEECH_ONE_FILE_NOTE,
  SPEECH_REDIS_TIMEOUT_MS,
  SPEECH_REFUSAL_CACHE_TTL_SECONDS,
} from '../constants/media-speech.constants';
import { SpeechRefusal } from '../enums/speech-refusal.enum';
import { TranscribeMediaOutcome } from '../enums/transcribe-media-outcome.enum';
import {
  isTransientRefusal,
  nothingSpoken,
  pendingNote,
  refusalNote,
  speechResultOf,
  unspentSettlement,
} from '../utilities/speech-evidence.utility';
import { selectUserMedia } from '../utilities/user-media.utility';
import { MediaDownloadService } from './media-download.service';
import { SpeechAdmissionService } from './speech-admission.service';
import type {
  MediaDownloadResult,
  MediaTranscriptionAnswer,
  SpeechJobInput,
  SpeechJobResult,
  SpeechReserved,
  SpeechRun,
  SpeechRunInput,
  SpeechRunResult,
} from '../types/media-speech.types';

/**
 * Speech to text for audio or video the USER linked (research engine B6, ADR-251). The platform
 * pays; the user is charged nothing. It starts beside the search so it uses the run's own time, and
 * the run never waits for it past its deadline: a late transcript is still recorded and paid for,
 * and answers the same user's next ask from the cache.
 */
@Injectable()
export class MediaSpeechService {
  private readonly logger = new Logger(MediaSpeechService.name);
  /** One job per user and address at a time: a second round joins it and pays nothing again. */
  private readonly running = new Map<string, Promise<SpeechJobResult>>();

  constructor(
    private readonly admission: SpeechAdmissionService,
    private readonly downloader: MediaDownloadService,
    private readonly client: MediaTranscriptionClient,
    private readonly usage: ResearchUsageService,
    private readonly spend: ResearchSpendService,
    private readonly redis: RedisService,
  ) {}

  start(input: SpeechRunInput): SpeechRun {
    const selection = selectUserMedia({
      userMediaUrls: input.dto.userMediaUrls,
      writtenUrls: input.writtenUrls,
      excludes: input.excludes,
    });
    const { target } = selection;
    if (target === null || input.dto.workflow === ResearchWorkflowKind.SEARCH_ONLY) {
      // A search-only run opens no link; the page reader says so for every written address.
      const searchOnly = input.dto.workflow === ResearchWorkflowKind.SEARCH_ONLY;
      return {
        claimed: false,
        pageUrls: searchOnly ? [...input.writtenUrls] : selection.pageUrls,
        collect: () => Promise.resolve(nothingSpoken()),
      };
    }
    const deadlineAt =
      input.dto.workflow === ResearchWorkflowKind.SITE_CRAWL
        ? Date.now() + SPEECH_CRAWL_WAIT_MS
        : input.workDeadlineAt - SPEECH_FINISH_MARGIN_MS;
    const job = this.jobFor({ userId: input.userId, runId: input.runId, url: target });
    const extra = selection.skipped > 0 ? [SPEECH_ONE_FILE_NOTE] : [];
    return {
      claimed: true,
      pageUrls: selection.pageUrls,
      collect: () => this.collect(job, target, deadlineAt, extra),
    };
  }

  private async collect(
    job: Promise<SpeechJobResult>,
    url: string,
    deadlineAt: number,
    extra: readonly string[],
  ): Promise<SpeechRunResult> {
    const waited = await waitAtMost(job, deadlineAt - Date.now());
    if (!waited.done) {
      this.logger.log(`research.media pending host=${hostLaneKey(url)}`);
      return { item: null, warnings: [pendingNote(url), ...extra], toolsUsed: [] };
    }
    const { item, note } = waited.value;
    return {
      // A copy: the run annotates its items, and the same result may serve another run.
      item: item === null ? null : { ...item },
      warnings: [note, ...extra],
      toolsUsed: item === null ? [] : ['media:speech_to_text'],
    };
  }

  private jobFor(input: SpeechJobInput): Promise<SpeechJobResult> {
    const key = `${SPEECH_CACHE_PREFIX}${sha256Hex(`${input.userId}\n${input.url}`)}`;
    const existing = this.running.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const job = this.runJob(key, input).finally(() => this.running.delete(key));
    this.running.set(key, job);
    return job;
  }

  /** Never rejects: whatever goes wrong becomes the sentence the user reads. */
  private async runJob(key: string, input: SpeechJobInput): Promise<SpeechJobResult> {
    try {
      return (await this.readCache(key)) ?? (await this.admitAndRun(key, input));
    } catch (error) {
      this.logger.warn(
        `research.media job failed run=${input.runId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { item: null, note: refusalNote(input.url, SpeechRefusal.UNAVAILABLE) };
    }
  }

  private async admitAndRun(key: string, input: SpeechJobInput): Promise<SpeechJobResult> {
    const reservation = await this.admission.reserve(input.userId, input.runId, new Date());
    if (!reservation.allowed) {
      this.logger.log(`research.media refused run=${input.runId} reason=${reservation.reason}`);
      return { item: null, note: refusalNote(input.url, reservation.reason) };
    }
    const file = await this.downloadWithinAllowance(input);
    if (!file.ok) {
      await this.admission.settle(reservation.id, unspentSettlement(file.reason));
      this.logger.log(`research.media refused run=${input.runId} reason=${file.reason}`);
      return { item: null, note: refusalNote(input.url, file.reason) };
    }
    return this.transcribe(key, input, reservation, file);
  }

  /** The download is one `WEB_FETCH` unit of the plan, consumed only when the file arrived. */
  private async downloadWithinAllowance(input: SpeechJobInput): Promise<MediaDownloadResult> {
    let hold: string | null;
    try {
      hold = await this.usage.reserve(input.userId, 'WEB_FETCH', `${input.runId}:media`);
    } catch {
      return { ok: false, reason: SpeechRefusal.FETCH_ALLOWANCE };
    }
    const file = await this.downloader.download(input.url, SPEECH_DOWNLOAD_TIMEOUT_MS);
    await this.usage.settle(hold, file.ok ? 'CONSUME' : 'RELEASE');
    this.spend.record(input.userId, ResearchSpendKind.FETCH, file.ok ? 1 : 0);
    return file;
  }

  private async transcribe(
    key: string,
    input: SpeechJobInput,
    reserved: SpeechReserved,
    file: Extract<MediaDownloadResult, { ok: true }>,
  ): Promise<SpeechJobResult> {
    let answer: MediaTranscriptionAnswer;
    try {
      answer = await this.client.transcribe({
        requestId: reserved.id,
        fileName: file.fileName,
        mimeType: file.mimeType,
        bytes: file.bytes,
        maxSeconds: reserved.seconds,
        maxCostMicroUsd: reserved.maxCostMicroUsd,
      });
    } catch (error) {
      await this.settleUnanswered(reserved, error);
      return { item: null, note: refusalNote(input.url, SpeechRefusal.TRANSCRIPTION_FAILED) };
    }
    await this.book(input, reserved.id, answer);
    const result = speechResultOf(input.url, answer);
    await this.writeCache(key, result, answer);
    return result;
  }

  /** No answer: the call may have been billed, so the whole hold counts against the caps. */
  private async settleUnanswered(reserved: SpeechReserved, error: unknown): Promise<void> {
    this.logger.warn(
      `research.media no answer id=${reserved.id}: ${error instanceof Error ? error.message : 'unknown'}`,
    );
    await this.admission.settle(reserved.id, {
      billedSeconds: reserved.seconds,
      costMicroUsd: reserved.maxCostMicroUsd,
      costKnown: false,
      result: 'NO_ANSWER',
      provider: null,
      model: null,
    });
  }

  /** What the provider billed goes on the item's record and into the research cost ledger. */
  private async book(
    input: SpeechJobInput,
    id: string,
    answer: MediaTranscriptionAnswer,
  ): Promise<void> {
    // A refusal before any provider call spent nothing and uses none of the user's minutes.
    const seconds =
      answer.outcome === TranscribeMediaOutcome.REFUSED ? 0 : Math.ceil(answer.durationSeconds);
    await this.admission.settle(id, {
      billedSeconds: seconds,
      costMicroUsd: answer.costMicroUsd,
      costKnown: answer.costKnown,
      result: answer.reason ?? answer.outcome,
      provider: answer.provider,
      model: answer.model,
    });
    if (seconds > 0 || answer.costMicroUsd > 0) {
      this.spend.recordMedia(input.userId, seconds, answer.costMicroUsd);
    }
    this.logger.log(
      `research.media done run=${input.runId} outcome=${answer.outcome} reason=${answer.reason ?? 'none'} ` +
        `seconds=${String(seconds)} costMicroUsd=${String(answer.costMicroUsd)} costKnown=${String(answer.costKnown)} ` +
        `provider=${answer.provider ?? 'none'} segments=${String(answer.segments.length)}`,
    );
  }

  private async readCache(key: string): Promise<SpeechJobResult | null> {
    try {
      const raw = await this.redis.getBounded(key, SPEECH_REDIS_TIMEOUT_MS);
      return raw === null ? null : (JSON.parse(raw) as SpeechJobResult);
    } catch {
      return null;
    }
  }

  private async writeCache(
    key: string,
    result: SpeechJobResult,
    answer: MediaTranscriptionAnswer,
  ): Promise<void> {
    if (isTransientRefusal(answer)) {
      // An outage says nothing about the file: the next ask must reach file-service again.
      return;
    }
    const delivered = result.item !== null || answer.outcome === TranscribeMediaOutcome.NO_SPEECH;
    try {
      await this.redis.setBounded(
        key,
        JSON.stringify(result),
        delivered ? SPEECH_CACHE_TTL_SECONDS : SPEECH_REFUSAL_CACHE_TTL_SECONDS,
        SPEECH_REDIS_TIMEOUT_MS,
      );
    } catch {
      this.logger.warn('research.media cache not written');
    }
  }
}
