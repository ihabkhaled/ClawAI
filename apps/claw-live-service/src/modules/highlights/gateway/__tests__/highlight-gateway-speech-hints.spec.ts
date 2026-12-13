import { passthroughPlatformCharge } from '../../billing/__tests__/helpers/passthrough-platform-charge.helper';
import { describe, expect, it, vi } from 'vitest';

import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import { HIGHLIGHT_STT_PIECE_SEQ_BASE } from '../../analysis/constants/highlight-analysis.constants';
import { HighlightGatewaySourceManager } from '../managers/highlight-gateway-source.manager';

const WAV = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WAVE'),
  Buffer.alloc(64),
]);
const BODY = {
  lease: { jobId: 'j1', generation: 1, owner: 'w' },
  seq: HIGHLIGHT_STT_PIECE_SEQ_BASE,
  audioBase64: WAV.toString('base64'),
};
const OK = { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };

function build(job: Record<string, unknown>, platformModelChains: Record<string, unknown>) {
  const transcribe = vi.fn().mockResolvedValue(OK);
  const byVersion = vi.fn().mockResolvedValue({ config: { platformModelChains } });
  const manager = new HighlightGatewaySourceManager(
    {
      runningJob: vi.fn().mockResolvedValue({
        id: 'j1',
        durationMs: 600_000,
        planSlug: 'pro',
        policyVersion: 3,
        ...job,
      }),
    } as never,
    { admit: vi.fn().mockResolvedValue(true) } as never,
    { transcribe } as never,
    { isSpent: vi.fn().mockResolvedValue(false), bucketOf: vi.fn().mockReturnValue('b') } as never,
    {} as never,
    {} as never,
    { byVersion } as never,
    { findClipRange: vi.fn().mockResolvedValue({ startMs: 0, endMs: 60_000 }) } as never,
    passthroughPlatformCharge(),
  );
  const delivery = { onUndelivered: vi.fn() };
  return { manager, transcribe, byVersion, delivery };
}

const CHAINS = {
  vision: [],
  text: [],
  speech: [{ connector: 'GEMINI', model: 'gemini-3.5-flash', style: 'GEMINI' }],
  speechClip: [{ connector: 'OPENAI', model: 'gpt-4o-mini-transcribe', style: 'OPENAI' }],
};

describe('the gateway speech call tells file-service about the job', () => {
  it('sends the title language, the context and the pinned speech chain', async () => {
    const { manager, transcribe, byVersion, delivery } = build(
      { title: 'لايف فورتنايت', contextBrief: null },
      CHAINS,
    );
    await manager.transcribe(BODY as never, delivery as never);
    expect(byVersion).toHaveBeenCalledWith(3);
    expect(transcribe.mock.calls[0]?.[4]).toEqual({
      languageHint: 'ar',
      context: 'Title: لايف فورتنايت',
      models: [{ provider: 'GEMINI', model: 'gemini-3.5-flash' }],
    });
  });

  it('prefers the clip chain only through transcribeClip', async () => {
    const { manager, transcribe, delivery } = build({ title: 'Live', contextBrief: null }, CHAINS);
    await manager.transcribeClip(
      { ...BODY, seq: 0, clip: { clipId: 'clip1' } } as never,
      delivery as never,
    );
    expect(transcribe.mock.calls[0]?.[4]).toMatchObject({
      models: [{ provider: 'OPENAI', model: 'gpt-4o-mini-transcribe' }],
    });
  });

  it('sends no models when the pinned policy has no speech chain, and still the context', async () => {
    const { manager, transcribe, delivery } = build(
      { title: 'Live', contextBrief: null },
      { vision: [], text: [] },
    );
    await manager.transcribe(BODY as never, delivery as never);
    expect(transcribe.mock.calls[0]?.[4]).toEqual({ context: 'Title: Live' });
  });

  it('sends an empty hint object when there is nothing to say', async () => {
    const { manager, transcribe, delivery } = build(
      { title: null, contextBrief: null },
      { vision: [], text: [] },
    );
    await manager.transcribe(BODY as never, delivery as never);
    expect(transcribe.mock.calls[0]?.[4]).toEqual({});
  });

  it('goes on without models when the pinned policy cannot be read', async () => {
    const { manager, transcribe, byVersion, delivery } = build(
      { title: 'Live', contextBrief: null },
      CHAINS,
    );
    byVersion.mockRejectedValue(new Error('down'));
    await expect(manager.transcribe(BODY as never, delivery as never)).resolves.toEqual(OK);
    expect(transcribe.mock.calls[0]?.[4]).toEqual({ context: 'Title: Live' });
  });
});
