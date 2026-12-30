import { describe, expect, it } from 'vitest';

import { OLLAMA_MODEL_RETIREMENTS } from '../../constants/model-retirement.constants';
import {
  currentJoinedModel,
  currentModelFor,
  withCurrentRequestModels,
  withCurrentThreadModels,
} from '../model-retirement.utility';

const BEFORE = Date.parse('2027-01-07T07:59:59Z');
const AFTER = Date.parse('2027-01-07T08:00:00Z');

describe('retired Ollama models', () => {
  it.each([
    ['glm-5.2', 'glm-5.4'],
    ['kimi-k2.7-code', 'glm-5.4'],
    ['kimi-k2.6', 'glm-5.4'],
    ['muse-spark-open', 'glm-5.4'],
    ['deepseek-v4-pro:0813', 'deepseek-v4.1-flash'],
    ['glm-5.2:cloud', 'glm-5.4'],
  ])('moves %s to %s from the retirement moment', (model, successor) => {
    expect(currentModelFor('OLLAMA', model, BEFORE)).toBe(model);
    expect(currentModelFor('OLLAMA', model, AFTER)).toBe(successor);
    expect(currentModelFor('OLLAMA_CLOUD', model, AFTER)).toBe(successor);
  });

  it('moves a model already gone', () => {
    expect(currentModelFor('OLLAMA', 'qwen3.5:397b', BEFORE)).toBe('glm-5.3');
  });

  it('leaves other providers, local runtimes and live models alone', () => {
    expect(currentModelFor('OPENROUTER', 'glm-5.2', AFTER)).toBe('glm-5.2');
    expect(currentModelFor('local-ollama', 'glm-5.2', AFTER)).toBe('glm-5.2');
    expect(currentModelFor('OLLAMA', 'glm-5.3', AFTER)).toBe('glm-5.3');
    expect(currentJoinedModel('gemma3:4b', AFTER)).toBe('gemma3:4b');
  });

  it('never names a retired model as a successor', () => {
    const retired = new Set(OLLAMA_MODEL_RETIREMENTS.map((row) => row.model));
    expect(OLLAMA_MODEL_RETIREMENTS.filter((row) => retired.has(row.successor))).toEqual([]);
  });

  it('moves every place a request names a model, and nothing else', () => {
    const body = {
      content: 'compare glm-5.2 with kimi',
      provider: 'OLLAMA',
      model: 'glm-5.2',
      judgeModel: 'OLLAMA:kimi-k2.7-code',
      models: [{ provider: 'OLLAMA', model: 'muse-spark-open' }, 'OLLAMA:kimi-k2.6'],
      stages: [{ selection: { provider: 'OLLAMA', model: 'deepseek-v4-pro' } }],
    };
    expect(withCurrentRequestModels(body, AFTER)).toEqual({
      content: 'compare glm-5.2 with kimi',
      provider: 'OLLAMA',
      model: 'glm-5.4',
      judgeModel: 'OLLAMA:glm-5.4',
      models: [{ provider: 'OLLAMA', model: 'glm-5.4' }, 'OLLAMA:glm-5.4'],
      stages: [{ selection: { provider: 'OLLAMA', model: 'deepseek-v4.1-flash' } }],
    });
  });

  it('moves the picks of a repair and of a manual selection', () => {
    const body = {
      targetProvider: 'OLLAMA',
      targetModel: 'kimi-k2.6',
      requestedProvider: 'OLLAMA',
      requestedModel: 'deepseek-v4-pro',
    };
    expect(withCurrentRequestModels(body, AFTER)).toEqual({
      targetProvider: 'OLLAMA',
      targetModel: 'glm-5.4',
      requestedProvider: 'OLLAMA',
      requestedModel: 'deepseek-v4.1-flash',
    });
  });

  it('leaves a tool result exactly as sent, so its receipt hash still matches', () => {
    const body = {
      structured: { provider: 'OLLAMA', model: 'glm-5.2', models: ['OLLAMA:glm-5.2'] },
    };
    expect(withCurrentRequestModels(body, AFTER)).toBe(body);
  });

  it('never turns two Compare lanes into one model twice', () => {
    const body = {
      models: [
        { provider: 'OLLAMA', model: 'glm-5.2' },
        { provider: 'OLLAMA', model: 'kimi-k2.6' },
        { provider: 'OLLAMA', model: 'glm-5.4' },
        { provider: 'OLLAMA', model: 'deepseek-v4-pro' },
      ],
    };
    expect(withCurrentRequestModels(body, AFTER)).toEqual({
      models: [
        { provider: 'OLLAMA', model: 'glm-5.2' },
        { provider: 'OLLAMA', model: 'kimi-k2.6' },
        { provider: 'OLLAMA', model: 'glm-5.4' },
        { provider: 'OLLAMA', model: 'deepseek-v4.1-flash' },
      ],
    });
  });

  it('returns the same object when nothing moves, and survives odd bodies', () => {
    const body = { provider: 'OLLAMA', model: 'glm-5.3', list: [1, null, { a: 'b' }] };
    expect(withCurrentRequestModels(body, AFTER)).toBe(body);
    expect(withCurrentRequestModels(undefined, AFTER)).toBeUndefined();
    expect(withCurrentRequestModels('text', AFTER)).toBe('text');
  });

  it('keeps a __proto__ key as plain data', () => {
    const body = JSON.parse(
      '{"__proto__":{"polluted":true},"provider":"OLLAMA","model":"glm-5.2"}',
    ) as object;
    const moved = withCurrentRequestModels(body, AFTER) as Record<string, unknown>;
    expect(moved['model']).toBe('glm-5.4');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.getPrototypeOf(moved)).toBe(Object.prototype);
  });

  it('moves a stored chat and keeps its other fields', () => {
    const thread = {
      id: 't1',
      preferredProvider: 'OLLAMA',
      preferredModel: 'kimi-k2.7-code',
      judgeModel: 'OLLAMA:deepseek-v4-pro:0813',
      criticModel: null,
    };
    expect(withCurrentThreadModels(thread, AFTER)).toEqual({
      ...thread,
      preferredModel: 'glm-5.4',
      judgeModel: 'OLLAMA:deepseek-v4.1-flash',
    });
  });
});
