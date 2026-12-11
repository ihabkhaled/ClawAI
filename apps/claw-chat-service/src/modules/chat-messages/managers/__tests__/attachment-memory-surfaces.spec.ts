import { vi } from 'vitest';

// What a helper saw in an attachment must be saved by every chat surface (rules/59). Single chat is
// pinned by answer-record.characterization.spec.ts, Consensus by its own spec and the seven labs by
// attachment-only-labs.spec.ts; Compare and Escalation are pinned here.
import { EscalationChainManager } from '../escalation-chain.manager';
import { ParallelExecutionManager } from '../parallel-execution.manager';

const SEEN = {
  fileId: 'f-1',
  filename: 'shot.png',
  helperProvider: 'GEMINI',
  helperModel: 'gemini-2.5-flash',
  text: 'a red door',
};

describe('attachment memory on Compare and Escalation answers', () => {
  it('a Compare lane copies it from the model response to the stored message', () => {
    const manager = Object.create(ParallelExecutionManager.prototype) as ParallelExecutionManager;

    const lane = manager['laneExtras']({ imageObservations: [SEEN] } as never);

    expect(lane.imageObservations).toEqual([SEEN]);
    expect(manager['buildLaneFindingsMetaPart']({ ...lane } as never)).toEqual({
      imageObservations: [SEEN],
    });
  });

  it('Escalation saves what any tier saw on the one answer it keeps', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'saved-1' });
    const manager = Object.create(EscalationChainManager.prototype) as EscalationChainManager;
    // Assigned afterwards: intersecting with a private member's name would type it `never`.
    Object.assign(manager, { chatMessagesRepository: { create } });

    await manager['storeChainResult'](
      'th-1',
      { finalAnswer: 'a', finalProvider: 'GROK', finalModel: 'm', stepResults: [] } as never,
      null,
      undefined,
      [{ imageObservations: [SEEN] }, {}],
    );

    const stored = create.mock.calls.at(0)?.at(0) as { metadata: Record<string, unknown> };
    expect(stored.metadata['imageObservations']).toEqual([SEEN]);
  });
});
