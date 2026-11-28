import { describe, expect, it, vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

import {
  LONG_INPUT_MAX_PARTS,
  LONG_INPUT_MIN_LANE_PARTS,
  LONG_OUTPUT_CONTINUE_WORKFLOW,
} from '../../constants/long-input.constants';
import { STREAM_RUN_REPLACED_MESSAGE } from '../../constants/stream-cancellation.constants';
import type { StreamCancellationService } from '../../services/stream-cancellation.service';
import type { AssembledContext } from '../../types/context.types';
import { buildAttachmentTurnPointer } from '../attachment-awareness.utility';
import { fitContextToLane } from '../file-window-fit.utility';
import {
  continuationPaygCall,
  isStoppedReading,
  partsPerLane,
  planParts,
  readingContext,
} from '../long-input.utility';
import { LongNotesCache } from '../long-notes-cache.utility';
import { openStopScope } from '../stop-scope.utility';

// The shared pieces behind "read it all, write it all" on every surface (ADR-231 amendment, 2026-11-28).

function stops() {
  const controllers = new Map<string, AbortController>();
  const service = {
    register: vi.fn((key: string) => {
      const controller = new AbortController();
      controllers.set(key, controller);
      return controller;
    }),
    getController: vi.fn((key: string) => controllers.get(key)),
    release: vi.fn((key: string) => controllers.delete(key)),
  };
  return { controllers, service, port: service as unknown as StreamCancellationService };
}

describe('openStopScope', () => {
  it('registers the key for its own work, sees a user Stop and gives the key back', () => {
    const h = stops();
    const scope = openStopScope(h.port, 't1');
    expect(scope.stopped()).toBe(false);
    h.controllers.get('t1')?.abort();
    expect(scope.stopped()).toBe(true);
    scope.close();
    expect(h.service.release).toHaveBeenCalledWith('t1');
  });

  it('never replaces or releases a key an orchestrated turn already holds', () => {
    const h = stops();
    const turn = h.port.register('t1');
    h.service.register.mockClear();
    const scope = openStopScope(h.port, 't1');
    expect(h.service.register).not.toHaveBeenCalled();
    turn.abort();
    expect(scope.stopped()).toBe(true);
    scope.close();
    expect(h.service.release).not.toHaveBeenCalled();
  });

  it('does not read a run replaced by a newer one as a Stop, and works without a Stop service', () => {
    const h = stops();
    const scope = openStopScope(h.port, 't1');
    h.controllers.get('t1')?.abort(new DOMException(STREAM_RUN_REPLACED_MESSAGE, 'AbortError'));
    expect(scope.stopped()).toBe(false);
    expect(openStopScope(undefined, 't1').stopped()).toBe(false);
    expect(openStopScope(h.port, '').stopped()).toBe(false);
  });
});

describe('LongNotesCache', () => {
  it('lets a second reader of the same key wait for the first reading instead of reading again', async () => {
    const cache = new LongNotesCache(60_000, 5);
    const create = vi.fn(async () => 'notes');
    const [a, b] = await Promise.all([
      cache.getOrCreate('k', create),
      cache.getOrCreate('k', create),
    ]);
    expect([a, b]).toEqual(['notes', 'notes']);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('forgets a stopped or failed reading and stays within its size', async () => {
    const cache = new LongNotesCache(60_000, 2);
    const create = vi.fn(async () => 'x');
    await cache.getOrCreate('a', create);
    cache.forget('a');
    await cache.getOrCreate('a', create);
    expect(create).toHaveBeenCalledTimes(2);

    await expect(
      cache.getOrCreate('bad', async () => Promise.reject(new Error('no'))),
    ).rejects.toThrow('no');
    await cache.getOrCreate('bad', create);
    expect(create).toHaveBeenCalledTimes(3);

    await cache.getOrCreate('c', create);
    await cache.getOrCreate('d', create);
    // 'a' was the oldest and made room.
    await cache.getOrCreate('a', create);
    expect(create).toHaveBeenCalledTimes(6);
  });

  it('reads again once an entry is too old', async () => {
    vi.useFakeTimers();
    try {
      const cache = new LongNotesCache(1_000, 5);
      const create = vi.fn(async () => 'x');
      await cache.getOrCreate('k', create);
      vi.advanceTimersByTime(1_001);
      await cache.getOrCreate('k', create);
      expect(create).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('lane fit and part budget', () => {
  const text = Array.from({ length: 300 }, (_v, i) => `Fact ${String(i)} is recorded here.`).join(
    '\n\n',
  );
  const context = (extracted: string, whole?: string): AssembledContext =>
    ({
      userId: 'u',
      threadMessages: [],
      fileContents: [
        {
          id: 'f1',
          filename: 'a.txt',
          mimeType: 'text/plain',
          content: null,
          extractedText: extracted,
        },
      ],
      ...(whole === undefined
        ? {}
        : { oversizedFiles: [{ fileId: 'f1', filename: 'a.txt', text: whole }] }),
    }) as unknown as AssembledContext;

  it('gives a big window the whole file back, whatever the shared fit cut', () => {
    const fitted = fitContextToLane(
      context('only the opening', text),
      { provider: 'OPENAI', contextWindowTokens: 128_000 },
      'facts',
    );
    expect(fitted.fileContents[0]?.extractedText).toBe(text);
    expect(fitted.oversizedFiles).toEqual([]);
  });

  it('marks a file the shared fit let through as oversized for a small window, without touching the input', () => {
    const shared = context(text);
    const fitted = fitContextToLane(shared, { contextWindowTokens: 2_048 }, 'facts');
    expect(fitted.oversizedFiles).toEqual([{ fileId: 'f1', filename: 'a.txt', text }]);
    expect((fitted.fileContents[0]?.extractedText ?? '').length).toBeLessThan(text.length);
    expect(shared.fileContents[0]?.extractedText).toBe(text);
  });

  it('shares the run budget between reading lanes within one lane’s own limit', () => {
    expect(partsPerLane(1)).toBe(LONG_INPUT_MAX_PARTS);
    expect(partsPerLane(3)).toBe(LONG_INPUT_MAX_PARTS);
    expect(partsPerLane(4)).toBe(300);
    expect(partsPerLane(6)).toBe(200);
    expect(partsPerLane(500)).toBe(LONG_INPUT_MIN_LANE_PARTS);
    expect(planParts(['a', 'b', 'c'], 1).picked.map((p) => p.index)).toEqual([0, 2]);
  });

  it('continues under the surface’s own names but never its hold or request id', () => {
    expect(
      continuationPaygCall(
        { surface: PaygSurface.COMPARE, workflow: 'w', requestId: 'r', hold: {} as never },
        't1',
      ),
    ).toEqual({ surface: PaygSurface.COMPARE, workflow: 'w', threadId: 't1' });
    expect(continuationPaygCall(undefined, '')).toEqual({
      workflow: LONG_OUTPUT_CONTINUE_WORKFLOW,
    });
  });

  it('treats only an empty cancelled answer as a stopped reading', () => {
    const answer = { content: '', provider: 'p', model: 'm', latencyMs: 1, usedFallback: false };
    expect(isStoppedReading({ ...answer, finishReason: 'cancelled' })).toBe(true);
    expect(isStoppedReading({ ...answer, content: 'part 1', finishReason: 'cancelled' })).toBe(
      false,
    );
    expect(isStoppedReading(null)).toBe(false);
  });
});

describe('readingContext', () => {
  const turn = { id: 'u1', role: 'USER', content: 'part prompt', metadata: null } as never;
  const rich = {
    userId: 'u',
    systemPrompt: 'be brief',
    threadMessages: [turn],
    memories: [{}],
    contextPackItems: [{}],
    fileContents: [{ id: 'f1' }],
    workspaceCitations: [{}],
    researchEvidence: [{}],
    researchWarnings: ['a page failed'],
    requestedAttachmentCount: 1,
    saveTurnNote: 'saved',
    crossThread: { selections: [{ threadId: 'other' }] },
    pluginRefs: [{ id: 'p' }],
    attachmentDelivery: { decisions: [] },
  } as unknown as AssembledContext;

  it('never tells the part call that the file could not be opened', () => {
    // The shared turn kept its attachment count while the files were taken out: the pointer said one was unreadable.
    expect(buildAttachmentTurnPointer({ ...rich, fileContents: [] })).toContain(
      'could not be opened',
    );
    expect(buildAttachmentTurnPointer(readingContext(rich, [turn]))).toBe('');
  });

  it('carries the instruction and nothing that would add tools, other chats or notes to each part', () => {
    const part = readingContext(rich, [turn]);
    expect(part.threadMessages).toEqual([turn]);
    expect(part.systemPrompt).toBeNull();
    expect(part.memories).toEqual([]);
    expect(part.researchWarnings).toEqual([]);
    expect(part.crossThread.selections).toEqual([]);
    expect(part.pluginRefs).toBeUndefined();
    expect(part.saveTurnNote).toBeUndefined();
    expect(part.attachmentDelivery).toBeUndefined();
    expect(part.mediaToolsHandled).toBe(true);
    expect(part.userId).toBe('u');
  });
});
