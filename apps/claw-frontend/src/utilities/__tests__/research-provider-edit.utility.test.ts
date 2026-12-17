import { describe, expect, it } from 'vitest';

import { RESEARCH_PROVIDER_ERROR_KEYS } from '@/constants/research-provider-edit.constants';
import { ResearchProviderStatus } from '@/enums/research-provider-status.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { SanitizedResearchProvider } from '@/types';
import {
  buildResearchProviderUpdate,
  filterResearchProviders,
  needsKeyForNewHost,
  parseDomainList,
  researchProviderEditValidationKey,
  researchProviderSaveErrorKey,
  toResearchProviderEditForm,
} from '@/utilities/research-provider-edit.utility';

const provider: SanitizedResearchProvider = {
  id: 'p1',
  kind: 'TAVILY',
  name: 'Tavily Main',
  description: null,
  baseUrl: 'https://api.example.com',
  hasSecret: true,
  secretVersion: 3,
  enabled: true,
  priority: 100,
  status: ResearchProviderStatus.ACTIVE,
  publicConfig: {},
  allowlistDomains: ['a.com'],
  blocklistDomains: [],
  timeoutMs: 15_000,
  lastValidatedAt: null,
  validationError: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('buildResearchProviderUpdate', () => {
  it('sends nothing when nothing changed, so a save can never wipe a key or a setting', () => {
    expect(buildResearchProviderUpdate(provider, toResearchProviderEditForm(provider))).toEqual({});
  });

  it('never reads the key back: the form starts with an empty key', () => {
    expect(toResearchProviderEditForm(provider).apiKey).toBe('');
  });

  it('sends only the fields that changed', () => {
    const form = { ...toResearchProviderEditForm(provider), name: ' Tavily Two ', priority: '5' };
    expect(buildResearchProviderUpdate(provider, form)).toEqual({
      name: 'Tavily Two',
      priority: 5,
    });
  });

  it('sends a key only when one was typed, wrapped as the secret config', () => {
    const form = { ...toResearchProviderEditForm(provider), apiKey: '  new-key  ' };
    expect(buildResearchProviderUpdate(provider, form)).toEqual({
      secretConfig: { apiKey: 'new-key' },
    });
    expect(
      buildResearchProviderUpdate(provider, { ...form, apiKey: '   ' }).secretConfig,
    ).toBeUndefined();
  });

  it('can switch a provider off and clear a domain list (an empty list is a real change)', () => {
    const form = {
      ...toResearchProviderEditForm(provider),
      enabled: false,
      allowlistDomains: '',
    };
    expect(buildResearchProviderUpdate(provider, form)).toEqual({
      enabled: false,
      allowlistDomains: [],
    });
  });

  it('never sends a field the update route does not accept (kind, status, config)', () => {
    const body = buildResearchProviderUpdate(provider, {
      ...toResearchProviderEditForm(provider),
      name: 'Other',
      baseUrl: 'https://b.example.com',
      timeoutMs: '2000',
      blocklistDomains: 'x.com',
    });
    expect(Object.keys(body).sort()).toEqual(['baseUrl', 'blocklistDomains', 'name', 'timeoutMs']);
  });
});

describe('parseDomainList', () => {
  it('splits on lines and commas, trims, drops blanks and repeats', () => {
    expect(parseDomainList(' a.com\n\nb.com, a.com ,c.com\r\n')).toEqual([
      'a.com',
      'b.com',
      'c.com',
    ]);
  });
});

describe('researchProviderEditValidationKey', () => {
  const ok = toResearchProviderEditForm(provider);

  it('accepts the form a provider opens with', () => {
    expect(researchProviderEditValidationKey(ok)).toBeNull();
  });

  it.each([
    [{ name: 'x' }, RESEARCH_PROVIDER_ERROR_KEYS.nameLength],
    [{ name: 'x'.repeat(81) }, RESEARCH_PROVIDER_ERROR_KEYS.nameLength],
    [{ baseUrl: 'not a url' }, RESEARCH_PROVIDER_ERROR_KEYS.baseUrl],
    [{ baseUrl: 'javascript:alert(1)' }, RESEARCH_PROVIDER_ERROR_KEYS.baseUrl],
    [{ priority: '-1' }, RESEARCH_PROVIDER_ERROR_KEYS.priority],
    [{ priority: '1001' }, RESEARCH_PROVIDER_ERROR_KEYS.priority],
    [{ priority: '1.5' }, RESEARCH_PROVIDER_ERROR_KEYS.priority],
    [{ priority: '' }, RESEARCH_PROVIDER_ERROR_KEYS.priority],
    [{ timeoutMs: '999' }, RESEARCH_PROVIDER_ERROR_KEYS.timeout],
    [{ timeoutMs: '60001' }, RESEARCH_PROVIDER_ERROR_KEYS.timeout],
    [{ apiKey: 'k'.repeat(4097) }, RESEARCH_PROVIDER_ERROR_KEYS.apiKey],
    [
      { allowlistDomains: Array.from({ length: 51 }, (_, i) => `d${String(i)}.com`).join('\n') },
      RESEARCH_PROVIDER_ERROR_KEYS.domains,
    ],
    [{ blocklistDomains: 'a'.repeat(257) }, RESEARCH_PROVIDER_ERROR_KEYS.domains],
  ])('refuses %j', (patch, key) => {
    expect(researchProviderEditValidationKey({ ...ok, ...patch })).toBe(key);
  });
});

describe('researchProviderSaveErrorKey', () => {
  const failure = (status: number): ApiClientError =>
    new ApiClientError({ message: 'raw server text with sk-secret', status });

  it('maps 409, 400 and 404 to their own sentences and anything else to a generic one', () => {
    expect(researchProviderSaveErrorKey(failure(409))).toBe(RESEARCH_PROVIDER_ERROR_KEYS.nameTaken);
    expect(researchProviderSaveErrorKey(failure(400))).toBe(RESEARCH_PROVIDER_ERROR_KEYS.invalid);
    expect(researchProviderSaveErrorKey(failure(404))).toBe(RESEARCH_PROVIDER_ERROR_KEYS.gone);
    expect(researchProviderSaveErrorKey(failure(500))).toBe(
      RESEARCH_PROVIDER_ERROR_KEYS.saveFailed,
    );
    expect(researchProviderSaveErrorKey(new Error('boom'))).toBe(
      RESEARCH_PROVIDER_ERROR_KEYS.saveFailed,
    );
  });
});

describe('key for a new host', () => {
  const form = toResearchProviderEditForm(provider);

  it('asks for a key only when the host changes, a key is stored and none was typed', () => {
    const moved = { ...form, baseUrl: 'https://other.example.org' };
    expect(needsKeyForNewHost(provider, form)).toBe(false);
    expect(needsKeyForNewHost(provider, moved)).toBe(true);
    expect(needsKeyForNewHost(provider, { ...moved, apiKey: 'fake-credential-1' })).toBe(false);
    expect(needsKeyForNewHost({ ...provider, hasSecret: false }, moved)).toBe(false);
    expect(researchProviderEditValidationKey(moved, provider)).toBe(
      RESEARCH_PROVIDER_ERROR_KEYS.keyForNewHost,
    );
  });

  it('shows the same fixed sentence when the server answers with the key-required code', () => {
    const error = new ApiClientError({
      message: 'raw',
      status: 400,
      code: 'SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST',
    });
    expect(researchProviderSaveErrorKey(error)).toBe(RESEARCH_PROVIDER_ERROR_KEYS.keyForNewHost);
  });
});

describe('filterResearchProviders', () => {
  const other = { ...provider, id: 'p2', name: 'Brave', kind: 'BRAVE' };

  it('matches name, kind and address, ignoring case; blank keeps all', () => {
    expect(filterResearchProviders([provider, other], 'BRAVE')).toEqual([other]);
    expect(filterResearchProviders([provider, other], 'tavily')).toEqual([provider]);
    expect(filterResearchProviders([provider, other], 'api.example')).toHaveLength(2);
    expect(filterResearchProviders([provider, other], '   ')).toHaveLength(2);
    expect(filterResearchProviders([provider, other], 'zzz')).toEqual([]);
  });
});
