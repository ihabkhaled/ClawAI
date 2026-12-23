// N7: a lab's run id follows the same rule as normal chat (`runIdOf(messageId, stamp)`): a deliberate re-run of the
// same message is a NEW run, one run (all its lanes and steps) keeps ONE id, and outside a lab run nothing changes.
import { vi } from 'vitest';

import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { type ChatMessage } from '../../../../generated/prisma';
import { type LabRunState } from '../../types/lab-run.types';
import { newLabRunState, runAsLabRun } from '../../utilities/lab-run.utility';
import { runIdOf } from '../../utilities/plugin-refs.utility';
import { ChatContextGatewayManager } from '../chat-context-gateway.manager';

const row = {
  id: 'msg-7',
  threadId: 'thread-1',
  role: 'USER',
  content: 'send the weekly report',
  metadata: null,
} as unknown as ChatMessage;

function gateway(runIds: string[]): ChatContextGatewayManager {
  return new ChatContextGatewayManager(
    {
      findRecentByThreadId: async () => [row],
      findById: async () => row,
      updateMetadata: async () => Promise.resolve(),
    } as never,
    { findById: async () => null } as never,
    {
      assemble: async (_userId: string, messages: ChatMessage[]) => ({
        systemPrompt: null,
        memories: [],
        crossThread: null,
        threadMessages: messages,
        fileContents: [],
      }),
    } as never,
    { findContextWindowTokens: async () => 200_000 } as never,
    undefined,
    {
      prepare: vi.fn(async ({ context, runId }: { context: object; runId: string }) => {
        runIds.push(runId);
        return context;
      }),
    } as never,
  );
}

const build = (runIds: string[]): Promise<unknown> =>
  gateway(runIds).build({ userId: 'user-1', threadId: 'thread-1', surface: ChatSurface.PIPELINE });

const stateAt = (startedAt: string): LabRunState => ({ ...newLabRunState(), startedAt });

describe('the run id of a lab', () => {
  it('a re-run of the same message in a new lab run is a new run', async () => {
    const runIds: string[] = [];

    await runAsLabRun(() => build(runIds), stateAt('2026-12-23T10:00:00.000Z'));
    await runAsLabRun(() => build(runIds), stateAt('2026-12-23T10:05:00.000Z'));

    expect(runIds).toHaveLength(2);
    expect(runIds[0]).not.toBe(runIds[1]);
    expect(runIds[0]).toBe(runIdOf('msg-7', '2026-12-23T10:00:00.000Z'));
  });

  it('every build of one lab run keeps the same id (lanes, tiers and steps share it)', async () => {
    const runIds: string[] = [];
    const state = stateAt('2026-12-23T10:00:00.000Z');

    await runAsLabRun(async () => {
      await build(runIds);
      await build(runIds);
    }, state);

    expect(new Set(runIds).size).toBe(1);
  });

  it('a lab run knows when it started', () => {
    expect(Number.isNaN(Date.parse(newLabRunState().startedAt))).toBe(false);
  });

  it('outside a lab run the id is the bare message id, as before', async () => {
    const runIds: string[] = [];

    await build(runIds);

    expect(runIds).toEqual(['msg-7']);
  });
});
