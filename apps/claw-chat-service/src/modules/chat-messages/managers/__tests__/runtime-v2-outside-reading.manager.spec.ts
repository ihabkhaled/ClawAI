import { type Mock, vi } from 'vitest';

import { PaygSurface } from '@claw/shared-types';

import { RuntimeRunStoppedException } from '../../../../common/errors';
import { RoutingMode } from '../../../../generated/prisma';
import type { AssembledContext } from '../../types/context.types';
import type { RuntimeV2BoundInput } from '../../types/runtime-v2-store.types';
import { RuntimeV2OutsideReadingManager } from '../runtime-v2-outside-reading.manager';

const binding = {
  threadId: 't1',
  messageId: 'm1',
  runId: 'r1',
  provider: 'OPENAI',
  model: 'gpt',
} as unknown as RuntimeV2BoundInput;
const context = {
  fileContents: [{ id: 'f1', extractedText: 'cut' }],
  oversizedFiles: [{ fileId: 'f1' }],
  modelBudget: undefined,
} as unknown as AssembledContext;
const turn = {
  words: 'sum it',
  routingMode: RoutingMode.MANUAL_MODEL,
  threadRoutingMode: null,
  threadSettings: undefined,
  onReply: vi.fn(),
};

function harness(readFor: Mock) {
  const messages = {
    findById: vi.fn().mockResolvedValue({ metadata: { readOnly: true } }),
    updateMetadata: vi.fn(),
  };
  const moduleRef = { get: vi.fn().mockReturnValue({ readFor }) };
  const manager = new RuntimeV2OutsideReadingManager(moduleRef as never, messages as never);
  return { manager, messages };
}

describe('RuntimeV2OutsideReadingManager', () => {
  it('keeps the notes on the run message and never asks for each-part mode', async () => {
    const readFor = vi.fn().mockResolvedValue({
      answer: null,
      context: { ...context, fileContents: [{ id: 'f1', extractedText: 'notes' }] },
    });
    const { manager, messages } = harness(readFor);

    await expect(manager.readFiles(binding, context, turn)).resolves.toEqual({ f1: 'notes' });
    expect(readFor).toHaveBeenCalledWith(expect.objectContaining({ allowEachPart: false }));
    expect(messages.updateMetadata).toHaveBeenCalledWith('m1', {
      readOnly: true,
      runtimeFileNotes: { f1: 'notes' },
    });
  });

  it('reads as the coding agent, so every part meets the token quota and is reported', async () => {
    const readFor = vi.fn().mockResolvedValue({ answer: null, context });
    const { manager } = harness(readFor);

    await manager.readFiles(binding, context, turn);

    expect(readFor).toHaveBeenCalledWith(
      expect.objectContaining({
        target: expect.objectContaining({
          surface: PaygSurface.CODING_AGENT,
          onReply: turn.onReply,
        }),
      }),
    );
  });

  it('leaves the file cut when the notes cannot be stored', async () => {
    const readFor = vi.fn().mockResolvedValue({ answer: null, context });
    const failing = harness(readFor);
    failing.messages.updateMetadata.mockRejectedValue(new Error('db down'));
    await expect(failing.manager.readFiles(binding, context, turn)).resolves.toBeUndefined();

    const bare = harness(readFor);
    bare.messages.findById.mockResolvedValue({ metadata: null });
    await expect(bare.manager.readFiles(binding, context, turn)).resolves.toBeUndefined();
  });

  it('reads nothing when no file is oversized', async () => {
    const readFor = vi.fn();
    const { manager } = harness(readFor);

    await manager.readFiles(binding, { ...context, oversizedFiles: [] }, turn);

    expect(readFor).not.toHaveBeenCalled();
  });

  it('leaves the file cut when the reading fails, and passes on the end of the run', async () => {
    const failing = harness(vi.fn().mockRejectedValue(new Error('no credit')));
    await expect(failing.manager.readFiles(binding, context, turn)).resolves.toBeUndefined();

    const ended = harness(vi.fn().mockRejectedValue(new RuntimeRunStoppedException()));
    await expect(ended.manager.readFiles(binding, context, turn)).rejects.toBeInstanceOf(
      RuntimeRunStoppedException,
    );
  });

  it('reads no link on a local-only turn', () => {
    const { manager } = harness(vi.fn());

    expect(manager.linkRequest('https://x', RoutingMode.LOCAL_ONLY, null)).toEqual({});
    expect(manager.linkRequest('https://x', RoutingMode.AUTO, RoutingMode.LOCAL_ONLY)).toEqual({});
    expect(manager.linkRequest('https://x', RoutingMode.AUTO, null)).toEqual({
      linkText: 'https://x',
    });
  });
});
