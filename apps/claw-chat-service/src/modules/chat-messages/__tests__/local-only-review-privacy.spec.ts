import { type Mock, vi } from 'vitest';

import { CompareJudgeVerdictStatus, JudgeDecision } from '../../../common/enums';
import { JUDGE_MODEL_LOCAL_ONLY_SUMMARY } from '../constants/local-only.constants';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { CompareJudgeManager } from '../managers/compare-judge.manager';
import { JudgeRefereeManager } from '../managers/judge-referee.manager';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../utilities/local-only-turn.utility';
import { fallbackModelTokenBudget } from '../utilities/assembled-context.utility';
import type { ChatContextGatewayManager } from '../managers/chat-context-gateway.manager';
import type { ModeExecutionGatewayManager } from '../managers/mode-execution-gateway.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { CompareJudgeRequest } from '../types/compare-judge.types';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse, MessageRoutedData, ThreadSettings } from '../types/execution.types';
import type { JudgeRefereeResult } from '../types/judge-referee.types';

// 2026-11-29 privacy: a cloud judge or critic the user picked ran on a local-only turn (the whole
// conversation and the answer left the machine). The turn below goes through the real
// `runJudgeRefereePipeline`, which builds the review config from the routed payload.

const ACCEPT = JSON.stringify({
  decision: 'ACCEPT',
  summary: 'OK',
  reasoning: 'Looks good',
  confidence: 0.9,
  responseType: 'verification_note',
  response: 'OK',
  recommendedChanges: [],
});
const CRITIC_OK = JSON.stringify({ feedback: [], score: 0.95, summary: 'fine' });

const answer: LlmResponse = {
  content: 'the answer',
  provider: 'local-ollama',
  model: 'gemma3:4b',
  latencyMs: 10,
  usedFallback: false,
};
const context = {
  userId: 'u1',
  systemPrompt: null,
  threadMessages: [{ role: 'USER', content: 'My diagnosis is private. What now?' }],
  fileContents: [],
} as unknown as AssembledContext;

const payload = (routingMode: string, extra: Partial<MessageRoutedData> = {}): MessageRoutedData =>
  ({
    messageId: 'm1',
    threadId: 't1',
    selectedProvider: 'local-ollama',
    selectedModel: 'gemma3:4b',
    routingMode,
    timestamp: new Date().toISOString(),
    judgeEnabled: true,
    ...extra,
  }) as MessageRoutedData;

const stream = {
  emitJudgeEvaluating: vi.fn(),
  emitOrchestrationStage: vi.fn(),
} as unknown as ChatStreamService;

let callProvider: Mock;
let referee: JudgeRefereeManager;

const judgeBudget = () => ({ ...fallbackModelTokenBudget(), contextWindowTokens: 128_000 });

const dialled = (): string[] =>
  callProvider.mock.calls.map((call) => `${String(call[0])}/${String(call[1])}`);

/** The real pipeline method of the real execution manager, on the real referee. */
function review(
  routed: MessageRoutedData,
  settings: ThreadSettings,
): Promise<JudgeRefereeResult | null> {
  // On the real prototype, so the pipeline reaches its own helpers (the turn-wide Stop).
  const execution = Object.assign(Object.create(ChatExecutionManager.prototype), {
    judgeRefereeManager: referee,
    logger: { log: vi.fn(), debug: vi.fn() },
  }) as object;
  const pipeline = (
    ChatExecutionManager.prototype as unknown as Record<
      string,
      (...args: unknown[]) => Promise<JudgeRefereeResult | null>
    >
  )['runJudgeRefereePipeline'];
  return pipeline!.call(execution, answer, context, routed, settings);
}

beforeEach(() => {
  callProvider = vi.fn(async (provider: string, model: string, reviewContext: unknown) => ({
    content: String((reviewContext as AssembledContext).systemPrompt).includes('"decision"')
      ? ACCEPT
      : CRITIC_OK,
    provider,
    model,
    latencyMs: 1,
    usedFallback: false,
  }));
  referee = new JudgeRefereeManager(
    stream,
    { resolveDefaultModel: () => 'gemma3:4b' } as unknown as LocalModelSelectionService,
    {
      assertCanUseCritic: vi.fn(),
      assertCanUsePickedReviewModel: vi.fn(),
      mayPlatformReviewWith: vi.fn().mockResolvedValue(true),
    } as unknown as AccessControlService,
  );
  referee.setExecutionManager({ callProvider } as unknown as ChatExecutionManager);
});

describe('a local-only turn never sends its review to a cloud model', () => {
  it.each(['LOCAL_ONLY', 'PRIVACY_FIRST'])(
    '%s message: a picked cloud judge is not called and reads unavailable',
    async (mode) => {
      const result = await review(payload(mode), { judgeModel: 'GEMINI:gemini-2.5-flash' });

      expect(dialled()).toEqual([]);
      expect(result?.judgeVerdict.decision).toBe(JudgeDecision.UNAVAILABLE);
      expect(result?.judgeVerdict.wasFallback).toBe(true);
      expect(result?.judgeVerdict.summary).toBe(JUDGE_MODEL_LOCAL_ONLY_SUMMARY);
      expect(result?.originalResponse.content).toBe('the answer');
      expect(result?.revisedResponse).toBeUndefined();
      expect(result?.escalatedResponse).toBeUndefined();
    },
  );

  it('a local-only THREAD refuses a cloud judge even when the message is a manual pick', async () => {
    const turn = localOnlyTurnOf('MANUAL_MODEL', 'LOCAL_ONLY', []);
    const result = await runInLocalOnlyScope(turn, () =>
      review(payload('MANUAL_MODEL'), { judgeModel: 'ANTHROPIC:claude-opus-4' }),
    );

    expect(dialled()).toEqual([]);
    expect(result?.judgeVerdict.decision).toBe(JudgeDecision.UNAVAILABLE);
  });

  it('Ollama Cloud (the OLLAMA connector) counts as cloud', async () => {
    await review(payload('LOCAL_ONLY'), { judgeModel: 'OLLAMA:gpt-oss:120b' });

    expect(dialled()).toEqual([]);
  });

  it('a local model whose tag the daemon forwards to the cloud counts as cloud', async () => {
    await review(payload('LOCAL_ONLY'), { judgeModel: 'local-ollama:gpt-oss:120b-cloud' });

    expect(dialled()).toEqual([]);
  });

  it('a picked cloud critic is not called; the local judge still runs', async () => {
    const result = await review(
      payload('LOCAL_ONLY', { criticEnabled: true, criticModel: 'OPENAI:gpt-4o-mini' }),
      {},
    );

    expect(dialled()).toEqual(['local-ollama/gemma3:4b']);
    expect(result?.criticEvaluation.parseFailed).toBe(true);
    expect(result?.judgeVerdict.decision).toBe(JudgeDecision.ACCEPT);
  });

  it('the automatic critic and the default judge stay local', async () => {
    await review(payload('LOCAL_ONLY', { criticEnabled: true }), {});

    expect(dialled().every((call) => call.startsWith('local-ollama/'))).toBe(true);
    expect(dialled()).toHaveLength(2);
  });

  it('outside local-only a picked cloud judge still runs', async () => {
    const result = await review(payload('MANUAL_MODEL'), {
      judgeModel: 'GEMINI:gemini-2.5-flash',
    });

    expect(dialled()).toEqual(['GEMINI/gemini-2.5-flash']);
    expect(result?.judgeVerdict.decision).toBe(JudgeDecision.ACCEPT);
  });
});

describe("Compare's judge and critic on a local-only thread", () => {
  let run: Mock;
  let build: Mock;
  let compare: CompareJudgeManager;

  const request = (overrides: Partial<CompareJudgeRequest> = {}): CompareJudgeRequest => ({
    userId: 'u1',
    threadId: 't1',
    runId: 'run-1',
    instructions: null,
    judgeModel: 'GEMINI:gemini-2.5-flash',
    critic: { enabled: true, model: null },
    lanes: [0, 1].map((laneIndex) => ({
      laneIndex,
      provider: 'local-ollama',
      model: `local-${String(laneIndex)}`,
      content: `private answer ${String(laneIndex)}`,
    })),
    laneContext: context,
    ...overrides,
  });

  const judgeOnLocalOnlyThread = (overrides: Partial<CompareJudgeRequest> = {}) =>
    runInLocalOnlyScope(localOnlyTurnOf(undefined, 'LOCAL_ONLY', []), () =>
      compare.judge(request(overrides)),
    );

  beforeEach(() => {
    run = vi.fn();
    build = vi.fn();
    compare = new CompareJudgeManager(
      { build } as unknown as ChatContextGatewayManager,
      { run } as unknown as ModeExecutionGatewayManager,
      referee,
      stream,
    );
  });

  it('reports the cloud judge unavailable without building or sending its question', async () => {
    const verdict = await judgeOnLocalOnlyThread();

    expect(run).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
    expect(verdict.status).toBe(CompareJudgeVerdictStatus.UNAVAILABLE);
    expect(verdict.winnerLaneIndex).toBeNull();
    expect(dialled()).toEqual([]);
  });

  it('with a local judge, never calls a picked cloud critic', async () => {
    build.mockResolvedValue({ context: { ...context, modelBudget: judgeBudget() }, thread: null });
    run.mockResolvedValue({ ...answer, content: 'not json' });

    await judgeOnLocalOnlyThread({
      judgeModel: 'local-ollama:gemma3:4b',
      critic: { enabled: true, model: 'OPENAI:gpt-4o-mini' },
    });

    expect(dialled()).toEqual([]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('with a local judge, the automatic critic is local too (it used to pick a cloud one)', async () => {
    build.mockResolvedValue({ context: { ...context, modelBudget: judgeBudget() }, thread: null });
    run.mockResolvedValue({ ...answer, content: 'not json' });

    await judgeOnLocalOnlyThread({ judgeModel: null });

    expect(dialled()).toEqual(['local-ollama/gemma3:4b', 'local-ollama/gemma3:4b']);
  });
});
