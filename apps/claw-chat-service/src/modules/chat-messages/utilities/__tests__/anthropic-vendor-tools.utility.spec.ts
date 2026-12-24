import type { AnthropicVendorToolPolicy } from '../../types/anthropic-vendor-tools.types';
import {
  buildAnthropicVendorToolSpecs,
  collectAnthropicVendorSources,
  readAnthropicVendorToolUnits,
  vendorToolHoldTokens,
  vendorToolPolicyForSurface,
} from '../anthropic-vendor-tools.utility';

const policy: AnthropicVendorToolPolicy = {
  webSearch: { maxUses: 3 },
  webFetch: { maxUses: 2, maxContentTokens: 20_000 },
  codeExecution: true,
  holdTokensPerUse: 8_000,
  maxSources: 5,
};

describe('buildAnthropicVendorToolSpecs', () => {
  it('sends nothing without a policy or with every tool off', () => {
    expect(buildAnthropicVendorToolSpecs(undefined)).toEqual([]);
    expect(
      buildAnthropicVendorToolSpecs({ holdTokensPerUse: 1, maxSources: 1, codeExecution: false }),
    ).toEqual([]);
  });

  it('sends the vendor maximum on search and fetch and keeps the model calling them directly', () => {
    const specs = buildAnthropicVendorToolSpecs(policy);
    expect(specs).toEqual([
      {
        type: 'web_search_20260318',
        name: 'web_search',
        max_uses: 3,
        allowed_callers: ['direct'],
      },
      {
        type: 'web_fetch_20260318',
        name: 'web_fetch',
        max_uses: 2,
        max_content_tokens: 20_000,
        allowed_callers: ['direct'],
      },
      { type: 'code_execution_20260521', name: 'code_execution' },
    ]);
  });

  it('never sends a search or fetch without a positive maximum of uses', () => {
    const specs = buildAnthropicVendorToolSpecs({
      ...policy,
      webSearch: { maxUses: 0 },
      webFetch: { maxUses: 1.5, maxContentTokens: 10 },
      codeExecution: false,
    });
    expect(specs).toEqual([]);
  });

  it('sends one domain list only, allowed before blocked', () => {
    const [search] = buildAnthropicVendorToolSpecs({
      holdTokensPerUse: 1,
      maxSources: 1,
      webSearch: { maxUses: 1, allowedDomains: ['a.com'], blockedDomains: ['b.com'] },
    });
    expect(search).toMatchObject({ allowed_domains: ['a.com'] });
    expect(search).not.toHaveProperty('blocked_domains');
  });
});

describe('vendorToolPolicyForSurface', () => {
  it('drops the policy on deep research and keeps it elsewhere', () => {
    expect(vendorToolPolicyForSurface(policy, { deepResearch: true })).toBeUndefined();
    expect(vendorToolPolicyForSurface(policy, { deepResearch: false })).toBe(policy);
  });
});

describe('vendorToolHoldTokens', () => {
  it('reserves the results of every allowed search and fetch', () => {
    expect(vendorToolHoldTokens(policy)).toBe(5 * 8_000);
    expect(vendorToolHoldTokens(undefined)).toBe(0);
  });
});

describe('readAnthropicVendorToolUnits', () => {
  it('reads the vendor counters', () => {
    expect(
      readAnthropicVendorToolUnits({
        usage: { server_tool_use: { web_search_requests: 2, web_fetch_requests: 1 } },
      }),
    ).toEqual({ webSearchRequests: 2, webFetchRequests: 1, codeExecutionRequests: 0 });
  });

  it('reports nothing when no tool ran or the counters are junk', () => {
    expect(readAnthropicVendorToolUnits({ usage: { input_tokens: 5 } })).toBeUndefined();
    expect(
      readAnthropicVendorToolUnits({ usage: { server_tool_use: { web_search_requests: -3 } } }),
    ).toBeUndefined();
    expect(readAnthropicVendorToolUnits(null)).toBeUndefined();
  });
});

describe('collectAnthropicVendorSources', () => {
  const blocks = [
    { type: 'server_tool_use' },
    {
      type: 'web_search_tool_result',
      content: [
        {
          type: 'web_search_result',
          url: 'https://example.com/a',
          title: 'A',
          encrypted_content: 'secret',
        },
        { type: 'web_search_result', url: 'javascript:alert(1)', title: 'bad' },
      ],
    },
    {
      type: 'web_fetch_tool_result',
      content: {
        type: 'web_fetch_result',
        url: 'https://example.com/b',
        content: { title: 'B' },
      },
    },
    {
      type: 'text',
      text: 'x',
      citations: [
        { type: 'web_search_result_location', url: 'https://example.com/a', title: 'A again' },
      ],
    },
    {
      type: 'web_search_tool_result',
      content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' },
    },
  ];

  it('returns distinct http(s) pages with link and title only', () => {
    const sources = collectAnthropicVendorSources(blocks, 10);
    expect(sources).toEqual([
      { url: 'https://example.com/a', title: 'A', origin: 'web_search' },
      { url: 'https://example.com/b', title: 'B', origin: 'web_fetch' },
    ]);
    expect(JSON.stringify(sources)).not.toContain('secret');
  });

  it('stops at the maximum and returns none when it is zero', () => {
    expect(collectAnthropicVendorSources(blocks, 1)).toHaveLength(1);
    expect(collectAnthropicVendorSources(blocks, 0)).toEqual([]);
    expect(collectAnthropicVendorSources(undefined, 5)).toEqual([]);
  });
});
