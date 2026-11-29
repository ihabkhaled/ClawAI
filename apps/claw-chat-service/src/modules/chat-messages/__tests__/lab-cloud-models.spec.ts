import { type Mock, vi } from 'vitest';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { LabModelRole } from '../../../common/enums/lab-model-role.enum';
import { ModelSelectionMode } from '../../../common/enums/model-selection-mode.enum';
import { RepairType } from '../../../common/enums/repair-type.enum';
import { BusinessException } from '../../../common/errors';
import { AnswerRepairManager } from '../managers/answer-repair.manager';
import { BestOfNManager } from '../managers/best-of-n.manager';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { CostEnsembleManager } from '../managers/cost-ensemble.manager';
import { PipelineManager } from '../managers/pipeline.manager';
import { RolePackManager } from '../managers/role-pack.manager';
import { TaskDecompositionManager } from '../managers/task-decomposition.manager';
import { VerifierManager } from '../managers/verifier.manager';
import type { AccessControlService } from '../services/access-control.service';
import { AdvancedModuleModelSelectionService } from '../services/advanced-module-model-selection.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AssembledContext } from '../types/context.types';
import type { PaygCallOptions } from '../types/payg.types';
import {
  bestOfNLabTargets,
  compareLabTargets,
  pipelineLabTargets,
  resolveLabCallTarget,
  selectedLabTargets,
} from '../utilities/lab-model-target.utility';
import { runAsLabRun } from '../utilities/lab-run.utility';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: vi.fn(() => 'Service test-token'),
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    record ? (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined) : undefined,
}));
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
};

const context = (userId = 'user-1'): AssembledContext =>
  ({
    userId,
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: 'thread-1', role: 'USER', content: 'hello' }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

const providerReply = {
  ok: true,
  status: 200,
  data: {
    choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: 40 },
  },
};

const stub = <T>(shape: Record<string, unknown>): T => shape as unknown as T;

describe('lab calls at the billing chokepoint', () => {
  let access: ReturnType<typeof createFakePaygAccessControl>;
  let manager: ChatExecutionManager;
  let settle: Mock;

  const sentBodies = (): Array<Record<string, unknown>> =>
    httpRequest.mock.calls
      .map((entry) => entry[0] as { url: string; body?: Record<string, unknown> })
      .filter((request) => request.url.includes('/chat/completions'))
      .map((request) => request.body ?? {});

  const dial = (ledger: TokenLedgerContext, paygCall?: PaygCallOptions): Promise<unknown> =>
    manager.callProvider(
      'OPENAI',
      'gpt-5',
      context(),
      Date.now(),
      false,
      undefined,
      undefined,
      undefined,
      ledger,
      paygCall,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    });
    access = createFakePaygAccessControl();
    settle = vi.fn();
    access.admitLabCall.mockResolvedValue({ maxOutputTokens: 512, settle });
    manager = new ChatExecutionManager(
      stub({
        buildPromptString: vi.fn().mockReturnValue('a prompt of some length'),
        buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      }),
      stub({}),
      stub({ setExecutionManager: vi.fn() }),
      stub({ emitProgressStage: vi.fn() }),
      stub({}),
      access as unknown as AccessControlService,
      stub({}),
      stub<LocalModelSelectionService>({}),
    );
    httpRequest.mockImplementation(async (args: { url: string }) =>
      args.url.includes('/internal/connectors/config')
        ? { ok: true, status: 200, data: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k' } }
        : providerReply,
    );
  });

  it('admits before the hold, and holds and sends the admitted ceiling', async () => {
    await dial(TokenLedgerContext.BEST_OF_N);

    expect(access.admitLabCall).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        target: { provider: 'OPENAI', model: 'gpt-5', role: LabModelRole.ANSWER },
        helper: false,
      }),
    );
    expect(access.reserveCredit.mock.calls[0]?.[0]).toMatchObject({
      requestedMaxOutputTokens: 512,
      surface: PaygSurface.ORCHESTRATION,
    });
    expect(JSON.stringify(sentBodies()[0])).toContain('512');
    expect(access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 100, outputTokens: 40, provider: 'OPENAI' }),
    );
    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(settle.mock.calls[0]?.[0]).toBe(140);
  });

  it('dials nothing and holds nothing when the admission refuses', async () => {
    access.admitLabCall.mockRejectedValue(
      new BusinessException('no', 'MODEL_NOT_ALLOWED_FOR_PLAN'),
    );

    await expect(dial(TokenLedgerContext.PIPELINE)).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
    });
    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(sentBodies()).toHaveLength(0);
    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it('gives back a hold the caller already took (a compare lane) when the admission refuses', async () => {
    access.admitLabCall.mockRejectedValue(new BusinessException('no', 'QUOTA_DAILY_EXCEEDED'));

    await expect(
      dial(TokenLedgerContext.COMPARE, { requestId: 'lane-1', hold: access.hold }),
    ).rejects.toMatchObject({ code: 'QUOTA_DAILY_EXCEEDED' });
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'CANCELLED');
  });

  it('releases the hold and frees the admission when the provider fails', async () => {
    httpRequest.mockImplementation(async (args: { url: string }) => {
      if (args.url.includes('/internal/connectors/config')) {
        return {
          ok: true,
          status: 200,
          data: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k' },
        };
      }
      throw new Error('socket hang up');
    });

    await expect(dial(TokenLedgerContext.VERIFY)).rejects.toThrow('socket hang up');
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'PROVIDER_ERROR');
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledWith(0);
  });

  it('frees the admission when the credit reservation refuses', async () => {
    access.reserveCredit.mockRejectedValue(
      new BusinessException('no credit', 'PAYG_CREDIT_EXHAUSTED', 402),
    );

    await expect(dial(TokenLedgerContext.CONSENSUS)).rejects.toMatchObject({
      code: 'PAYG_CREDIT_EXHAUSTED',
    });
    expect(sentBodies()).toHaveLength(0);
    expect(settle).toHaveBeenCalledWith(0);
  });

  it('leaves a normal chat turn and its judge alone', async () => {
    await dial(TokenLedgerContext.CHAT);
    await dial(TokenLedgerContext.JUDGE);

    expect(access.admitLabCall).not.toHaveBeenCalled();
  });

  it('admits the judge of a lab run as a judge', async () => {
    await runAsLabRun(() => dial(TokenLedgerContext.JUDGE));

    expect(access.admitLabCall.mock.calls[0]?.[0]).toMatchObject({
      target: { role: LabModelRole.JUDGE },
    });
  });

  it('marks a vision helper call so its admin-assigned model is not plan-checked', async () => {
    await runAsLabRun(() =>
      dial(TokenLedgerContext.CHAT, { surface: PaygSurface.VISION_HELPER, requestId: 'vh-1' }),
    );

    expect(access.admitLabCall.mock.calls[0]?.[0]).toMatchObject({ helper: true });
  });
});

describe('connector models in the seven single-picker labs', () => {
  const selection = {
    modelSelectionMode: ModelSelectionMode.MANUAL_MODEL,
    requestedProvider: 'GEMINI',
    requestedModel: 'gemini-2.5-flash',
    requestedDisplayName: 'Gemini 2.5 Flash',
    selectedModelSource: 'CONNECTOR' as const,
    actualProvider: 'GEMINI',
    actualModel: 'gemini-2.5-flash',
  };

  const harness = (): {
    run: Mock;
    create: Mock;
    emitCompletion: Mock;
    emitError: Mock;
    deps: never[];
  } => {
    const run = vi.fn().mockResolvedValue({ content: 'a long enough answer', latencyMs: 1 });
    const create = vi.fn().mockResolvedValue({ id: 'saved' });
    const emitCompletion = vi.fn();
    const emitError = vi.fn();
    const stream = new Proxy({ emitCompletion, emitError } as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? (() => {}),
    });
    const deps = [{ create }, {}, stream] as unknown as never[];
    return { run, create, emitCompletion, emitError, deps };
  };
  const gateway = { build: vi.fn().mockResolvedValue({ context: context(), messages: [] }) };
  const enricher = {
    enrichForOrchestration: vi.fn().mockResolvedValue({ systemPrompt: '', transcript: null }),
  };
  const quality = { checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }) };

  const labs: Array<[string, (h: ReturnType<typeof harness>) => Promise<unknown>]> = [
    [
      'best-of-n',
      (h) =>
        new BestOfNManager(
          h.deps[0] as never,
          h.deps[1] as never,
          h.deps[2] as never,
          quality as never,
          gateway as never,
          { run: h.run } as never,
          enricher as never,
        ).executeInBackground('thread-1', 'question', 2, 'user-1', selection),
    ],
    [
      'verifier',
      (h) =>
        new VerifierManager(
          h.deps[0] as never,
          h.deps[1] as never,
          h.deps[2] as never,
          gateway as never,
          { run: h.run } as never,
          enricher as never,
        ).executeInBackground('thread-1', 'question', 1, 'user-1', selection),
    ],
    [
      'cost-ensemble',
      (h) =>
        new CostEnsembleManager(
          h.deps[0] as never,
          h.deps[1] as never,
          h.deps[2] as never,
          quality as never,
          gateway as never,
          { run: h.run } as never,
          enricher as never,
        ).executeInBackground('thread-1', 'question', 'user-1', selection),
    ],
    [
      'role-pack',
      (h) =>
        new RolePackManager(
          h.deps[0] as never,
          h.deps[1] as never,
          h.deps[2] as never,
          gateway as never,
          { run: h.run } as never,
          enricher as never,
        ).executeInBackground('thread-1', 'question', 'coding-team', 'user-1', selection),
    ],
    [
      'pipeline',
      (h) =>
        new PipelineManager(
          h.deps[0] as never,
          h.deps[1] as never,
          h.deps[2] as never,
          gateway as never,
          { run: h.run } as never,
          enricher as never,
        ).executeInBackground(
          'thread-1',
          'question',
          { content: 'question', template: 'analyze-reason-format' } as never,
          'user-1',
          selection,
        ),
    ],
    [
      'task-decomposition',
      (h) =>
        new TaskDecompositionManager(
          h.deps[0] as never,
          h.deps[1] as never,
          h.deps[2] as never,
          gateway as never,
          { run: h.run } as never,
          enricher as never,
        ).executeInBackground('thread-1', 'question', 3, 'user-1', selection),
    ],
    [
      'answer-repair',
      (h) =>
        (
          new AnswerRepairManager(
            h.deps[0] as never,
            h.deps[1] as never,
            h.deps[2] as never,
            gateway as never,
            { run: h.run } as never,
            enricher as never,
          ) as unknown as { executeInBackground: (...args: unknown[]) => Promise<void> }
        ).executeInBackground('thread-1', 'an answer', [RepairType.FORMAT], 'user-1', selection),
    ],
  ];

  it.each(labs)('%s dials the picked cloud model on every call', async (_name, execute) => {
    const h = harness();

    await execute(h);

    expect(h.emitError).not.toHaveBeenCalled();
    expect(h.run.mock.calls.length).toBeGreaterThan(0);
    for (const [request] of h.run.mock.calls) {
      expect(request).toMatchObject({ provider: 'GEMINI', model: 'gemini-2.5-flash' });
    }
    expect(h.create.mock.calls.at(-1)?.[0]).toMatchObject({ provider: 'GEMINI' });
  });

  it.each(labs)('%s never stores or streams a provider URL or body', async (_name, execute) => {
    const h = harness();
    h.run.mockRejectedValue(new Error('{"error":"bad key at https://provider.example/keys/abc"}'));

    await execute(h);

    const written = JSON.stringify([h.create.mock.calls, h.emitError.mock.calls]);
    expect(written).not.toContain('provider.example');
  });
});

describe('which models a lab request names', () => {
  it('accepts a connector model and still checks a local one is installed', async () => {
    const local = { listInstalledModelNames: vi.fn().mockResolvedValue(['gemma3:4b']) };
    const service = new AdvancedModuleModelSelectionService(
      local as unknown as LocalModelSelectionService,
    );

    await expect(
      service.resolveSelection(
        { requestedProvider: 'GEMINI', requestedModel: 'gemini-2.5-flash' },
        'AUTO',
      ),
    ).resolves.toMatchObject({ actualProvider: 'GEMINI', selectedModelSource: 'CONNECTOR' });
    expect(local.listInstalledModelNames).not.toHaveBeenCalled();

    await expect(
      service.resolveSelection(
        { requestedProvider: 'local-ollama', requestedModel: 'OPENAI:gpt-5' },
        'AUTO',
      ),
    ).rejects.toMatchObject({ code: 'ADVANCED_MODULE_MODEL_UNAVAILABLE' });
  });

  it('still refuses an image, video or file provider', async () => {
    const service = new AdvancedModuleModelSelectionService(stub({}));

    await expect(
      service.resolveSelection(
        { requestedProvider: 'IMAGE_GEMINI', requestedModel: 'gemini-2.5-flash-image' },
        'AUTO',
      ),
    ).rejects.toMatchObject({ code: 'ADVANCED_MODULE_MODEL_PROVIDER_UNSUPPORTED' });
  });

  it('sees a connector model hidden in models[], a custom stage, a judge or a critic', () => {
    expect(bestOfNLabTargets({ models: ['OPENAI:gpt-5', 'gemma3:4b', 'AUTO'] } as never)).toEqual([
      { provider: 'OPENAI', model: 'gpt-5', role: LabModelRole.ANSWER },
    ]);
    expect(
      pipelineLabTargets({
        template: 'custom',
        customStages: [{ model: 'ANTHROPIC:claude-opus' }, { model: 'AUTO' }],
      } as never),
    ).toEqual([{ provider: 'ANTHROPIC', model: 'claude-opus', role: LabModelRole.ANSWER }]);
    expect(
      compareLabTargets({
        models: [
          { provider: 'GEMINI', model: 'gemini-2.5-flash' },
          { provider: 'local-ollama', model: 'gemma3:4b' },
        ],
        judgeEnabled: true,
        judgeModel: 'OPENAI:gpt-5',
        criticEnabled: true,
        criticModel: 'local-ollama:gemma3:4b',
      } as never),
    ).toEqual([
      { provider: 'GEMINI', model: 'gemini-2.5-flash', role: LabModelRole.ANSWER },
      { provider: 'OPENAI', model: 'gpt-5', role: LabModelRole.JUDGE },
    ]);
    expect(selectedLabTargets(undefined, 'gemma3:4b')).toEqual([]);
  });

  it('keeps the picked provider even when the model id holds a colon', () => {
    const picked = {
      modelSelectionMode: ModelSelectionMode.MANUAL_MODEL,
      actualProvider: 'OLLAMA',
      actualModel: 'glm-5.3:cloud',
    } as never;

    expect(resolveLabCallTarget('glm-5.3:cloud', picked)).toEqual({
      provider: 'OLLAMA',
      model: 'glm-5.3:cloud',
    });
    expect(resolveLabCallTarget('gemma3:4b', picked)).toEqual({
      provider: 'local-ollama',
      model: 'gemma3:4b',
    });
  });
});
