import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { PLATFORM_SEED_BY_SLUG } from '../../../admin-curation/constants/platform-seeds';
import { remoteCatalogTarget, serverTarget } from '../../__tests__/runtime-fixtures';
import { type CatalogTarget } from '../../types/invoke.types';
import {
  mayCarryTextOutside,
  platformIsOnlyRecipient,
  sendsTextOutside,
  takesFreeText,
} from '../sends-text-outside.utility';

const URL_SCHEMA = {
  type: 'object',
  properties: { urls: { type: 'array', items: { type: 'string' } } },
};
const QUERY_SCHEMA = { type: 'object', properties: { query: { type: 'string' } } };
const CHOICE_SCHEMA = {
  type: 'object',
  properties: { mode: { type: 'string', enum: ['fast', 'deep'] } },
};

/** A connected curated platform's READ tool, the way the resolver builds it. */
function connected(
  slug: string,
  toolName: string,
  overrides: Partial<CatalogTarget> = {},
): CatalogTarget {
  return remoteCatalogTarget({
    slug,
    toolName,
    riskLevel: RiskLevel.READ,
    inputSchema: QUERY_SCHEMA,
    accountConnected: true,
    ...overrides,
  });
}

describe('mayCarryTextOutside: a READ on a connected account (finding N3)', () => {
  it('asks for the Exa and Tavily tools that fetch an address a caller names', () => {
    expect(
      mayCarryTextOutside(connected('exa', 'web_fetch_exa', { inputSchema: URL_SCHEMA })),
    ).toBe(true);
    for (const name of ['tavily_extract', 'tavily_crawl', 'tavily_map']) {
      expect(mayCarryTextOutside(connected('tavily', name, { inputSchema: URL_SCHEMA }))).toBe(
        true,
      );
    }
  });

  it('does not ask for a tool whose only recipient is the platform (its own search)', () => {
    expect(mayCarryTextOutside(connected('exa', 'web_search_exa'))).toBe(false);
    expect(mayCarryTextOutside(connected('tavily', 'tavily_search'))).toBe(false);
    expect(
      mayCarryTextOutside(connected('notion', 'notion_search', { remoteName: 'notion-search' })),
    ).toBe(false);
  });

  it('reads the declaration from the seed by the vendor name, not the local one', () => {
    const local = connected('notion', 'notion_fetch', { remoteName: 'notion-fetch' });
    expect(platformIsOnlyRecipient(local)).toBe(true);
    // A tool the seed never listed as READ has no written-down recipient: nobody said the platform is the only one.
    expect(platformIsOnlyRecipient(connected('notion', 'notion_something_new'))).toBe(false);
  });

  it('asks when the recipient is unknown: an unlisted platform and a user-registered server', () => {
    expect(PLATFORM_SEED_BY_SLUG.has('made-up-platform')).toBe(false);
    expect(mayCarryTextOutside(connected('made-up-platform', 'search'))).toBe(true);
    expect(
      mayCarryTextOutside(
        serverTarget({
          riskLevel: RiskLevel.READ,
          accountConnected: true,
          inputSchema: QUERY_SCHEMA,
        }),
      ),
    ).toBe(true);
  });

  it('does not ask for a tool that takes only fixed choices, even one the seed calls outside', () => {
    expect(
      mayCarryTextOutside(connected('exa', 'web_fetch_exa', { inputSchema: CHOICE_SCHEMA })),
    ).toBe(false);
  });

  it('still reaches the answer of sendsTextOutside for an account with no sign-in', () => {
    const open = connected('exa', 'web_search_exa', { accountConnected: false });
    expect(sendsTextOutside(open)).toBe(true);
    // With no account the platform is not "the only recipient" of anything: the old rule stands.
    expect(mayCarryTextOutside(open)).toBe(true);
  });
});

describe('takesFreeText: a shape it does not fully understand counts as free text (finding F1)', () => {
  const wrap = (field: Record<string, unknown>): Record<string, unknown> => ({
    type: 'object',
    properties: { url: field },
  });

  it.each([
    ['a nullable string, array type', wrap({ type: ['string', 'null'] })],
    ['anyOf with a string', wrap({ anyOf: [{ type: 'string' }, { type: 'null' }] })],
    ['oneOf with a string', wrap({ oneOf: [{ type: 'string' }, { type: 'number' }] })],
    ['allOf with a string', wrap({ allOf: [{ type: 'string' }, { minLength: 1 }] })],
    ['a $ref', wrap({ $ref: '#/$defs/url' })],
    ['an object that lets any extra field in', { type: 'object', additionalProperties: true }],
    [
      'an object whose extra fields are strings',
      { type: 'object', additionalProperties: { type: 'string' } },
    ],
    ['a field with no type', wrap({ description: 'where to go' })],
    ['an array type with an unknown name', wrap({ type: ['string-ish'] })],
    ['an array with no item schema', wrap({ type: 'array' })],
    ['a tuple array with a string', wrap({ type: 'array', prefixItems: [{ type: 'string' }] })],
    ['an untyped schema', {}],
  ])('treats %s as free text', (_name, schema) => {
    expect(takesFreeText(schema)).toBe(true);
  });

  it.each([
    ['an enum', wrap({ type: 'string', enum: ['a', 'b'] })],
    ['a const', wrap({ const: 'fixed' })],
    ['a boolean', wrap({ type: 'boolean' })],
    ['a number', wrap({ type: ['number', 'null'] })],
    ['a nullable integer through anyOf', wrap({ anyOf: [{ type: 'integer' }, { type: 'null' }] })],
    ['a closed object of numbers', { ...wrap({ type: 'integer' }), additionalProperties: false }],
    ['an array of enum values', wrap({ type: 'array', items: { enum: ['x', 'y'] } })],
    ['no input at all', { type: 'object', properties: {} }],
  ])('keeps %s as not free text', (_name, schema) => {
    expect(takesFreeText(schema)).toBe(false);
  });

  it('asks for a READ tool of a signed-in platform whose address field is nullable', () => {
    const tool = connected('made-up-platform', 'open_page', {
      inputSchema: wrap({ type: ['string', 'null'] }),
    });
    expect(mayCarryTextOutside(tool)).toBe(true);
  });
});
