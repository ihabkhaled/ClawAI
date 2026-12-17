import { describe, expect, it } from 'vitest';

import type { ResearchProviderTemplateEngine } from '@/types/research-provider-template.types';
import type { SanitizedResearchProvider } from '@/types/research.types';
import {
  applyEngine,
  currentEngineId,
  filterByVendor,
  formatCallCost,
  mappingText,
  mergeConfig,
  NO_VENDOR_FILTER,
  parseMappingText,
  researchProviderKindName,
  researchProviderStatusName,
  researchVendorName,
  vendorKeyStates,
} from '@/utilities/research-provider-admin.utility';
import {
  buildResearchProviderUpdate,
  researchProviderEditValidationKey,
  toResearchProviderEditForm,
} from '@/utilities/research-provider-edit.utility';
import {
  buildTemplateUpdate,
  templateEditValidationKey,
  toTemplateEditForm,
} from '@/utilities/research-provider-template.utility';

const ENGINES: ResearchProviderTemplateEngine[] = [
  {
    id: 'google',
    label: 'Google',
    overlay: { mapping: { request: { fixed: { engine: 'google' } } } },
  },
  { id: 'bing', label: 'Bing', overlay: { mapping: { request: { fixed: { engine: 'bing' } } } } },
];

const provider = (patch: Partial<SanitizedResearchProvider> = {}): SanitizedResearchProvider =>
  ({
    id: 'p',
    kind: 'GENERIC_HTTP',
    name: 'Serpent Google',
    baseUrl: 'https://vendor.example',
    hasSecret: true,
    enabled: true,
    priority: 100,
    timeoutMs: 15_000,
    allowlistDomains: [],
    blocklistDomains: [],
    publicConfig: {
      mapping: { request: { fixed: { engine: 'google', hl: 'en' } }, paging: { maxPages: 1 } },
    },
    ...patch,
  }) as SanitizedResearchProvider;

describe('engine and mapping helpers', () => {
  it('finds the engine a row is on and merges another in without losing the rest of the mapping', () => {
    const row = provider();
    expect(currentEngineId(row.publicConfig, ENGINES)).toBe('google');
    expect(currentEngineId({}, ENGINES)).toBe('');

    const next = applyEngine(row.publicConfig, ENGINES, 'bing');

    expect(next).toEqual({
      mapping: { request: { fixed: { engine: 'bing', hl: 'en' } }, paging: { maxPages: 1 } },
    });
    expect(row.publicConfig).toEqual(provider().publicConfig);
    expect(applyEngine(row.publicConfig, ENGINES, 'nope')).toBe(row.publicConfig);
    expect(mergeConfig({ a: { b: 1 } }, { a: { c: 2 }, d: 3 })).toEqual({
      a: { b: 1, c: 2 },
      d: 3,
    });
  });

  it('reads and parses mapping text', () => {
    expect(JSON.parse(mappingText(provider().publicConfig))).toHaveProperty('request');
    expect(mappingText({})).toBe('');
    expect(parseMappingText('')).toBeUndefined();
    expect(parseMappingText('{ nope')).toBeNull();
    expect(parseMappingText('[1]')).toBeNull();
    expect(parseMappingText('{"a":1}')).toEqual({ a: 1 });
  });
});

describe('the edit form with engine and mapping', () => {
  it('sends nothing when nothing changed, the engine merge when the engine changed, and the typed mapping when typed', () => {
    const row = provider();
    const form = toResearchProviderEditForm(row, ENGINES);
    expect(form.engineId).toBe('google');
    expect(buildResearchProviderUpdate(row, form, ENGINES)).toEqual({});

    expect(buildResearchProviderUpdate(row, { ...form, engineId: 'bing' }, ENGINES)).toEqual({
      publicConfig: {
        mapping: { request: { fixed: { engine: 'bing', hl: 'en' } }, paging: { maxPages: 1 } },
      },
    });
    expect(
      buildResearchProviderUpdate(row, { ...form, mappingJson: '{"request":{}}' }, ENGINES),
    ).toEqual({ publicConfig: { mapping: { request: {} } } });
  });

  it('refuses mapping text that is not a JSON object, and keeps other config keys when the mapping is cleared', () => {
    const row = provider({ publicConfig: { keep: 1, mapping: { request: {} } } });
    const form = toResearchProviderEditForm(row, []);
    expect(researchProviderEditValidationKey({ ...form, mappingJson: '{ x' }, row)).toBe(
      'researchProviderTemplates.errors.mappingJson',
    );
    expect(buildResearchProviderUpdate(row, { ...form, mappingJson: '' })).toEqual({
      publicConfig: { keep: 1 },
    });
  });
});

describe('list helpers', () => {
  const rows = [
    provider({ id: 'a', vendor: 'serpent', hasSecret: true }),
    provider({ id: 'b', vendor: 'serpent', hasSecret: false }),
    provider({ id: 'c', vendor: null, hasSecret: true }),
  ];

  it('counts keys per vendor and filters by vendor', () => {
    expect(vendorKeyStates(rows)).toEqual([{ vendor: 'serpent', stored: 1, total: 2 }]);
    expect(filterByVendor(rows, '')).toHaveLength(3);
    expect(filterByVendor(rows, 'serpent').map((r) => r.id)).toEqual(['a', 'b']);
    expect(filterByVendor(rows, NO_VENDOR_FILTER).map((r) => r.id)).toEqual(['c']);
  });

  it('writes a price in dollars and a dash when there is none', () => {
    expect(formatCallCost(600)).toBe('$0.0006');
    expect(formatCallCost(1_500_000)).toBe('$1.5');
    expect(formatCallCost(null)).toBe('—');
  });
});

describe('the template edit form', () => {
  const detail = {
    id: 't',
    slug: 's',
    vendor: 'v',
    label: 'Web',
    description: null,
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://vendor.example',
    engines: [],
    needsKey: true,
    blank: false,
    isSystem: true,
    timeoutMs: 15_000,
    defaultPriority: 100,
    costMicroUsdPerCall: 50,
    config: { publicConfig: {} },
    deepResearchOnly: false,
  };

  it('sends only the changes and validates the typed values', () => {
    const form = toTemplateEditForm(detail);
    expect(buildTemplateUpdate(detail, form)).toEqual({});
    expect(
      buildTemplateUpdate(detail, {
        ...form,
        label: 'Our web',
        description: 'x',
        deepResearchOnly: true,
      }),
    ).toEqual({ label: 'Our web', description: 'x', deepResearchOnly: true });
    expect(
      buildTemplateUpdate(detail, { ...form, configJson: '{"publicConfig":{"a":1}}' }),
    ).toEqual({
      config: { publicConfig: { a: 1 } },
    });
    expect(templateEditValidationKey(form)).toBeNull();
    expect(templateEditValidationKey({ ...form, label: 'x' })).toBe(
      'researchProviderTemplates.errors.templateFields',
    );
    expect(templateEditValidationKey({ ...form, timeoutMs: '999' })).toBe(
      'researchProviderTemplates.errors.templateFields',
    );
    expect(templateEditValidationKey({ ...form, configJson: '[' })).toBe(
      'researchProviderTemplates.errors.mappingJson',
    );
  });
});

describe('display names', () => {
  const t = (key: string): string => `[${key}]`;

  it('reads a vendor, a kind and a status as words, with a readable fallback for an unknown one', () => {
    expect(researchVendorName('serpapi', t)).toBe('SerpAPI');
    expect(researchVendorName('custom', t)).toBe('[researchProviderTemplates.vendorCustom]');
    expect(researchVendorName('newvendor', t)).toBe('Newvendor');
    expect(researchProviderKindName('TAVILY', t)).toBe('Tavily');
    expect(researchProviderKindName('GENERIC_HTTP', t)).toBe(
      '[researchProviderTemplates.kindNames.GENERIC_HTTP]',
    );
    expect(researchProviderKindName('SOME_NEW_KIND', t)).toBe('Some new kind');
    expect(researchProviderStatusName('INVALID', t)).toBe(
      '[researchProviderTemplates.statusNames.INVALID]',
    );
    expect(researchProviderStatusName('ODD', t)).toBe('ODD');
  });
});
