import { HighlightErrorCode } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import { passthroughPlatformCharge } from '../../billing/__tests__/helpers/passthrough-platform-charge.helper';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPlatformChargePort } from '../../contracts/ports/highlight-platform-charge.port';
import { highlightGatewaySpeechSchema } from '../schemas/highlight-gateway-request.schema';
import { HighlightGatewaySourceManager } from '../managers/highlight-gateway-source.manager';

const WAV = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WAVE'),
  Buffer.alloc(64),
]);
const LEASE = { jobId: 'j1', generation: 1, owner: 'w' };
const BODY = {
  lease: LEASE,
  seq: 2,
  audioBase64: WAV.toString('base64'),
  clip: { clipId: 'clip1' },
};
const OK = {
  kind: HighlightTranscriptionOutcomeKind.OK,
  reply: {
    text: 'hello',
    language: 'en',
    provider: 'GEMINI',
    model: 'speech',
    durationSeconds: 8,
    costMicroUsd: 90,
    costKnown: true,
    noSpeech: false,
  },
};
const CHAINS = {
  vision: [],
  text: [],
  speech: [{ connector: 'GEMINI', model: 'whole-video', style: 'GEMINI' }],
  speechClip: [{ connector: 'OPENAI', model: 'clip-model', style: 'OPENAI' }],
};
const BRIEF = {
  revision: 1,
  status: 'READY',
  category: 'GAME',
  sourceLanguage: 'en',
  eventLanguage: 'ar-EG',
  topic: 'Fortnite Chapter 7',
  entities: [],
  glossary: [],
  rules: [],
  greatPlays: [],
  facts: [],
  droppedEntries: 0,
  confidence: 0.9,
};

function build(
  options: {
    job?: Record<string, unknown>;
    clip?: { startMs: number; endMs: number } | null;
    admit?: boolean;
    runningJob?: ReturnType<typeof vi.fn>;
    spent?: boolean;
    charges?: HighlightPlatformChargePort;
    outcome?: unknown;
  } = {},
) {
  const transcribe = vi.fn().mockResolvedValue(options.outcome ?? OK);
  const admit = vi.fn().mockResolvedValue(options.admit ?? true);
  const recordSpeechCosts = vi.fn().mockResolvedValue(undefined);
  const runningJob =
    options.runningJob ??
    vi.fn().mockResolvedValue({
      id: 'j1',
      durationMs: 600_000,
      planSlug: 'pro',
      policyVersion: 3,
      title: 'Fortnite live',
      contextBrief: null,
      ...options.job,
    });
  const manager = new HighlightGatewaySourceManager(
    { runningJob } as never,
    { admit } as never,
    { transcribe } as never,
    {
      isSpent: vi.fn().mockResolvedValue(options.spent ?? false),
      bucketOf: vi.fn().mockReturnValue('b'),
    } as never,
    { recordSpeechCosts } as never,
    {} as never,
    { byVersion: vi.fn().mockResolvedValue({ config: { platformModelChains: CHAINS } }) } as never,
    {
      findClipRange: vi
        .fn()
        .mockResolvedValue(
          options.clip === undefined ? { startMs: 100_000, endMs: 160_000 } : options.clip,
        ),
    } as never,
    options.charges ?? passthroughPlatformCharge(),
  );
  const delivery = { onUndelivered: vi.fn() };
  return { manager, transcribe, admit, recordSpeechCosts, delivery, runningJob };
}

describe('the clip marker on the speech route', () => {
  it('is strict: only a clip id, no model, prompt, language or term', () => {
    const parse = (clip: unknown) =>
      highlightGatewaySpeechSchema.safeParse({ ...BODY, clip }).success;
    expect(parse({ clipId: 'clip1' })).toBe(true);
    expect(parse({ clipId: 'clip1', model: 'gpt' })).toBe(false);
    expect(parse({ clipId: 'clip1', prompt: 'x' })).toBe(false);
    expect(parse({ clipId: 'clip1', language: 'ar' })).toBe(false);
    expect(parse({ clipId: '../etc' })).toBe(false);
    expect(parse({})).toBe(false);
    expect(highlightGatewaySpeechSchema.safeParse({ ...BODY, clip: undefined }).success).toBe(true);
  });
});

describe('the gateway hears a clip again', () => {
  it('uses the clip chain, the brief language over the title and the brief terms', async () => {
    const { manager, transcribe, delivery } = build({
      job: {
        title: 'Live',
        contextBrief: {
          ...BRIEF,
          glossary: [{ term: 'Victory Royale', aliases: [], meaning: 'a win' }],
        },
      },
    });
    await manager.transcribeClip(BODY as never, delivery as never);
    const [, requestId, , , hints] = transcribe.mock.calls[0] ?? [];
    expect(requestId).toBe('hl:j1:clip:clip1:2');
    expect(hints).toMatchObject({
      languageHint: 'ar',
      models: [{ provider: 'OPENAI', model: 'clip-model' }],
    });
    expect((hints as { context: string }).context).toContain('Victory Royale');
  });

  it('falls back to the source language, then to the title script', async () => {
    const both = build({ job: { contextBrief: { ...BRIEF, eventLanguage: null } } });
    await both.manager.transcribeClip(BODY as never, both.delivery as never);
    expect(both.transcribe.mock.calls[0]?.[4]).toMatchObject({ languageHint: 'en' });
    const none = build({
      job: {
        title: 'لايف فورتنايت',
        contextBrief: { ...BRIEF, eventLanguage: null, sourceLanguage: null },
      },
    });
    await none.manager.transcribeClip(BODY as never, none.delivery as never);
    expect(none.transcribe.mock.calls[0]?.[4]).toMatchObject({ languageHint: 'ar' });
  });

  it('sends no hint terms when there is no brief', async () => {
    const { manager, transcribe, delivery } = build({ job: { title: 'Live' } });
    await manager.transcribeClip(BODY as never, delivery as never);
    expect(transcribe.mock.calls[0]?.[4]).toEqual({
      context: 'Title: Live',
      models: [{ provider: 'OPENAI', model: 'clip-model' }],
    });
  });

  it('refuses a job that is not running or whose lease is lost, before any call', async () => {
    const runningJob = vi.fn().mockRejectedValue(new Error('the lease is not held'));
    const { manager, transcribe, admit, delivery } = build({ runningJob });
    await expect(manager.transcribeClip(BODY as never, delivery as never)).rejects.toThrow('lease');
    expect(transcribe).not.toHaveBeenCalled();
    expect(admit).not.toHaveBeenCalled();
  });

  it('refuses a clip the job does not have, and a piece past what the clip can make', async () => {
    const missing = build({ clip: null });
    await expect(
      missing.manager.transcribeClip(BODY as never, missing.delivery as never),
    ).rejects.toThrow('not a clip of this job');
    // 60 s: at most 13 pieces (numbers 0 to 12).
    const past = build();
    await expect(
      past.manager.transcribeClip({ ...BODY, seq: 13 } as never, past.delivery as never),
    ).rejects.toThrow('past the end of this clip');
    await expect(
      past.manager.transcribeClip({ ...BODY, seq: 12 } as never, past.delivery as never),
    ).resolves.toEqual(OK);
    expect(past.transcribe).toHaveBeenCalledTimes(1);
  });

  it('refuses a marker without the clip chain and the clip chain without a marker', async () => {
    const { manager, transcribe, delivery } = build();
    const { clip: _clip, ...whole } = BODY;
    await expect(manager.transcribeClip(whole as never, delivery as never)).rejects.toThrow(
      'go together',
    );
    await expect(manager.transcribe(BODY as never, delivery as never)).rejects.toThrow(
      'go together',
    );
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('counts one clip apart, at four attempts for each piece its length can make', async () => {
    const { manager, admit, transcribe, delivery } = build({ admit: false });
    await expect(manager.transcribeClip(BODY as never, delivery as never)).rejects.toThrow(
      'speech ceiling',
    );
    // 60 s: 13 pieces, 4 attempts each; the key adds the job.
    expect(admit).toHaveBeenCalledWith('speech-clip:clip1', 'j1', 52);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('bounds a 180 s clip by its own length: at most 37 pieces', async () => {
    const { manager, admit, delivery } = build({ clip: { startMs: 0, endMs: 180_000 } });
    await manager.transcribeClip({ ...BODY, seq: 36 } as never, delivery as never);
    expect(admit).toHaveBeenCalledWith('speech-clip:clip1', 'j1', 37 * 4);
    await expect(
      manager.transcribeClip({ ...BODY, seq: 37 } as never, delivery as never),
    ).rejects.toThrow('past the end of this clip');
  });

  it('gives no call once the daily cap is spent, as a transient answer the worker reads as null', async () => {
    const { manager, transcribe, delivery } = build({ spent: true });
    await expect(manager.transcribeClip(BODY as never, delivery as never)).resolves.toEqual({
      kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
    });
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('never cuts a sent request, and books a reply the worker never read under the clip and piece', async () => {
    const { manager, transcribe, recordSpeechCosts, delivery } = build();
    await manager.transcribeClip(BODY as never, delivery as never);
    // The call itself is sent with a signal nobody aborts.
    expect((transcribe.mock.calls[0]?.[2] as AbortSignal).aborted).toBe(false);
    const undelivered = delivery.onUndelivered.mock.calls[0]?.[0] as () => void;
    undelivered();
    await vi.waitFor(() => expect(recordSpeechCosts).toHaveBeenCalledTimes(1));
    const [jobId, rows] = recordSpeechCosts.mock.calls[0] as [string, Array<{ key: string }>];
    expect(jobId).toBe('j1');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key).toMatch(/^hl-stt:j1:clip:clip1:2:/u);
  });
});

describe('the gateway charges a clip heard again (ADR-303)', () => {
  function recording(paused = false) {
    const calls: unknown[] = [];
    const works: unknown[] = [];
    const charges: HighlightPlatformChargePort = {
      run: async (call, work) => {
        calls.push(call);
        if (paused) {
          return { kind: HighlightChargeOutcomeKind.PAUSED, reason: 'APPROVED_CAP' } as never;
        }
        const done = await work();
        works.push(done);
        return {
          kind: HighlightChargeOutcomeKind.COMPLETED,
          value: done.value,
          chargedMicroUsd: 90n,
        } as never;
      },
    };
    return { charges, calls, works };
  }

  it('asks the port to charge the reply cost, under the piece request id', async () => {
    const { charges, calls, works } = recording();
    const { manager, delivery } = build({ charges });
    await expect(manager.transcribeClip(BODY as never, delivery as never)).resolves.toEqual(OK);
    expect(calls).toEqual([
      expect.objectContaining({
        category: HighlightPlatformChargeCategory.CLIP_REHEAR,
        jobId: 'j1',
        requestId: 'hl:j1:clip:clip1:2',
      }),
    ]);
    expect(works).toEqual([expect.objectContaining({ isUsable: true, costMicroUsd: 90n })]);
  });

  it('charges nothing for a reply that did not hear, or whose cost is unknown', async () => {
    const failed = recording();
    const refused = build({
      charges: failed.charges,
      outcome: { kind: HighlightTranscriptionOutcomeKind.TRANSIENT },
    });
    await refused.manager.transcribeClip(BODY as never, refused.delivery as never);
    expect(failed.works).toEqual([
      expect.objectContaining({ isUsable: false, costMicroUsd: null }),
    ]);
    const unknown = recording();
    const noCost = build({
      charges: unknown.charges,
      outcome: { ...OK, reply: { ...OK.reply, costKnown: false } },
    });
    await noCost.manager.transcribeClip(BODY as never, noCost.delivery as never);
    expect(unknown.works).toEqual([
      expect.objectContaining({ isUsable: true, costMicroUsd: null }),
    ]);
  });

  it('is a busy piece, with the audio never sent, when the port pauses the step', async () => {
    const { charges } = recording(true);
    const { manager, transcribe, delivery } = build({ charges });
    await expect(manager.transcribeClip(BODY as never, delivery as never)).resolves.toEqual({
      kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
    });
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('is a busy piece when the meter cannot answer, and passes any other error on', async () => {
    const unavailable: HighlightPlatformChargePort = {
      run: async () => {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
      },
    };
    const meter = build({ charges: unavailable });
    await expect(
      meter.manager.transcribeClip(BODY as never, meter.delivery as never),
    ).resolves.toEqual({
      kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
    });
    const broken: HighlightPlatformChargePort = {
      run: async () => {
        throw new Error('database down');
      },
    };
    const other = build({ charges: broken });
    await expect(
      other.manager.transcribeClip(BODY as never, other.delivery as never),
    ).rejects.toThrow('database down');
  });

  it('never charges the whole-video speech', async () => {
    const { charges, calls } = recording();
    const { manager, transcribe, delivery } = build({ charges });
    const { clip: _clip, ...whole } = BODY;
    await manager.transcribe(whole as never, delivery as never);
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });
});
