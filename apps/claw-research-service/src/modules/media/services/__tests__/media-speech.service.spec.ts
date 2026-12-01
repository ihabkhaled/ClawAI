import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { SpeechRefusal } from '../../enums/speech-refusal.enum';
import { TranscribeMediaOutcome } from '../../enums/transcribe-media-outcome.enum';
import { MediaSpeechService } from '../media-speech.service';
import type { ExecuteResearchDto } from '../../../research/dto/execute-research.dto';
import type { MediaTranscriptionClient } from '../../clients/media-transcription.client';
import type { MediaDownloadService } from '../media-download.service';
import type { SpeechAdmissionService } from '../speech-admission.service';
import type { ResearchUsageService } from '../../../../common/services/research-usage.service';
import type { ResearchSpendService } from '../../../governance/services/research-spend.service';
import type { RedisService } from '../../../../infrastructure/redis/redis.service';
import type { MediaTranscriptionAnswer, SpeechRunInput } from '../../types/media-speech.types';

const URL_A = 'https://media.example.org/talks/session.mp3';

const transcribed: MediaTranscriptionAnswer = {
  outcome: TranscribeMediaOutcome.TRANSCRIBED,
  reason: null,
  segments: [
    { startSec: 0, text: 'Welcome to the session.' },
    { startSec: 75, text: 'The annual inflation rate in October was 24.1 percent.' },
  ],
  language: 'en',
  provider: 'GEMINI',
  model: 'gemini-2.5-flash',
  durationSeconds: 130,
  costMicroUsd: 4200,
  costKnown: true,
};

function harness(overrides: { answer?: Promise<MediaTranscriptionAnswer> } = {}) {
  const store = new Map<string, string>();
  const redis = {
    getBounded: vi.fn(async (key: string) => store.get(key) ?? null),
    setBounded: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
  };
  const admission = {
    reserve: vi.fn(async () => ({
      allowed: true as const,
      id: 'job-1',
      seconds: 600,
      maxCostMicroUsd: 150_000,
    })),
    settle: vi.fn(async () => {}),
  };
  const downloader = {
    download: vi.fn(async () => ({
      ok: true as const,
      bytes: Buffer.from('abc'),
      mimeType: 'audio/mpeg',
      fileName: 'session.mp3',
    })),
  };
  const client = { transcribe: vi.fn(() => overrides.answer ?? Promise.resolve(transcribed)) };
  const usage = {
    reserve: vi.fn(async () => 'hold-1'),
    settle: vi.fn(async () => {}),
  };
  const spend = { record: vi.fn(), recordMedia: vi.fn() };
  const service = new MediaSpeechService(
    admission as unknown as SpeechAdmissionService,
    downloader as unknown as MediaDownloadService,
    client as unknown as MediaTranscriptionClient,
    usage as unknown as ResearchUsageService,
    spend as unknown as ResearchSpendService,
    redis as unknown as RedisService,
  );
  return { service, admission, downloader, client, usage, spend, redis };
}

const input = (patch: Partial<SpeechRunInput> = {}, dto: Partial<ExecuteResearchDto> = {}) => ({
  userId: 'user-1',
  runId: 'run-1',
  dto: {
    intent: `What is said in ${URL_A}?`,
    workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
    userMediaUrls: [URL_A],
    ...dto,
  } as ExecuteResearchDto,
  writtenUrls: [URL_A],
  excludes: () => false,
  workDeadlineAt: Date.now() + 52_000,
  ...patch,
});

describe('MediaSpeechService: speech to text for media the user linked', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it('returns the transcript as one timed source and books who spent what', async () => {
    const h = harness();
    const run = h.service.start(input());
    expect(run.pageUrls).toEqual([]);
    const result = await run.collect();

    expect(result.item?.url).toBe(URL_A);
    expect(result.item?.media).toEqual({
      kind: 'speech',
      language: 'en',
      host: 'media.example.org',
      segments: transcribed.segments,
    });
    expect(result.item?.snippet).toContain('[1:15] The annual inflation rate');
    expect(result.warnings.join(' ')).toContain('media.example.org');
    expect(result.warnings.join(' ')).toContain('speech-to-text');
    expect(result.toolsUsed).toContain('media:speech_to_text');
    expect(h.client.transcribe).toHaveBeenCalledWith(
      expect.objectContaining({ maxSeconds: 600, maxCostMicroUsd: 150_000 }),
    );
    expect(h.usage.reserve).toHaveBeenCalledWith('user-1', 'WEB_FETCH', 'run-1:media');
    expect(h.usage.settle).toHaveBeenCalledWith('hold-1', 'CONSUME');
    expect(h.spend.recordMedia).toHaveBeenCalledWith('user-1', 130, 4200);
    expect(h.admission.settle).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ billedSeconds: 130, costMicroUsd: 4200, costKnown: true }),
    );
  });

  it('does nothing at all when the caller marked no user media', async () => {
    const h = harness();
    const run = h.service.start(input({}, { userMediaUrls: undefined }));
    expect(run.pageUrls).toEqual([URL_A]);
    expect(await run.collect()).toEqual({ item: null, warnings: [], toolsUsed: [] });
    expect(h.admission.reserve).not.toHaveBeenCalled();
    expect(h.downloader.download).not.toHaveBeenCalled();
  });

  it('opens nothing in a search-only run', async () => {
    const h = harness();
    const run = h.service.start(input({}, { workflow: ResearchWorkflowKind.SEARCH_ONLY }));
    expect((await run.collect()).item).toBeNull();
    expect(h.downloader.download).not.toHaveBeenCalled();
  });

  it('says why and downloads nothing when the allowance refuses', async () => {
    const h = harness();
    h.admission.reserve.mockResolvedValue({
      allowed: false,
      reason: SpeechRefusal.NOT_IN_PLAN,
    } as never);
    const result = await h.service.start(input()).collect();
    expect(result.item).toBeNull();
    expect(result.warnings[0]).toContain('plan');
    expect(h.downloader.download).not.toHaveBeenCalled();
    expect(h.usage.reserve).not.toHaveBeenCalled();
  });

  it('releases the fetch unit and bills nothing when the file cannot be downloaded', async () => {
    const h = harness();
    h.downloader.download.mockResolvedValue({ ok: false, reason: SpeechRefusal.ROBOTS } as never);
    const result = await h.service.start(input()).collect();
    expect(result.warnings[0]).toContain('robots');
    expect(h.usage.settle).toHaveBeenCalledWith('hold-1', 'RELEASE');
    expect(h.client.transcribe).not.toHaveBeenCalled();
    expect(h.spend.recordMedia).not.toHaveBeenCalled();
    expect(h.admission.settle).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ billedSeconds: 0, costMicroUsd: 0 }),
    );
  });

  it('downloads nothing when the plan has no page fetch left', async () => {
    const h = harness();
    h.usage.reserve.mockRejectedValue(new Error('PLAN_FEATURE_DISABLED'));
    const result = await h.service.start(input()).collect();
    expect(result.item).toBeNull();
    expect(h.downloader.download).not.toHaveBeenCalled();
  });

  it('books a refused-but-billed attempt', async () => {
    const h = harness({
      answer: Promise.resolve({
        ...transcribed,
        outcome: TranscribeMediaOutcome.FAILED,
        reason: 'BLOCKED',
        segments: [],
        costMicroUsd: 900,
      }),
    });
    const result = await h.service.start(input()).collect();
    expect(result.item).toBeNull();
    expect(h.spend.recordMedia).toHaveBeenCalledWith('user-1', 130, 900);
  });

  it('counts the whole hold against the caps when file-service never answers', async () => {
    const h = harness({ answer: Promise.reject(new Error('timeout')) });
    const result = await h.service.start(input()).collect();
    expect(result.item).toBeNull();
    expect(h.admission.settle).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ billedSeconds: 600, costMicroUsd: 150_000, costKnown: false }),
    );
    expect(h.spend.recordMedia).not.toHaveBeenCalled();
  });

  it('answers with an honest note at the run deadline, then keeps the late result for the next ask', async () => {
    let finish: (value: MediaTranscriptionAnswer) => void = () => {};
    const late = new Promise<MediaTranscriptionAnswer>((resolve) => {
      finish = resolve;
    });
    const h = harness({ answer: late });
    // 40 ms of work time left after the finish margin.
    const first = await h.service.start(input({ workDeadlineAt: Date.now() + 3_040 })).collect();
    expect(first.item).toBeNull();
    expect(first.warnings[0]).toContain('did not finish');

    // A second ask while it runs joins the same job: nothing is downloaded or paid twice.
    const second = h.service.start(input());
    finish(transcribed);
    expect((await second.collect()).item?.media?.kind).toBe('speech');
    await vi.waitFor(() => expect(h.spend.recordMedia).toHaveBeenCalledTimes(1));

    const third = await h.service.start(input()).collect();
    expect(third.item?.media?.segments).toHaveLength(2);
    expect(h.downloader.download).toHaveBeenCalledTimes(1);
    expect(h.client.transcribe).toHaveBeenCalledTimes(1);
  });

  it('never serves one user the transcript another user paid for', async () => {
    const h = harness();
    await h.service.start(input()).collect();
    await h.service.start(input({ userId: 'user-2' })).collect();
    expect(h.client.transcribe).toHaveBeenCalledTimes(2);
  });

  it('waits longer on a crawl, whose caller waits five minutes', async () => {
    let finish: (value: MediaTranscriptionAnswer) => void = () => {};
    const slow = new Promise<MediaTranscriptionAnswer>((resolve) => {
      finish = resolve;
    });
    const h = harness({ answer: slow });
    const run = h.service.start(
      input({ workDeadlineAt: Date.now() + 3_010 }, { workflow: ResearchWorkflowKind.SITE_CRAWL }),
    );
    setTimeout(() => finish(transcribed), 80);
    expect((await run.collect()).item).not.toBeNull();
  });

  it('says that only one linked file is transcribed per run', async () => {
    const second = 'https://media.example.org/talks/two.mp3';
    const h = harness();
    const result = await h.service
      .start(input({ writtenUrls: [URL_A, second] }, { userMediaUrls: [URL_A, second] }))
      .collect();
    expect(result.warnings.join(' ')).toContain('one linked audio or video file');
  });
});
