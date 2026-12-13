import { passthroughPlatformCharge } from '../../billing/__tests__/helpers/passthrough-platform-charge.helper';
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import { HighlightGatewaySourceManager } from '../managers/highlight-gateway-source.manager';
import { HighlightGatewayRepository } from '../repositories/highlight-gateway.repository';

/**
 * Security pass (rule 69) for the clip marker on the speech route: a lease for job A must never hear
 * a clip of job B. The repository is the real one over a table that keeps both jobs' clips, so the
 * `jobId` in the query is what is under test, not a mock that says "null".
 */
const WAV = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WAVE'),
  Buffer.alloc(64),
]);
const CLIPS = [
  { id: 'clip-a', jobId: 'job-a', startMs: 0, endMs: 60_000 },
  { id: 'clip-b', jobId: 'job-b', startMs: 0, endMs: 60_000 },
];
const OK = { kind: HighlightTranscriptionOutcomeKind.OK, reply: { text: 'x' } };

function build() {
  const findFirst = vi.fn(async ({ where }: { where: { id: string; jobId: string } }) => {
    const row = CLIPS.find((clip) => clip.id === where.id && clip.jobId === where.jobId);
    return row === undefined ? null : { startMs: row.startMs, endMs: row.endMs };
  });
  const repository = new HighlightGatewayRepository({
    highlightClip: { findFirst },
  } as unknown as PrismaService);
  const transcribe = vi.fn().mockResolvedValue(OK);
  const admit = vi.fn().mockResolvedValue(true);
  const runningJob = vi.fn().mockResolvedValue({
    id: 'job-a',
    durationMs: 600_000,
    planSlug: 'pro',
    policyVersion: 1,
    title: 'Live',
    contextBrief: null,
  });
  const manager = new HighlightGatewaySourceManager(
    { runningJob } as never,
    { admit } as never,
    { transcribe } as never,
    { isSpent: vi.fn().mockResolvedValue(false), bucketOf: vi.fn().mockReturnValue('b') } as never,
    { recordSpeechCosts: vi.fn() } as never,
    {} as never,
    {
      byVersion: vi.fn().mockResolvedValue({
        config: { platformModelChains: { speech: [], speechClip: [] } },
      }),
    } as never,
    repository,
    passthroughPlatformCharge(),
  );
  return { manager, findFirst, transcribe, admit };
}

const body = (clipId: string, seq = 0) => ({
  lease: { jobId: 'job-a', generation: 1, owner: 'w' },
  seq,
  audioBase64: WAV.toString('base64'),
  clip: { clipId },
});
const delivery = { onUndelivered: vi.fn() };

describe('a lease of job A on the speech route', () => {
  it('cannot hear a clip of job B: the query names the leased job and nothing is sent or counted', async () => {
    const { manager, findFirst, transcribe, admit } = build();
    await expect(
      manager.transcribeClip(body('clip-b') as never, delivery as never),
    ).rejects.toThrow('not a clip of this job');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'clip-b', jobId: 'job-a' } }),
    );
    expect(transcribe).not.toHaveBeenCalled();
    expect(admit).not.toHaveBeenCalled();
  });

  it('hears its own clip, and not a piece past the clip', async () => {
    const own = build();
    await expect(
      own.manager.transcribeClip(body('clip-a', 12) as never, delivery as never),
    ).resolves.toEqual(OK);
    const past = build();
    await expect(
      past.manager.transcribeClip(body('clip-a', 13) as never, delivery as never),
    ).rejects.toThrow('past the end of this clip');
    expect(past.transcribe).not.toHaveBeenCalled();
  });
});
