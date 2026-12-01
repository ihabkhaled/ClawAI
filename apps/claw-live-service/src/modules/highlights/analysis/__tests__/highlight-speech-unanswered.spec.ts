// A speech call that never answers, and a caller that stops waiting (2026-12-01 follow-up). The
// client states its patience so file-service answers first, books file-service's flagged estimate
// like any cost, and a unit that is aborted still books the reply the platform pays for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pcmToWav } from '../../../processing/utilities/wav.utility';
import { HighlightStage } from '@claw/shared-types';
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

const heard = {
  text: 'hello',
  language: 'en',
  provider: 'GEMINI',
  model: 'speech-model',
  durationSeconds: 9,
  costMicroUsd: 120,
  costKnown: true,
  noSpeech: false,
};
const estimate = {
  provider: 'GEMINI',
  model: 'speech-model',
  reason: 'TIMEOUT',
  durationSeconds: 9,
  inputTokens: null,
  outputTokens: null,
  costMicroUsd: 2_368,
  costKnown: true,
  estimated: true,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HighlightTranscriptionClient: its patience, and leaving early', () => {
  const client = new HighlightTranscriptionClient();
  const send = (signal: AbortSignal, onLate = vi.fn()) =>
    client.transcribe(Buffer.from('wav'), `hl:${JOB_ID}:1`, signal, onLate);

  it('tells file-service how long it waits', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json(heard));
    vi.stubGlobal('fetch', fetchMock);

    await send(new AbortController().signal);

    expect(new Headers(fetchMock.mock.calls[0]?.[1].headers).get('x-caller-timeout-ms')).toBe(
      '60000',
    );
  });

  it('sends nothing when the unit is already aborted', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();

    await expect(send(controller.signal)).resolves.toEqual({
      kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an abort lets go at once, keeps the call open, and hands the late answer over', async () => {
    let answer: (response: Response) => void = () => {};
    let sentSignal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        sentSignal = init.signal ?? undefined;
        return new Promise<Response>((resolve) => (answer = resolve));
      }),
    );
    const controller = new AbortController();
    const onLate = vi.fn();
    const pending = send(controller.signal, onLate);

    controller.abort();

    await expect(pending).resolves.toEqual({ kind: HighlightTranscriptionOutcomeKind.TRANSIENT });
    // The platform pays for the call anyway: it is not cut.
    expect(sentSignal?.aborted).toBe(false);
    expect(onLate).not.toHaveBeenCalled();
    answer(Response.json(heard));
    await vi.waitFor(() => expect(onLate).toHaveBeenCalledTimes(1));
    expect(onLate.mock.calls[0]?.[0]).toMatchObject({ kind: 'OK', reply: heard });
  });

  it('keeps the estimated flag of a call that never answered', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { code: 'TRANSCRIBE_CHUNK_FAILED', failedAttempts: [estimate] },
          { status: 502 },
        ),
      ),
    );

    await expect(send(new AbortController().signal)).resolves.toEqual({
      kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
      failedAttempts: [estimate],
    });
  });
});

describe('what the platform paid is booked, estimated or late', () => {
  let world: AnalysisWorld;
  beforeEach(() => {
    world = new AnalysisWorld();
  });
  const chunk = { seq: 1, startMs: 27_500, endMs: 36_500 };
  const unit = workUnit(HighlightStage.TRANSCRIBE, 'chunk:1', chunk);
  const run = (signal: AbortSignal) => {
    world.tool.extractAudio.mockImplementationOnce(async (request: { outputPath: string }) => {
      world.files.stored.set(request.outputPath, pcmToWav(Buffer.alloc(9 * 32_000), 16_000, 1));
    });
    return world.transcribe.run(stageContext(), { ...unit, attempts: 1 }, signal);
  };
  const costs = () => world.db.rows('highlightProviderCost');

  it('flags an estimate in the ledger, and nothing else as one', async () => {
    world.transcription.transcribe
      .mockResolvedValueOnce({
        kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
        failedAttempts: [estimate],
      })
      .mockResolvedValueOnce({ kind: HighlightTranscriptionOutcomeKind.OK, reply: heard });

    await run(new AbortController().signal);

    expect(costs()).toMatchObject([
      { estimated: true, succeeded: false, costMicroUsd: 2_368n, inputTokens: null },
      { estimated: false, succeeded: true, costMicroUsd: 120n },
    ]);
  });

  it('books a reply that arrived after the unit was aborted, once', async () => {
    const controller = new AbortController();
    let late: ((outcome: unknown) => void) | undefined;
    world.transcription.transcribe.mockImplementation(
      async (_wav, _id, _signal, onLate: (outcome: unknown) => void) => {
        late = onLate;
        controller.abort();
        return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
      },
    );
    await run(controller.signal);
    expect(costs()).toHaveLength(0);

    late?.({
      kind: HighlightTranscriptionOutcomeKind.OK,
      reply: { ...heard, failedAttempts: [estimate] },
    });

    await vi.waitFor(() => expect(costs()).toHaveLength(2));
    expect(costs().map((row) => [row['succeeded'], row['costMicroUsd']])).toEqual([
      [false, 2_368n],
      [true, 120n],
    ]);
    expect(world.transcription.transcribe).toHaveBeenCalledTimes(1);
  });
});
