// Every speech-to-text call the platform paid for is booked once, when its reply arrives: also the
// cut-off, empty, blocked and refused ones file-service reports in `failedAttempts`, and the pieces
// of a chunk that is then retried or fails. A content-policy block (TRANSCRIBE_CHUNK_BLOCKED) is
// permanent: that piece is never sent again.
import { readFileSync } from 'node:fs';

import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TRANSCRIBE_CHUNK_BLOCKED_CODE } from '../../../processing/constants/processing.constants';
import { pcmToWav } from '../../../processing/utilities/wav.utility';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { UnitOutcome } from '../../contracts/types/highlight-stage.types';
import { highlightGatewaySpeechReplySchema } from '../../gateway/schemas/highlight-gateway-reply.schema';
import { HighlightTranscriptionClient } from '../clients/highlight-transcription.client';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import { AnalysisWorld, JOB_ID, stageContext, workUnit } from './support/highlight-analysis-world';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      FILE_SERVICE_URL: 'http://file-service:4005',
      INTER_SERVICE_AUTH_TOKEN: 'spec-service-token',
    }),
  },
}));

type CostTable = { createMany: (args: unknown) => Promise<unknown> };

const attempt = (overrides: Record<string, unknown> = {}) => ({
  provider: 'GEMINI',
  model: 'speech-model',
  reason: 'TRUNCATED',
  durationSeconds: 9,
  inputTokens: 278,
  outputTokens: 5,
  costMicroUsd: 41,
  costKnown: true,
  ...overrides,
});
const reply = (text: string, overrides: Record<string, unknown> = {}) => ({
  kind: HighlightTranscriptionOutcomeKind.OK,
  reply: {
    text,
    language: 'english',
    provider: 'PROVIDER',
    model: 'speech-model',
    durationSeconds: 9,
    costMicroUsd: 120,
    costKnown: true,
    noSpeech: false,
    ...overrides,
  },
});
const transient = (failedAttempts: unknown[] = [attempt()]) => ({
  kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
  failedAttempts,
});
const blocked = () => ({
  kind: HighlightTranscriptionOutcomeKind.BLOCKED,
  failedAttempts: [attempt({ reason: 'BLOCKED', outputTokens: 0, costMicroUsd: 28 })],
});

/** 29 s of 16 kHz mono noise with two pauses: three pieces, seq 10010 to 10012. */
const spokenWav = (): Buffer => {
  const pcm = Buffer.alloc(29 * 32_000);
  for (let sample = 0; sample < 29 * 16_000; sample += 1) {
    const ms = sample / 16;
    const silent = (ms >= 8_000 && ms < 8_600) || (ms >= 17_000 && ms < 17_500);
    pcm.writeInt16LE(silent ? 0 : ((sample * 7_919) % 16_000) - 8_000, sample * 2);
  }
  return pcmToWav(pcm, 16_000, 1);
};

const chunk = { seq: 1, startMs: 27_500, endMs: 56_500 };
const unit = workUnit(HighlightStage.TRANSCRIBE, 'chunk:1', chunk);

let world: AnalysisWorld;
beforeEach(() => {
  world = new AnalysisWorld();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const withAudio = (): void => {
  world.tool.extractAudio.mockImplementationOnce(async (request: { outputPath: string }) => {
    world.files.stored.set(request.outputPath, spokenWav());
  });
};
/** Answers by piece number; each piece's last answer repeats. */
const answers = (bySeq: Record<string, unknown[]>): void => {
  world.transcription.transcribe.mockImplementation(async (_wav: Buffer, requestId: string) => {
    const queue = bySeq[requestId.split(':').at(-1) ?? ''] ?? [reply('Words.')];
    return queue.length > 1 ? queue.shift() : queue[0];
  });
};
const run = (attempts = 1): Promise<UnitOutcome> => {
  withAudio();
  return world.transcribe.run(stageContext(), { ...unit, attempts }, new AbortController().signal);
};
const persist = async (outcome: UnitOutcome): Promise<void> => {
  if (outcome.kind !== HighlightUnitOutcomeKind.DONE) throw new Error(outcome.kind);
  await world.transcribe.persist(world.db.client, JOB_ID, outcome.result);
};
const costs = () => world.db.rows('highlightProviderCost');
const total = (): number => costs().reduce((sum, row) => sum + Number(row['costMicroUsd']), 0);
const sentTo = (seq: number): number =>
  world.transcription.transcribe.mock.calls.filter((call) => String(call[1]).endsWith(String(seq)))
    .length;

describe('speech cost of every billed call', () => {
  it('books a cut-off attempt beside the transcript, each once however often it persists', async () => {
    answers({ '10010': [reply('One.', { failedAttempts: [attempt()] })] });

    const outcome = await run();
    await persist(outcome);
    await persist(outcome);

    expect(costs()).toHaveLength(4);
    expect(total()).toBe(120 * 3 + 41);
    expect(costs().filter((row) => row['succeeded'] === false)).toMatchObject([
      {
        stage: 'TRANSCRIBE',
        jobId: JOB_ID,
        provider: 'GEMINI',
        model: 'speech-model',
        units: 9,
        inputTokens: 278,
        outputTokens: 5,
        costMicroUsd: 41n,
        freeJob: false,
      },
    ]);
  });

  it('keeps the cost of a try that ends in a retry, and adds the next try apart', async () => {
    answers({ '10011': [transient()] });

    await expect(run()).resolves.toMatchObject({ kind: HighlightUnitOutcomeKind.RETRY });

    // 10010 was heard and paid for; 10011 failed twice (asked again once), each time billed.
    expect(total()).toBe(120 + 41 * 2);
    expect(costs()).toHaveLength(3);

    answers({});
    await persist(await run(2));

    expect(total()).toBe(120 + 41 * 2 + 120 * 3);
    expect(costs()).toHaveLength(6);
  });

  it('counts a Free job’s failed attempts against the Free cap, unknown cost as unknown', async () => {
    world.db.insert('highlightJob', { id: JOB_ID, planSlug: 'free' });
    answers({
      '10010': [transient([attempt({ costKnown: false, costMicroUsd: 0 })]), reply('A.')],
    });

    await run();

    expect(costs().every((row) => row['freeJob'] === true)).toBe(true);
    expect(costs().find((row) => row['succeeded'] === false)).toMatchObject({ costMicroUsd: null });
  });

  it('a cost row that cannot be written does not fail the unit, and persist books the transcript', async () => {
    answers({});
    const table = (world.db.delegates as unknown as Record<string, CostTable>)[
      'highlightProviderCost'
    ];
    const write = vi
      .spyOn(table as CostTable, 'createMany')
      .mockRejectedValueOnce(new Error('database down'));

    const outcome = await run();
    await persist(outcome);

    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(costs()).toHaveLength(3);
    write.mockRestore();
  });
});

describe('a permanently blocked piece', () => {
  it('is not asked again: the chunk keeps the other pieces on its first try', async () => {
    answers({ '10011': [blocked()] });

    const outcome = await run();
    await persist(outcome);

    expect(sentTo(10_011)).toBe(1);
    expect(sentTo(10_012)).toBe(1);
    expect(world.db.rows('highlightTranscriptSegment').map((row) => row['seq'])).toEqual([
      10_010, 10_012,
    ]);
    expect(total()).toBe(120 * 2 + 28);
  });

  it('stays unsent when another piece makes the chunk run again', async () => {
    answers({ '10010': [blocked()], '10012': [transient([])] });
    await expect(run()).resolves.toMatchObject({ kind: HighlightUnitOutcomeKind.RETRY });

    answers({});
    const outcome = await run(2);
    await persist(outcome);

    expect(sentTo(10_010)).toBe(1);
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(costs().filter((row) => row['succeeded'] === false)).toHaveLength(1);
  });

  it('fails the chunk at once, without retries, when most of it is blocked', async () => {
    answers({ '10010': [blocked()], '10011': [blocked()] });

    await expect(run()).resolves.toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED,
    });
    expect(world.transcription.transcribe).toHaveBeenCalledTimes(3);
    expect(total()).toBe(120 + 28 * 2);
  });
});

describe('transcribe-chunk client: billed attempts and the permanent code', () => {
  const send = async (status: number, body: unknown) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(body, { status })),
    );
    return new HighlightTranscriptionClient().transcribe(
      Buffer.from('wav'),
      `hl:${JOB_ID}:1`,
      new AbortController().signal,
    );
  };

  it('reads TRANSCRIBE_CHUNK_BLOCKED as permanent, with what it cost', async () => {
    const outcome = await send(422, {
      code: 'TRANSCRIBE_CHUNK_BLOCKED',
      failedAttempts: [attempt()],
    });

    expect(outcome).toEqual({
      kind: HighlightTranscriptionOutcomeKind.BLOCKED,
      failedAttempts: [attempt()],
    });
    // The worker hears the same answer through the gateway.
    expect(highlightGatewaySpeechReplySchema.parse(outcome)).toEqual(outcome);
  });

  it('keeps a temporary 502 temporary, with what it cost', async () => {
    const outcome = await send(502, {
      code: 'TRANSCRIBE_CHUNK_FAILED',
      failedAttempts: [attempt()],
    });

    expect(outcome).toEqual({
      kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
      failedAttempts: [attempt()],
    });
    expect(highlightGatewaySpeechReplySchema.parse(outcome)).toEqual(outcome);
  });

  it('keeps the transcript of an answer whose attempt list cannot be read', async () => {
    const outcome = await send(200, { ...reply('hi').reply, failedAttempts: [{ nonsense: 1 }] });

    expect(outcome).toMatchObject({ kind: HighlightTranscriptionOutcomeKind.OK });
  });

  // The wire code is file-service's; a made-up one would read as an ordinary refusal.
  it('matches the code file-service sends', () => {
    // Relative to this app's folder, where vitest runs.
    const source = readFileSync(
      '../claw-file-service/src/common/enums/transcribe-chunk-error-code.enum.ts',
      'utf8',
    );
    expect(source).toContain(`BLOCKED = '${TRANSCRIBE_CHUNK_BLOCKED_CODE}'`);
  });
});
