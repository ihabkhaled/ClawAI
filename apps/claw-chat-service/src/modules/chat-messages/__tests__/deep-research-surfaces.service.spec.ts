import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { DEEP_RESEARCH_SURFACE_REFUSED_CODE } from '../constants/deep-research.constants';
import { DEEP_RESEARCH_SURFACE_EVIDENCE_BEARER } from '../constants/deep-research-surface.constants';
import { DeepResearchSurfaceKind } from '../enums/deep-research-surface-kind.enum';
import { AnswerRepairManager } from '../managers/answer-repair.manager';
import { BestOfNManager } from '../managers/best-of-n.manager';
import { ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { CostEnsembleManager } from '../managers/cost-ensemble.manager';
import { DeepResearchSurfaceRunManager } from '../managers/deep-research-surface-run.manager';
import { EscalationChainManager } from '../managers/escalation-chain.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import { PipelineManager } from '../managers/pipeline.manager';
import { RolePackManager } from '../managers/role-pack.manager';
import { TaskDecompositionManager } from '../managers/task-decomposition.manager';
import { VerifierManager } from '../managers/verifier.manager';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { runWithDeepResearchSources } from '../utilities/deep-research-surface-scope.utility';
import { AccessControlService } from '../services/access-control.service';
import { ChatMessagesService } from '../services/chat-messages.service';

/**
 * Deep research on every surface that has the research dropdown (ADR-307, rule 59): one job per send, the run made
 * later from the job's sources, never a second job from inside the run.
 */
const DEEP = ResearchMode.DEEP_RESEARCH;
const two = [
  { provider: 'GEMINI', model: 'model-a' },
  { provider: 'OPENAI', model: 'model-b' },
];
const single = { requestedProvider: 'GEMINI', requestedModel: 'model-a' };

type Surface = {
  kind: DeepResearchSurfaceKind;
  manager: unknown;
  method: string;
  /** The service's entry point. */
  call: (
    service: ChatMessagesService,
    body: Record<string, unknown>,
    token: string,
  ) => Promise<unknown>;
  body: (researchMode: ResearchMode) => Record<string, unknown>;
};

const surfaces: Surface[] = [
  {
    kind: DeepResearchSurfaceKind.COMPARE,
    manager: ParallelExecutionManager,
    method: 'executeParallel',
    call: (s, b, t) => s.createParallelMessage('u1', b as never, t),
    body: (researchMode) => ({ content: 'Question one', models: two, researchMode }),
  },
  {
    kind: DeepResearchSurfaceKind.CONSENSUS,
    manager: ConsensusExecutionManager,
    method: 'executeConsensus',
    call: (s, b, t) => s.createConsensusMessage('u1', b as never, t),
    body: (researchMode) => ({ content: 'Question one', models: two, researchMode }),
  },
  {
    kind: DeepResearchSurfaceKind.ESCALATION,
    manager: EscalationChainManager,
    method: 'executeEscalationChain',
    call: (s, b, t) => s.createEscalationChainMessage('u1', b as never, t),
    body: (researchMode) => ({
      content: 'Question one',
      chain: two.map((step) => ({ ...step, researchMode })),
    }),
  },
  {
    kind: DeepResearchSurfaceKind.REPAIR,
    manager: AnswerRepairManager,
    method: 'executeRepair',
    call: (s, b, t) => s.createRepairMessage('u1', b as never, t),
    body: (researchMode) => ({
      content: 'An answer to repair',
      repairTypes: ['FORMAT'],
      targetProvider: 'GEMINI',
      targetModel: 'model-a',
      researchMode,
    }),
  },
  {
    kind: DeepResearchSurfaceKind.DECOMPOSE,
    manager: TaskDecompositionManager,
    method: 'executeDecomposition',
    call: (s, b, t) => s.executeDecomposition('u1', b as never, t),
    body: (researchMode) => ({ content: 'Question one', ...single, researchMode }),
  },
  {
    kind: DeepResearchSurfaceKind.BEST_OF_N,
    manager: BestOfNManager,
    method: 'executeBestOfN',
    call: (s, b, t) => s.executeBestOfN('u1', b as never, t),
    body: (researchMode) => ({ content: 'Question one', ...single, researchMode }),
  },
  {
    kind: DeepResearchSurfaceKind.VERIFY,
    manager: VerifierManager,
    method: 'executeVerify',
    call: (s, b, t) => s.executeVerify('u1', b as never, t),
    body: (researchMode) => ({ content: 'Question one', ...single, researchMode }),
  },
  {
    kind: DeepResearchSurfaceKind.COST_ENSEMBLE,
    manager: CostEnsembleManager,
    method: 'executeCostEnsemble',
    call: (s, b, t) => s.executeCostEnsemble('u1', b as never, t),
    body: (researchMode) => ({ content: 'Question one', ...single, researchMode }),
  },
  {
    kind: DeepResearchSurfaceKind.ROLE_PACK,
    manager: RolePackManager,
    method: 'executeRolePack',
    call: (s, b, t) => s.executeRolePack('u1', b as never, t),
    body: (researchMode) => ({ content: 'Question one', ...single, researchMode }),
  },
  {
    kind: DeepResearchSurfaceKind.PIPELINE,
    manager: PipelineManager,
    method: 'executePipeline',
    call: (s, b, t) => s.executePipeline('u1', b as never, t),
    body: (researchMode) => ({
      content: 'Question one',
      template: 'analyze-reason-format',
      ...single,
      researchMode,
    }),
  },
];

function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

describe.each(surfaces)('Deep research on $kind', (surface) => {
  const start = { start: vi.fn() };
  const run = { registerRunner: vi.fn(), rerun: vi.fn(), start: start.start };
  const manager: Record<string, ReturnType<typeof vi.fn>> = {};
  let service: ChatMessagesService;

  async function build(withStart: boolean): Promise<ChatMessagesService> {
    manager[surface.method] = vi.fn().mockResolvedValue({ messageId: 'ran', threadId: 't9' });
    const reference = await Test.createTestingModule({
      providers: [
        ChatMessagesService,
        { provide: surface.manager as never, useValue: manager },
        {
          provide: DeepResearchSurfaceRunManager,
          useFactory: () => (withStart ? run : undefined),
        },
        {
          provide: ChatThreadsRepository,
          useValue: {
            findById: vi.fn(async () => null),
            create: vi.fn(async () => ({ id: 't9', userId: 'u1' })),
          },
        },
        {
          provide: ChatMessagesRepository,
          useValue: { countUserMessagesToday: vi.fn(async () => 0) },
        },
        {
          provide: AccessControlService,
          useValue: {
            assertCanSendMessage: vi.fn(async () => null),
            assertResearchAccess: vi.fn(async () => {}),
            hasResearchAccess: vi.fn(async () => true),
            assertCanUseLabModel: vi.fn(async () => {}),
          },
        },
      ],
    })
      .useMocker(() => inertDouble())
      .compile();
    return reference.get(ChatMessagesService);
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    start.start.mockResolvedValue({ messageId: 'm1', threadId: 't1' });
    service = await build(true);
  });

  it('starts ONE job and runs no model at the send', async () => {
    const answer = await surface.call(service, surface.body(DEEP), 'user-token');

    expect(start.start).toHaveBeenCalledTimes(1);
    expect(start.start.mock.calls[0]?.[0]).toMatchObject({
      kind: surface.kind,
      userId: 'u1',
      localOnly: false,
    });
    expect(manager[surface.method]).not.toHaveBeenCalled();
    expect(answer).toMatchObject({ messageId: 'm1', threadId: 't1', deepResearch: true });
  });

  it('leaves every other mode to the surface itself', async () => {
    await surface.call(service, surface.body(ResearchMode.NONE), 'user-token');

    expect(start.start).not.toHaveBeenCalled();
    expect(manager[surface.method]).toHaveBeenCalledTimes(1);
  });

  it('passes a refusal of the admission (consent, no credit, count) to the caller and runs nothing', async () => {
    start.start.mockRejectedValue(
      new BusinessException('consent', 'DEEP_RESEARCH_CONSENT_REQUIRED', 409),
    );

    await expect(surface.call(service, surface.body(DEEP), 'user-token')).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_CONSENT_REQUIRED',
    });
    expect(manager[surface.method]).not.toHaveBeenCalled();
  });

  it('never starts a second job from the run made from the sources', async () => {
    const scope = {
      sources: { jobId: 'job-1', result: { used: true } as never },
      marker: { kind: surface.kind, cardId: 'card-1' },
      rerun: false,
      consumed: false,
    };

    await runWithDeepResearchSources(scope, () =>
      surface.call(service, surface.body(DEEP), DEEP_RESEARCH_SURFACE_EVIDENCE_BEARER),
    );

    expect(start.start).not.toHaveBeenCalled();
    expect(manager[surface.method]).toHaveBeenCalledTimes(1);
  });

  it.runIf(surface.kind === DeepResearchSurfaceKind.PIPELINE)(
    'goes through the full admission when only a LATER stage asks for Deep research',
    async () => {
      const body = {
        content: 'A question long enough to pass',
        template: 'custom',
        researchMode: ResearchMode.NONE,
        customStages: [
          { name: 'a', instruction: 'x', model: 'GEMINI:model-a', researchMode: ResearchMode.NONE },
          { name: 'b', instruction: 'y', model: 'GEMINI:model-a', researchMode: DEEP },
        ],
      };

      await surface.call(service, body, 'user-token');

      expect(start.start).toHaveBeenCalledTimes(1);
      expect(manager[surface.method]).not.toHaveBeenCalled();
    },
  );

  it('is run by the registered runner with the evidence bearer, never the user token', async () => {
    await service.onModuleInit();
    const runner = run.registerRunner.mock.calls[0]?.[0] as (
      kind: DeepResearchSurfaceKind,
      userId: string,
      request: Record<string, unknown>,
    ) => Promise<unknown>;
    expect(runner).toBeTypeOf('function');

    await runner(surface.kind, 'u1', surface.body(ResearchMode.NONE));

    expect(manager[surface.method]).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(manager[surface.method]?.mock.calls[0])).toContain(
      DEEP_RESEARCH_SURFACE_EVIDENCE_BEARER,
    );
  });

  it('is refused by name when the surface cannot start a job', async () => {
    const without = await build(false);

    await expect(surface.call(without, surface.body(DEEP), 'user-token')).rejects.toMatchObject({
      code: DEEP_RESEARCH_SURFACE_REFUSED_CODE,
    });
    expect(manager[surface.method]).not.toHaveBeenCalled();
  });
});
