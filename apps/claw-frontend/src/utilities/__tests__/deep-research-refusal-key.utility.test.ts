import { describe, expect, it } from 'vitest';

import { ApiClientError } from '@/services/shared/api-client';
import { deepResearchRefusalKey } from '@/utilities/deep-research.utility';

function refusal(code: string): ApiClientError {
  return new ApiClientError({ message: 'refused', status: 429, code });
}

describe('deepResearchRefusalKey', () => {
  it('reads a research-service refusal from the jobs table', () => {
    expect(deepResearchRefusalKey(refusal('DEEP_RESEARCH_NO_CREDIT_OR_LIMIT'))).toBe(
      'deepResearchJobs.refusal.noCreditOrLimit',
    );
  });

  it('reads the refusal chat-service raises when the writer model has no allowance left', () => {
    expect(deepResearchRefusalKey(refusal('DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED'))).toBe(
      'deepResearchChat.errors.writerAllowanceExhausted',
    );
  });

  it('is null for a failure it does not know', () => {
    expect(deepResearchRefusalKey(refusal('SOMETHING_ELSE'))).toBeNull();
    expect(deepResearchRefusalKey(new Error('x'))).toBeNull();
  });
});
