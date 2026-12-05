import { describe, expect, it, vi } from 'vitest';
import type { WatchdogEvent } from '../../shared/event-bus';
import { InMemoryWatchdogFindingsRepository } from '../findings-repository';
import type { ModelCaller } from '../model-caller';
import { AiAnalysisPipeline } from '../pipeline';
import { StaticWatchdogModelRoleConfigRepository } from '../role-config';
import type { ModelRef, WatchdogModelRoleConfig } from '../types';

function makeEvent(overrides: Partial<WatchdogEvent> = {}): WatchdogEvent {
  return {
    id: 'evt-1',
    domain: 'log',
    severity: 'suspicious',
    source: '203.0.113.5',
    detectedAt: '2026-12-05T00:00:00.000Z',
    summary: 'auth failure burst',
    rawEvidence: { attempts: 12 },
    ...overrides,
  };
}

function verdictJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    isLikelyRealThreat: true,
    confidence: 0.8,
    explanation: 'looks real',
    recommendedAction: 'alert',
    ...overrides,
  });
}

describe('AiAnalysisPipeline fallback chaining', () => {
  it('falls through primary -> fallback1 -> fallback2 and uses the first model that succeeds', async () => {
    const primary: ModelRef = { provider: 'OLLAMA_CLOUD', model: 'primary' };
    const fallback1: ModelRef = { provider: 'OLLAMA_CLOUD', model: 'fallback-1' };
    const fallback2: ModelRef = { provider: 'OPENAI', model: 'fallback-2' };

    const config: WatchdogModelRoleConfig = {
      role: 'triage',
      primary,
      fallbacks: [fallback1, fallback2],
    };

    const calls: ModelRef[] = [];
    const modelCaller: ModelCaller = {
      call: vi.fn(async (model: ModelRef) => {
        calls.push(model);
        if (model.model === 'fallback-2') return verdictJson();
        throw new Error(`${model.model} is down`);
      }),
    };

    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository([config]),
      findingsRepository: new InMemoryWatchdogFindingsRepository(),
    });

    const finding = await pipeline.handleEvent(makeEvent());

    expect(calls.map((model) => model.model)).toEqual(['primary', 'fallback-1', 'fallback-2']);
    expect(finding?.aiAnalysisFailed).toBe(false);
    expect(finding?.roleResults).toHaveLength(1);

    const roleResult = finding?.roleResults[0];
    expect(roleResult?.modelUsed).toEqual(fallback2);
    expect(roleResult?.attempts).toHaveLength(3);
    expect(roleResult?.attempts.map((attempt) => attempt.succeeded)).toEqual([false, false, true]);
    expect(roleResult?.attempts[0]?.errorMessage).toContain('primary is down');
    expect(finding?.verdict.recommendedAction).toBe('alert');
  });

  it('never calls a later fallback once an earlier model succeeds', async () => {
    const primary: ModelRef = { provider: 'OLLAMA_CLOUD', model: 'primary' };
    const fallback1: ModelRef = { provider: 'OLLAMA_CLOUD', model: 'fallback-1' };

    const config: WatchdogModelRoleConfig = { role: 'triage', primary, fallbacks: [fallback1] };
    const calls: ModelRef[] = [];
    const modelCaller: ModelCaller = {
      call: vi.fn(async (model: ModelRef) => {
        calls.push(model);
        return verdictJson({ recommendedAction: 'none', isLikelyRealThreat: false });
      }),
    };

    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository([config]),
      findingsRepository: new InMemoryWatchdogFindingsRepository(),
    });

    await pipeline.handleEvent(makeEvent());

    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(primary);
  });

  it('runs a later role (false-positive-check) with the earlier role results as context', async () => {
    const triageConfig: WatchdogModelRoleConfig = {
      role: 'triage',
      primary: { provider: 'OLLAMA_CLOUD', model: 'triage-model' },
      fallbacks: [],
    };
    const falsePositiveConfig: WatchdogModelRoleConfig = {
      role: 'false-positive-check',
      primary: { provider: 'OLLAMA_CLOUD', model: 'fp-model' },
      fallbacks: [],
    };

    const seenPriorResultsLength: number[] = [];
    const modelCaller: ModelCaller = {
      call: vi.fn(async (_model: ModelRef, request) => {
        seenPriorResultsLength.push(request.priorRoleResults.length);
        return verdictJson({ recommendedAction: 'none', isLikelyRealThreat: false });
      }),
    };

    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository([
        triageConfig,
        falsePositiveConfig,
      ]),
      findingsRepository: new InMemoryWatchdogFindingsRepository(),
    });

    const finding = await pipeline.handleEvent(makeEvent());

    expect(seenPriorResultsLength).toEqual([0, 1]);
    expect(finding?.roleResults.map((result) => result.role)).toEqual([
      'triage',
      'false-positive-check',
    ]);
  });

  it('ignores events below the suspicious severity threshold', async () => {
    const modelCaller: ModelCaller = { call: vi.fn() };
    const findingsRepository = new InMemoryWatchdogFindingsRepository();
    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository(),
      findingsRepository,
    });

    const result = await pipeline.handleEvent(makeEvent({ severity: 'info' }));

    expect(result).toBeNull();
    expect(modelCaller.call).not.toHaveBeenCalled();
    expect(findingsRepository.findings).toHaveLength(0);
  });
});
