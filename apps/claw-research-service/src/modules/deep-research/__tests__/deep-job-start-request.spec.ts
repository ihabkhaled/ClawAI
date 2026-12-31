import { describe, expect, it } from 'vitest';

import { DeepResearchJobOrigin } from '@claw/shared-types';

import { internalStartDeepJobSchema } from '../dto/deep-job.dto';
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

  it('keeps the options a chat send added to its budget', () => {
    const options = [{ key: 'SECOND_REVIEW' as const, priceMicroUsd: 500_000, plannedUnits: 1 }];
    const dto = internalStartDeepJobSchema.parse({
      userId: 'user-1',
      threadId: 'thread-1',
      userMessageId: 'um-1',
      topic: 'solar panel recycling in Europe',
      confirmedPaid: true,
      budgetMicroUsd: 2_000_000,
      options,
    });
    expect(chatStartRequestOf(dto).options).toEqual(options);
  });

  it('carries only the numbers a person typed on the page', () => {
    const base = { topic: 'solar panel recycling in Europe' };
    expect(pageStartRequestOf('user-1', base).requested).toEqual({});
    expect(pageStartRequestOf('user-1', { ...base, maxQueries: 40 }).requested).toEqual({
      maxQueries: 40,
    });
  });
});

describe('the languages and dates of a chat start', () => {
  const body = {
    userId: 'user-1',
    threadId: 'thread-1',
    userMessageId: 'um-1',
    topic: 'solar panel recycling in Europe',
  };

  it('become the job scope', () => {
    const dto = internalStartDeepJobSchema.parse({
      ...body,
      languageScope: 'CHOSEN',
      researchLanguages: ['de', 'de'],
      dateScope: 'YEAR',
    });
    expect(chatStartRequestOf(dto).scope).toEqual({
      languageScope: 'CHOSEN',
      languages: ['de'],
      dateScope: 'YEAR',
    });
  });

  it('store nothing when the send carried none', () => {
    expect(chatStartRequestOf(internalStartDeepJobSchema.parse(body))).not.toHaveProperty('scope');
  });

  it.each([
    { languageScope: 'CHOSEN' },
    { researchLanguages: ['de'] },
    { dateScope: 'CUSTOM' },
    { dateFrom: '2026-01-01' },
    { dateScope: 'CUSTOM', dateFrom: '2026-02-01', dateTo: '2026-01-01' },
  ])('refuse the incomplete choice %o', (scope) => {
    expect(internalStartDeepJobSchema.safeParse({ ...body, ...scope }).success).toBe(false);
  });
});
