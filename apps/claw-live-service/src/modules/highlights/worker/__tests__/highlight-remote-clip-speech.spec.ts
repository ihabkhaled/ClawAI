import { describe, expect, it, vi } from 'vitest';

import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HIGHLIGHT_GATEWAY_PATHS } from '../../gateway/constants/highlight-gateway.constants';
import { HighlightRemoteTranscriptionClient } from '../clients/highlight-remote-transcription.client';
import { HighlightGatewayUnavailableError } from '../errors/highlight-gateway-unavailable.error';

const LEASE = { jobId: 'job1', generation: 4, owner: 'worker-1' };
const WAV = Buffer.from('RIFF....WAVE-audio');

function build(
  call = vi.fn().mockResolvedValue({ kind: HighlightTranscriptionOutcomeKind.TRANSIENT }),
) {
  const required = vi.fn().mockReturnValue(LEASE);
  const client = new HighlightRemoteTranscriptionClient({ call } as never, { required } as never);
  return { client, call, required };
}

describe('the worker speech client', () => {
  it('sends a TRANSCRIBE piece as before: lease, number and audio', async () => {
    const { client, call } = build();
    await client.transcribe(WAV, 'hl:job1:10010', new AbortController().signal);
    expect(call.mock.calls[0]?.[0]).toBe(HIGHLIGHT_GATEWAY_PATHS.speech);
    expect(call.mock.calls[0]?.[1]).toEqual({
      lease: LEASE,
      seq: 10_010,
      audioBase64: WAV.toString('base64'),
    });
  });

  it('sends a clip piece with the marker only: no prompt, model, language, term or policy', async () => {
    const { client, call, required } = build();
    const signal = new AbortController().signal;
    await client.transcribe(WAV, 'hl:job1:clip:clip9:4', signal);
    expect(required).toHaveBeenCalledWith('job1');
    expect(call.mock.calls[0]?.[1]).toEqual({
      lease: LEASE,
      seq: 4,
      clip: { clipId: 'clip9' },
      audioBase64: WAV.toString('base64'),
    });
    expect(call.mock.calls[0]?.[3]).toMatchObject({ signal });
  });

  it('reads a clip piece as null-able: a refusal or an unreachable gateway is transient, a lost lease is not', async () => {
    const refused = build(vi.fn().mockRejectedValue(new HighlightGatewayUnavailableError(null)));
    await expect(
      refused.client.transcribe(WAV, 'hl:job1:clip:clip9:0', new AbortController().signal),
    ).resolves.toEqual({ kind: HighlightTranscriptionOutcomeKind.TRANSIENT });
    const lost = build(vi.fn().mockRejectedValue(new HighlightLeaseLostError()));
    await expect(
      lost.client.transcribe(WAV, 'hl:job1:clip:clip9:0', new AbortController().signal),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
  });

  it('does not take a malformed clip id for a clip: it is a plain piece number', async () => {
    const { client, call } = build();
    await client.transcribe(WAV, 'hl:job1:clip:clip9:4:extra', new AbortController().signal);
    expect(call.mock.calls[0]?.[1]).not.toHaveProperty('clip');
  });
});
