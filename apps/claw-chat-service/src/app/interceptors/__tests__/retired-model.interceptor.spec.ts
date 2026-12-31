import { type CallHandler, type ExecutionContext } from '@nestjs/common';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RetiredModelInterceptor } from '../retired-model.interceptor';

const contextFor = (request: { body: unknown }, type = 'http'): ExecutionContext =>
  ({
    getType: () => type,
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

const next: CallHandler = { handle: () => of('done') };

describe('RetiredModelInterceptor', () => {
  afterEach(() => vi.useRealTimers());

  it('rewrites the request body before the handler reads it', () => {
    vi.useFakeTimers({ now: new Date('2027-01-08T00:00:00Z') });
    const request = { body: { provider: 'OLLAMA', model: 'glm-5.2', content: 'hi' } };
    new RetiredModelInterceptor().intercept(contextFor(request), next);
    expect(request.body).toEqual({ provider: 'OLLAMA', model: 'glm-5.4', content: 'hi' });
  });

  it('leaves a non-HTTP context alone', () => {
    const body = { provider: 'OLLAMA', model: 'qwen3.5:397b' };
    const request = { body };
    new RetiredModelInterceptor().intercept(contextFor(request, 'rpc'), next);
    expect(request.body).toBe(body);
  });
});
