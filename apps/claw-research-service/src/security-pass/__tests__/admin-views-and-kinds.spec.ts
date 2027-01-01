import 'reflect-metadata';

import { describe, expect, it } from 'vitest';

import { SearchProviderController } from '../../modules/search/controllers/search-provider.controller';
import {
  providerKindDetails,
  providerKindSummaries,
} from '../../modules/search/utilities/provider-kind-catalogue.utility';
import {
  adminJobSelect,
  adminJobWhere,
} from '../../modules/deep-research/utilities/deep-dashboard-query.utility';
import { whereOf } from '../../modules/deep-research/__tests__/deep-where';
import { deepAdminJobsQuerySchema } from '../../modules/deep-research/dto/deep-dashboard.dto';

/**
 * Security pass (rule 69), threat 3 and 6: what an administrator can read of other people's jobs, and what a
 * researcher can read of the provider kinds.
 */
describe('admin job table (what an admin sees of other users)', () => {
  const FORBIDDEN = [
    'topic',
    'questions',
    'title',
    'focus',
    'report',
    'reportMarkdown',
    'reportProvider',
    'reportModel',
    'researchPlan',
    'planState',
    'errorMessage',
    'summary',
    'notes',
    'leaseToken',
    'requestKey',
    'threadId',
    'chatUserMessageId',
    'chatAssistantMessageId',
    'searchDocument',
    'runId',
  ];

  it('selects metadata columns only', () => {
    expect(Object.keys(adminJobSelect).filter((key) => FORBIDDEN.includes(key))).toEqual([]);
  });

  it('the search is an exact id, never a text probe of questions', async () => {
    const resolved = await whereOf(
      adminJobWhere({ q: 'secret plans', page: 1, limit: 25 } as never, new Date()),
    );
    expect(resolved).toEqual({ OR: [{ id: 'secret plans' }, { userId: 'secret plans' }] });
    expect(JSON.stringify(resolved)).not.toMatch(/contains|search|topic|title|like/iu);
  });

  it('refuses an unknown key and an odd page size', () => {
    expect(deepAdminJobsQuerySchema.safeParse({ topic: 'x' }).success).toBe(false);
    expect(deepAdminJobsQuerySchema.safeParse({ limit: '100000' }).success).toBe(false);
  });
});

describe('provider kinds catalogue', () => {
  it('a researcher gets only the label, brand and purpose of each kind', () => {
    for (const entry of providerKindSummaries()) {
      expect(Object.keys(entry).sort()).toEqual(['brand', 'kind', 'label', 'purpose']);
    }
  });

  it('the details (addresses, key rules, engines) are admin only', () => {
    const handler = (SearchProviderController.prototype as unknown as Record<string, unknown>)[
      'kindDetails'
    ];
    expect(Reflect.getMetadata('roles', handler as object)).toContain('ADMIN');
    expect(Reflect.getMetadata('claw:require-permissions', handler as object)).toContain(
      'ADMIN_SYSTEM_VIEW',
    );
    expect(providerKindDetails().length).toBeGreaterThan(0);
  });

  it('no detail holds a key, a token or a private address', () => {
    const text = JSON.stringify(providerKindDetails());
    expect(text).not.toMatch(/\b(?:10\.\d+\.\d+\.\d+|192\.168\.|127\.0\.0\.1|169\.254\.)/u);
    expect(text).not.toMatch(/\b(?:sk-|ghp_|AKIA)[A-Za-z0-9]{8,}/u);
  });
});
