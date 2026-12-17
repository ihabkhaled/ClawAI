import { describe, expect, it } from 'vitest';

import { ApiClientError } from '@/services/shared/api-client';
import type { ResearchProviderTemplate } from '@/types/research-provider-template.types';

import {
  buildCreateFromTemplate,
  EMPTY_TEMPLATE_FORM,
  formForTemplate,
  mappingJsonError,
  RESEARCH_TEMPLATE_ERROR_KEYS,
  researchTemplateErrorKey,
  vendorsOf,
} from '../research-provider-template.utility';

const template = (patch: Partial<ResearchProviderTemplate> = {}): ResearchProviderTemplate => ({
  id: 't1',
  slug: 'serpent-web',
  vendor: 'serpent',
  label: 'Web search',
  description: null,
  kind: 'GENERIC_HTTP',
  baseUrl: 'https://vendor.example',
  engines: [{ id: 'bing', label: 'Bing' }],
  needsKey: true,
  blank: false,
  isSystem: true,
  timeoutMs: 15_000,
  defaultPriority: 100,
  costMicroUsdPerCall: null,
  ...patch,
});

describe('formForTemplate', () => {
  it('prefills the name with the first engine and keeps a key already typed', () => {
    const form = formForTemplate(template(), { ...EMPTY_TEMPLATE_FORM, apiKey: 'typed-value' });
    expect(form).toMatchObject({ templateId: 't1', name: 'Web search Bing', engineId: 'bing' });
    expect(form.apiKey).toBe('typed-value');
  });

  it('uses the label alone when the template has no engines', () => {
    expect(formForTemplate(template({ engines: [] }), EMPTY_TEMPLATE_FORM).name).toBe('Web search');
  });
});

describe('buildCreateFromTemplate', () => {
  it('sends only the simple fields when nothing advanced was touched', () => {
    const body = buildCreateFromTemplate({
      ...EMPTY_TEMPLATE_FORM,
      templateId: 't1',
      name: ' My provider ',
      apiKey: ' secret-value ',
    });
    expect(body).toEqual({ templateId: 't1', name: 'My provider', apiKey: 'secret-value' });
  });

  it('sends the advanced values as overrides, with domains split on commas', () => {
    const body = buildCreateFromTemplate({
      ...EMPTY_TEMPLATE_FORM,
      templateId: 't1',
      name: 'x',
      baseUrl: 'https://other.example',
      priority: '3',
      timeoutMs: '9000',
      costMicroUsdPerCall: '0',
      allowlistDomains: 'a.example, b.example,',
      mappingJson: '{"mapping":{"version":1}}',
    });
    expect(body.overrides).toEqual({
      baseUrl: 'https://other.example',
      priority: 3,
      timeoutMs: 9000,
      costMicroUsdPerCall: 0,
      allowlistDomains: ['a.example', 'b.example'],
      publicConfig: { mapping: { version: 1 } },
    });
  });

  it('ignores a number field that is not a whole number', () => {
    const body = buildCreateFromTemplate({
      ...EMPTY_TEMPLATE_FORM,
      templateId: 't1',
      name: 'x',
      priority: 'abc',
    });
    expect(body.overrides).toBeUndefined();
  });
});

describe('mappingJsonError', () => {
  it('accepts empty and an object, refuses broken text and non-objects', () => {
    expect(mappingJsonError('')).toBeNull();
    expect(mappingJsonError('{"a":1}')).toBeNull();
    expect(mappingJsonError('{oops')).toBe(RESEARCH_TEMPLATE_ERROR_KEYS.mappingJson);
    expect(mappingJsonError('[1]')).toBe(RESEARCH_TEMPLATE_ERROR_KEYS.mappingJson);
  });
});

describe('researchTemplateErrorKey', () => {
  it('maps 409, 400 and anything else to fixed sentences, never the server text', () => {
    expect(researchTemplateErrorKey(new ApiClientError({ message: 'raw text', status: 409 }))).toBe(
      RESEARCH_TEMPLATE_ERROR_KEYS.nameTaken,
    );
    expect(researchTemplateErrorKey(new ApiClientError({ message: 'raw text', status: 400 }))).toBe(
      RESEARCH_TEMPLATE_ERROR_KEYS.invalid,
    );
    expect(researchTemplateErrorKey(new Error('boom'))).toBe(RESEARCH_TEMPLATE_ERROR_KEYS.failed);
  });
});

describe('vendorsOf', () => {
  it('lists each keyed vendor once, sorted, and skips templates that need no key', () => {
    expect(
      vendorsOf([
        template({ vendor: 'serpent' }),
        template({ vendor: 'serpent' }),
        template({ vendor: 'mojeek' }),
        template({ vendor: 'self', needsKey: false }),
      ]),
    ).toEqual(['mojeek', 'serpent']);
  });
});
