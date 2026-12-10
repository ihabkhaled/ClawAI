import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import repairSource from '../answer-repair.manager.ts?raw';
import bestOfNSource from '../best-of-n.manager.ts?raw';
import consensusSource from '../consensus-execution.manager.ts?raw';
import costEnsembleSource from '../cost-ensemble.manager.ts?raw';
import escalationSource from '../escalation-chain.manager.ts?raw';
import compareSource from '../parallel-execution.manager.ts?raw';
import pipelineSource from '../pipeline.manager.ts?raw';
import rolePackSource from '../role-pack.manager.ts?raw';
import decompositionSource from '../task-decomposition.manager.ts?raw';
import verifierSource from '../verifier.manager.ts?raw';

import { RUN_INTERRUPTED_MESSAGE } from '../../constants/background-run.constants';
import { ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import { ChatStreamService } from '../../services/chat-stream.service';
import { trackBackgroundRun } from '../../utilities/background-run.utility';
import { EscalationChainManager } from '../escalation-chain.manager';
import { InterruptedRunManager } from '../interrupted-run.manager';
import { PipelineManager } from '../pipeline.manager';

/**
 * Lab runs live in this process only. A restart used to leave the thread ending on the user's message,
 * so the page waited for an answer that could no longer arrive. Nothing replays such a run.
 */
const never = (): Promise<never> => new Promise<never>(() => {});

const interruptedRow = (threadId: string): object =>
  expect.objectContaining({
    threadId,
    role: 'ASSISTANT',
    content: RUN_INTERRUPTED_MESSAGE,
    metadata: { error: true, runInterrupted: true },
  });

describe('a lab run cut off by a restart', () => {
  const create = vi.fn();
  const emitError = vi.fn();
  const repository = { create } as never;
  // Every other method is inert. `then` stays absent, or Nest would await the double forever.
  const stream = new Proxy(
    { emitError },
    {
      get: (target, key) => {
        const inert = key === 'then' ? void 0 : vi.fn();
        return key === 'emitError' ? target.emitError : inert;
      },
    },
  ) as never;
  let interrupted: InterruptedRunManager;

  beforeEach(async () => {
    create.mockReset().mockResolvedValue({ id: 'row' });
    emitError.mockReset();
    interrupted = new InterruptedRunManager(repository, stream);
    // Drop runs an earlier test left hanging on purpose.
    await interrupted.onModuleDestroy();
    create.mockClear();
    emitError.mockClear();
  });

  it('tells the user a Pipeline run was interrupted', async () => {
    const pipeline = new PipelineManager(
      repository,
      { findById: vi.fn().mockResolvedValue({ id: 'thread-p', userId: 'u1' }) } as never,
      stream,
      {} as never,
      {} as never,
      { enrichForOrchestration: never } as never,
    );
    await pipeline.executePipeline(
      'u1',
      { threadId: 'thread-p', content: 'hi', template: 'custom', customStages: [] } as never,
      'token',
    );
    create.mockClear();

    await interrupted.onModuleDestroy();

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(interruptedRow('thread-p'));
    expect(emitError).toHaveBeenCalledWith('thread-p', RUN_INTERRUPTED_MESSAGE);
  });

  it('tells the user an Escalation run was interrupted', async () => {
    const escalation = new EscalationChainManager(
      {} as never,
      { build: never } as never,
      repository,
      stream,
      {} as never,
      {} as never,
    );
    await escalation.executeEscalationChain('u1', 'thread-e', 'hi', []);
    create.mockClear();

    await interrupted.onModuleDestroy();

    expect(create).toHaveBeenCalledWith(interruptedRow('thread-e'));
  });

  it('says nothing about a run that finished, or failed, before the restart', async () => {
    await trackBackgroundRun('thread-ok', async () => {});
    await expect(
      trackBackgroundRun('thread-bad', () => Promise.reject(new Error('x'))),
    ).rejects.toThrow('x');

    await interrupted.onModuleDestroy();

    expect(create).not.toHaveBeenCalled();
  });

  it('still shuts down, and tells the other threads, when one cannot be written', async () => {
    void trackBackgroundRun('thread-deleted', never);
    void trackBackgroundRun('thread-alive', never);
    create.mockRejectedValueOnce(new Error('thread was deleted'));

    await expect(interrupted.onModuleDestroy()).resolves.toBeUndefined();

    expect(create).toHaveBeenCalledWith(interruptedRow('thread-alive'));
  });

  it('writes while the database is still connected during a real application close', async () => {
    let isConnected = true;
    const writes: boolean[] = [];

    @Global()
    @Module({
      providers: [
        {
          provide: ChatMessagesRepository,
          useValue: {
            create: async () => {
              writes.push(isConnected);
            },
          },
        },
        {
          provide: 'DATABASE',
          useValue: {
            onModuleDestroy: () => {
              isConnected = false;
            },
          },
        },
      ],
      exports: [ChatMessagesRepository],
    })
    class DatabaseModule {}

    @Module({
      providers: [InterruptedRunManager, { provide: ChatStreamService, useValue: stream }],
    })
    class FeatureModule {}

    const module = await Test.createTestingModule({
      imports: [DatabaseModule, FeatureModule],
    }).compile();
    await module.init();
    void trackBackgroundRun('thread-1', never);

    await module.close();

    expect(writes).toEqual([true]);
    expect(isConnected).toBe(false);
  });

  it.each([
    ['answer repair', repairSource],
    ['best of N', bestOfNSource],
    ['consensus', consensusSource],
    ['cost ensemble', costEnsembleSource],
    ['escalation', escalationSource],
    ['compare', compareSource],
    ['pipeline', pipelineSource],
    ['role pack', rolePackSource],
    ['task decomposition', decompositionSource],
    ['verifier', verifierSource],
  ])('tracks the background run of %s', (_surface, source) => {
    expect(source).toMatch(/void (runInMediaTurn|trackBackgroundRun)\(/);
    expect(source).not.toContain('void this.executeInBackground(');
  });
});
