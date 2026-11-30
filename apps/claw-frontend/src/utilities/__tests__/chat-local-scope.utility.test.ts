import { describe, expect, it } from 'vitest';

import { ROUTING_MODE_OPTIONS } from '@/constants/routing.constants';
import { RoutingMode } from '@/enums';
import {
  isLocalOnlyRoutingMode,
  localOnlyJudgeOptions,
  localOnlyModelGroups,
  routingModeOptions,
} from '@/utilities/local-model-scope.utility';
import { planAccessPairs } from '@/utilities/model-plan-pairs.utility';

const AVAILABILITY = {
  privacyFirstAvailable: true,
  models: [
    { provider: 'local-ollama', model: 'llama3.2:latest' },
    { provider: 'local-llamacpp', model: 'phi-4-mini:Q4_K_M' },
    { provider: 'OPENAI', model: 'gpt-never' },
  ],
};

describe('privacy-first', () => {
  it('is offered only while a local model can answer it', () => {
    expect(routingModeOptions(ROUTING_MODE_OPTIONS, false)).not.toContain(
      RoutingMode.PRIVACY_FIRST,
    );
    expect(routingModeOptions(ROUTING_MODE_OPTIONS, true)).toContain(RoutingMode.PRIVACY_FIRST);
  });

  it('stays visible on a form already holding it', () => {
    expect(routingModeOptions(ROUTING_MODE_OPTIONS, false, RoutingMode.PRIVACY_FIRST)).toContain(
      RoutingMode.PRIVACY_FIRST,
    );
  });
});

describe('local-only conversations', () => {
  it('covers LOCAL_ONLY and PRIVACY_FIRST', () => {
    expect(isLocalOnlyRoutingMode('LOCAL_ONLY')).toBe(true);
    expect(isLocalOnlyRoutingMode('PRIVACY_FIRST')).toBe(true);
    expect(isLocalOnlyRoutingMode('AUTO')).toBe(false);
    expect(isLocalOnlyRoutingMode(null)).toBe(false);
  });

  it('offers only local runtimes, locked where the plan says so', () => {
    const groups = localOnlyModelGroups(
      AVAILABILITY,
      { 'local-ollama': 'Ollama (Local)' },
      (provider) => provider === 'local-llamacpp',
    );
    expect(groups.map((group) => group.provider)).toEqual(['local-ollama', 'local-llamacpp']);
    expect(groups[1]?.models[0]?.isLocked).toBe(true);
  });

  it('keeps only installed local judges, matching the implicit latest tag', () => {
    const options = [
      { value: null, label: 'Auto' },
      { value: 'llama3.2', label: 'llama3.2' },
      { value: 'OPENAI:gpt-5', label: 'cloud' },
    ];
    expect(localOnlyJudgeOptions(options, AVAILABILITY).map((option) => option.value)).toEqual([
      null,
      'llama3.2',
    ]);
  });
});

describe('plan check pairs', () => {
  it('asks about installed local models as well, once each', () => {
    const pairs = planAccessPairs(
      [{ provider: 'OPENAI', modelKey: 'gpt-5' } as never],
      [{ name: 'llama3.2', tag: 'latest', isInstalled: true } as never],
      [],
      { privacyFirstAvailable: true, models: [{ provider: 'local-ollama', model: 'llama3.2' }] },
    );
    expect(pairs).toEqual([
      { provider: 'OPENAI', modelKey: 'gpt-5' },
      { provider: 'local-ollama', modelKey: 'llama3.2' },
    ]);
  });
});
