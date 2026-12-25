import { describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { MediaKind } from '../enums/media-kind.enum';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { ParallelModelResponse } from '../types/parallel.types';

// A picked image model in Compare answers with the id of the picture it started. The lane must carry
// that as a card, and must not be given up on while the request that returns the id is still running.

const LANE_TIMEOUT_MS = 50;
vi.spyOn(AppConfig, 'get').mockReturnValue({
  OLLAMA_GENERATE_TIMEOUT_MS: LANE_TIMEOUT_MS,
} as ReturnType<typeof AppConfig.get>);

type Lane = (...args: unknown[]) => Promise<ParallelModelResponse>;

function pictureLane(delayMs: number): Promise<ParallelModelResponse> {
  const streamModelForLane = vi.fn(
    () =>
      new Promise<LlmResponse>((resolve) => {
        setTimeout(
          () =>
            resolve({
              content: 'Generating image\u2026',
              provider: 'IMAGE_GEMINI',
              model: 'picture-model',
              latencyMs: delayMs,
              usedFallback: false,
              imageGenerationId: 'gen-7',
            } as LlmResponse),
          delayMs,
        );
      }),
  );
  const manager = new ParallelExecutionManager(
    { streamModelForLane } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return (manager as unknown as { executeWithTimeout: Lane }).executeWithTimeout.call(
    manager,
    { provider: 'IMAGE_GEMINI', model: 'picture-model' },
    {
      userId: 'user-1',
      systemPrompt: '',
      threadMessages: [
        { id: 'um-1', threadId: 'th-1', role: 'USER', content: 'a red fox', metadata: null },
      ],
      memories: [],
      contextPackItems: [],
      fileContents: [],
      workspaceCitations: [],
    } as unknown as AssembledContext,
    undefined,
    'group-1',
    'thread-1',
    undefined,
  );
}

describe('a Compare lane of a picked image model', () => {
  it.each([
    ['answers in time', 0],
    ['answers after the lane deadline', LANE_TIMEOUT_MS * 3],
  ])('keeps the picture card when it %s', async (_name, delayMs) => {
    const lane = await pictureLane(delayMs);

    expect(lane.status).toBe('completed');
    expect(lane.mediaGenerations).toEqual([
      expect.objectContaining({ kind: MediaKind.IMAGE, id: 'gen-7', prompt: 'a red fox' }),
    ]);
  });
});
