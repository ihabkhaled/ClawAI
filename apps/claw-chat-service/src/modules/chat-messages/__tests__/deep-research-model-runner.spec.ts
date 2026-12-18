import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE } from '../constants/deep-research.constants';
import { DeepResearchModelRunnerManager } from '../managers/deep-research-model-runner.manager';
import { isLimitRefusal } from '../utilities/deep-research-limit.utility';

const input = {
  provider: 'GEMINI',
  model: 'gemini-3.1-flash-lite',
  system: 'sys',
  prompt: 'x'.repeat(30_000),
  maxOutputTokens: 2_000,
};

const setup = (room: boolean) => {
  const access = { hasTokenQuotaRoom: vi.fn(async () => room) };
  const contextGateway = { build: vi.fn(async () => ({ context: { messages: [] } })) };
  const modeGateway = {
    run: vi.fn(async () => ({ content: 'a section', provider: 'GEMINI', model: 'm' })),
  };
  const runner = new DeepResearchModelRunnerManager(
    contextGateway as never,
    modeGateway as never,
    access as never,
  );
  return {
    access,
    contextGateway,
    modeGateway,
    call: runner.forRun('u1', new AbortController().signal),
  };
};

// fin-live-jobs job 11: a Free user (20,000 tokens a day) wrote 36,494 tokens; nothing asked before each section.
describe('the report writer model call and the plan allowance', () => {
  it('asks for room for the prompt plus the output ceiling before the call', async () => {
    const { access, call } = setup(true);
    await expect(call(input)).resolves.toMatchObject({ content: 'a section' });
    expect(access.hasTokenQuotaRoom).toHaveBeenCalledWith('u1', 10_001 + 2_000);
  });

  it('refuses with a limit error, before the model is called, when the allowance is gone', async () => {
    const { contextGateway, modeGateway, call } = setup(false);
    const error = await call(input).catch((caught: unknown) => caught);
    expect(isLimitRefusal(error)).toBe(true);
    expect(error).toMatchObject({ code: DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE });
    expect((error as { getStatus(): number }).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(contextGateway.build).not.toHaveBeenCalled();
    expect(modeGateway.run).not.toHaveBeenCalled();
  });
});
