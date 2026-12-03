import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { TranscribeMediaOutcome } from '../../enums/transcribe-media-outcome.enum';
import { MediaTranscriptionClient } from '../../clients/media-transcription.client';
import { MediaSpeechService } from '../media-speech.service';
import type { ExecuteResearchDto } from '../../../research/dto/execute-research.dto';
import type { MediaDownloadService } from '../media-download.service';
import type { SpeechAdmissionService } from '../speech-admission.service';
import type { ResearchUsageService } from '../../../../common/services/research-usage.service';
import type { ResearchSpendService } from '../../../governance/services/research-spend.service';
import type { RedisService } from '../../../../infrastructure/redis/redis.service';
import type { MediaTranscriptionAnswer, SpeechRunInput } from '../../types/media-speech.types';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      FILE_SERVICE_URL: 'https://file-service:4006',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
    }),
  },
}));

/*
 * file-service scans the bytes before ffmpeg (ADR-262) and answers `200 REFUSED` with reason REJECTED
 * (infected or blocked) or SCANNER_UNAVAILABLE (nothing spent). Each has its own fixed sentence; only
 * the outage is transient and must never be remembered as a refusal.
 */
const URL_A = 'https://media.example.org/talks/session.mp3';
const SIGNATURE = 'Win.Test.EICAR_HDB-1';

const refused = (reason: string): MediaTranscriptionAnswer => ({
  outcome: TranscribeMediaOutcome.REFUSED,
  reason,
  segments: [],
  language: null,
  provider: null,
  model: null,
  durationSeconds: 0,
  costMicroUsd: 0,
  costKnown: true,
});

function harness(answers: MediaTranscriptionAnswer[], client?: unknown) {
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
  const queue = [...answers];
  const fake = {
    transcribe: vi.fn(async () => {
      const next = queue.shift();
      if (next === undefined) {
        throw new Error('no more answers');
      }
      return next;
    }),
  };
  const usage = { reserve: vi.fn(async () => 'hold-1'), settle: vi.fn(async () => {}) };
  const spend = { record: vi.fn(), recordMedia: vi.fn() };
  const service = new MediaSpeechService(
    admission as unknown as SpeechAdmissionService,
    downloader as unknown as MediaDownloadService,
    (client ?? fake) as unknown as MediaTranscriptionClient,
    usage as unknown as ResearchUsageService,
    spend as unknown as ResearchSpendService,
    redis as unknown as RedisService,
  );
  return { service, admission, client: fake, spend, redis };
}

const input = (): SpeechRunInput => ({
  userId: 'user-1',
  runId: 'run-1',
  dto: {
    intent: `What is said in ${URL_A}?`,
    workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
    userMediaUrls: [URL_A],
  } as ExecuteResearchDto,
  writtenUrls: [URL_A],
  excludes: () => false,
  workDeadlineAt: Date.now() + 52_000,
});

describe('MediaSpeechService: the scan refusals of file-service', () => {
  it('says the media was blocked by the safety check, and names no signature, link or file', async () => {
    const h = harness([refused('REJECTED')]);
    const result = await h.service.start(input()).collect();

    expect(result.item).toBeNull();
    expect(result.toolsUsed).toEqual([]);
    const text = result.warnings.join(' ');
    expect(text).toContain('blocked by the safety check');
    expect(text).not.toContain('could not be read');
    expect(text).not.toContain('speech-to-text step failed');
    expect(text).not.toContain(SIGNATURE);
    expect(text).not.toContain('session.mp3');
    expect(text).not.toContain('/talks/');
    // Nothing was spent and none of the user's minutes were used.
    expect(h.spend.recordMedia).not.toHaveBeenCalled();
    expect(h.admission.settle).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ billedSeconds: 0, costMicroUsd: 0, result: 'REJECTED' }),
    );
  });

  it('remembers a blocked file for a short time, so the same bytes are not sent again', async () => {
    const h = harness([refused('REJECTED')]);
    await h.service.start(input()).collect();
    const again = await h.service.start(input()).collect();

    expect(h.client.transcribe).toHaveBeenCalledTimes(1);
    expect(again.warnings.join(' ')).toContain('blocked by the safety check');
  });

  it('says to try again later when the scanner is down, and never caches that outage', async () => {
    const h = harness([refused('SCANNER_UNAVAILABLE'), refused('REJECTED')]);
    const first = await h.service.start(input()).collect();

    expect(first.item).toBeNull();
    const text = first.warnings.join(' ');
    expect(text).toContain('Try again later');
    expect(text).toContain('safety check');
    expect(text).not.toContain('blocked by the safety check');
    expect(h.spend.recordMedia).not.toHaveBeenCalled();
    expect(h.redis.setBounded).not.toHaveBeenCalled();

    // The next ask goes to file-service again, it is not served the outage from the cache.
    const second = await h.service.start(input()).collect();
    expect(h.client.transcribe).toHaveBeenCalledTimes(2);
    expect(second.warnings.join(' ')).toContain('blocked by the safety check');
  });

  it('still reads a transcript once the scanner is back after an outage', async () => {
    const h = harness([
      refused('SCANNER_UNAVAILABLE'),
      {
        outcome: TranscribeMediaOutcome.TRANSCRIBED,
        reason: null,
        segments: [{ startSec: 0, text: 'Welcome.' }],
        language: 'en',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        durationSeconds: 5,
        costMicroUsd: 100,
        costKnown: true,
      },
    ]);
    await h.service.start(input()).collect();
    const second = await h.service.start(input()).collect();
    expect(second.item?.media?.kind).toBe('speech');
  });

  describe('over the wire, through the real client', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it.each([
      ['REJECTED', 'blocked by the safety check', true],
      ['SCANNER_UNAVAILABLE', 'Try again later', false],
    ])('maps the 200 REFUSED answer %s to its own note', async (reason, sentence, cached) => {
      const send = vi.fn(
        async () => new Response(JSON.stringify(refused(reason)), { status: 200 }),
      );
      vi.stubGlobal('fetch', send);
      const h = harness([], new MediaTranscriptionClient());

      const result = await h.service.start(input()).collect();

      expect(send).toHaveBeenCalledTimes(1);
      expect(result.item).toBeNull();
      expect(result.warnings.join(' ')).toContain(sentence);
      expect(result.warnings.join(' ')).not.toContain('speech-to-text step failed');
      expect(h.redis.setBounded).toHaveBeenCalledTimes(cached ? 1 : 0);
    });
  });
});
