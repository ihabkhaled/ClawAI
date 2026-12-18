import { describe, expect, it } from 'vitest';

import { DeepResearchJobOrigin } from '@claw/shared-types';

import {
  chatStartRequestOf,
  pageStartRequestOf,
} from '../utilities/deep-job-start-request.utility';

describe('the numbers a start asks for', () => {
  it('asks for none from chat, so the registry defaults apply', () => {
    const request = chatStartRequestOf({
      userId: 'user-1',
      threadId: 'thread-1',
      userMessageId: 'um-1',
      topic: 'solar panel recycling in Europe',
      confirmedPaid: false,
    });
    expect(request.origin).toBe(DeepResearchJobOrigin.CHAT);
    expect(request.requested).toEqual({});
  });

  it('carries only the numbers a person typed on the page', () => {
    const base = { topic: 'solar panel recycling in Europe' };
    expect(pageStartRequestOf('user-1', base).requested).toEqual({});
    expect(pageStartRequestOf('user-1', { ...base, maxQueries: 40 }).requested).toEqual({
      maxQueries: 40,
    });
  });
});
