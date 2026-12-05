import { describe, expect, it, vi } from 'vitest';
import type { WatchdogEvent } from '../../shared/event-bus';
import { InMemoryWatchdogFindingsRepository } from '../findings-repository';
import type { ModelCaller } from '../model-caller';
import { AiAnalysisPipeline } from '../pipeline';
import { StaticWatchdogModelRoleConfigRepository } from '../role-config';
import type { ModelRef, WatchdogModelRoleConfig } from '../types';

function makeEvent(): WatchdogEvent {
  return {
    id: 'evt-fail',
    domain: 'network',
    severity: 'confirmed-threat',
    source: '198.51.100.9',
    detectedAt: '2026-12-05T01:00:00.000Z',
    summary: 'port scan detected',
    rawEvidence: { ports: [22, 3389] },
  };
}

describe('AiAnalysisPipeline fail-toward-alert behavior', () => {
  it('writes an alert finding when every model for a role fails, never silence', async () => {
    const config: WatchdogModelRoleConfig = {
      role: 'triage',
      primary: { provider: 'OLLAMA_CLOUD', model: 'primary' },
      fallbacks: [{ provider: 'OLLAMA_CLOUD', model: 'fallback-1' }],
    };

    const modelCaller: ModelCaller = {
      call: vi.fn(async () => {
        throw new Error('model unreachable');
      }),
    };

    const findingsRepository = new InMemoryWatchdogFindingsRepository();
    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository([config]),
      findingsRepository,
    });

    const finding = await pipeline.handleEvent(makeEvent());

    expect(finding).not.toBeNull();
    expect(finding?.aiAnalysisFailed).toBe(true);
    expect(finding?.verdict.recommendedAction).toBe('alert');
    expect(finding?.verdict.confidence).toBe(0);
    expect(finding?.verdict.isLikelyRealThreat).toBe(true);
    expect(finding?.verdict.explanation).toMatch(/AI analysis failed/i);
    expect(findingsRepository.findings).toHaveLength(1);
    expect(findingsRepository.findings[0]).toBe(finding);
  });

  it('still alerts when no role is configured at all, rather than dropping the event', async () => {
    const modelCaller: ModelCaller = { call: vi.fn() };
    const findingsRepository = new InMemoryWatchdogFindingsRepository();
    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository([]),
      findingsRepository,
    });

    const finding = await pipeline.handleEvent(makeEvent());

    expect(finding?.aiAnalysisFailed).toBe(true);
    expect(finding?.verdict.recommendedAction).toBe('alert');
    expect(modelCaller.call).not.toHaveBeenCalled();
  });

  it('still alerts when a model returns output that fails verdict validation', async () => {
    const config: WatchdogModelRoleConfig = {
      role: 'triage',
      primary: { provider: 'OLLAMA_CLOUD', model: 'primary' },
      fallbacks: [],
    };
    const modelCaller: ModelCaller = {
      call: vi.fn(async () => 'I refuse to answer in JSON today.'),
    };

    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository([config]),
      findingsRepository: new InMemoryWatchdogFindingsRepository(),
    });

    const finding = await pipeline.handleEvent(makeEvent());

    expect(finding?.aiAnalysisFailed).toBe(true);
    expect(finding?.verdict.recommendedAction).toBe('alert');
    expect(finding?.roleResults[0]?.attempts[0]?.errorMessage).toMatch(
      /did not contain a JSON object/i,
    );
  });

  it('alerts even when only a later role in the chain fails after an earlier role succeeded', async () => {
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

    const modelCaller: ModelCaller = {
      call: vi.fn(async (model: ModelRef) => {
        if (model.model === 'triage-model') {
          return JSON.stringify({
            isLikelyRealThreat: true,
            confidence: 0.6,
            explanation: 'triage thinks this is real',
            recommendedAction: 'alert',
          });
        }
        throw new Error('fp model down');
      }),
    };

    const findingsRepository = new InMemoryWatchdogFindingsRepository();
    const pipeline = new AiAnalysisPipeline({
      modelCaller,
      roleConfigRepository: new StaticWatchdogModelRoleConfigRepository([
        triageConfig,
        falsePositiveConfig,
      ]),
      findingsRepository,
    });

    const finding = await pipeline.handleEvent(makeEvent());

    expect(finding?.aiAnalysisFailed).toBe(true);
    expect(finding?.verdict.recommendedAction).toBe('alert');
    expect(finding?.roleResults).toHaveLength(2);
    expect(findingsRepository.findings).toHaveLength(1);
  });
});
