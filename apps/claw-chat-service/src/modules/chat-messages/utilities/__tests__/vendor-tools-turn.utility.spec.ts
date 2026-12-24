import { VendorToolBilling, VendorToolKind } from '../../../vendor-tools/enums/vendor-tool.enums';
import type {
  VendorToolAllowed,
  VendorToolSettings,
} from '../../../vendor-tools/types/vendor-tool.types';
import type { ExecutionOptions } from '../../types/execution-options.types';
import {
  buildVendorToolsTurn,
  pickVendorToolsTurn,
  vendorToolsHoldTokens,
} from '../vendor-tools-turn.utility';

const SETTINGS: VendorToolSettings = {
  allEnabled: true,
  freePlanEnabled: false,
  webSearchEnabled: true,
  codeExecutionEnabled: true,
  webSearchesPerAnswer: 3,
  codeRunsPerAnswer: 2,
  resultTokensPerUse: 6000,
  maxSources: 8,
  webFetchMaxContentTokens: 10000,
};

function allowed(
  kind: VendorToolKind,
  maxUses: number,
  unit: number,
  billing: VendorToolBilling = VendorToolBilling.PER_USE,
): VendorToolAllowed {
  return {
    allowed: true,
    kind,
    maxUses,
    capField: null,
    billing,
    unitPriceMicroUsd: unit,
    holdMicroUsd: unit * maxUses,
  };
}

const SEARCH = allowed(VendorToolKind.WEB_SEARCH, 3, 10_000);
const CODE = allowed(VendorToolKind.CODE_EXECUTION, 2, 5_000);

describe('vendorToolsHoldTokens', () => {
  it('turns each use into tokens at the input rate and adds its results', () => {
    // 30_000 micro-USD at 3_000_000 per million tokens = 10_000 tokens, plus 3 x 6000.
    expect(vendorToolsHoldTokens([SEARCH], SETTINGS, 3_000_000, false)).toBe(28_000);
  });

  it('adds the page a fetch may read when fetch rides with the search', () => {
    expect(vendorToolsHoldTokens([SEARCH], SETTINGS, 3_000_000, true)).toBe(58_000);
  });

  it('rounds up so the hold is never short', () => {
    expect(
      vendorToolsHoldTokens([allowed(VendorToolKind.WEB_SEARCH, 1, 1)], SETTINGS, 3_000_000, false),
    ).toBe(6_001);
  });
});

describe('buildVendorToolsTurn', () => {
  const base = {
    settings: SETTINGS,
    inputPerMillionMicroUsd: 3_000_000,
    nativeAnthropicBody: true,
  };

  it('sends nothing when nothing is allowed', () => {
    expect(buildVendorToolsTurn({ ...base, provider: 'OPENAI', allowed: [] })).toBeUndefined();
  });

  it('puts Claude search and fetch on the native body and counts the hold once', () => {
    const turn = buildVendorToolsTurn({ ...base, provider: 'ANTHROPIC', allowed: [SEARCH] });
    expect(turn?.anthropicVendorTools?.webSearch?.maxUses).toBe(3);
    expect(turn?.anthropicVendorTools?.webFetch).toMatchObject({
      maxUses: 3,
      maxContentTokens: 10000,
    });
    expect(turn?.anthropicVendorTools?.codeExecution).toBeUndefined();
    expect(turn?.anthropicVendorTools?.holdTokensPerUse).toBe(0);
    expect(turn?.vendorToolsHoldTokens).toBe(58_000);
  });

  it('puts Claude code on the native body, and carries that it is free next to a search', () => {
    const free = allowed(
      VendorToolKind.CODE_EXECUTION,
      2,
      4_167,
      VendorToolBilling.FREE_WITH_SEARCH,
    );
    const turn = buildVendorToolsTurn({
      ...base,
      provider: 'ANTHROPIC',
      allowed: [SEARCH, { ...free, holdMicroUsd: 0 }],
    });
    expect(turn?.anthropicVendorTools?.codeExecution).toBe(true);
    expect(turn?.vendorToolsPlan?.codeBilling).toBe(VendorToolBilling.FREE_WITH_SEARCH);
    // Search: 30_000 micro-USD = 10_000 tokens, 3 x 6000 results, 3 x 10000 fetched page; free code: 2 x 6000 results.
    expect(turn?.vendorToolsHoldTokens).toBe(10_000 + 18_000 + 30_000 + 12_000);
  });

  it('sends no Claude tool when the call is not on the native body', () => {
    expect(
      buildVendorToolsTurn({
        ...base,
        provider: 'ANTHROPIC',
        allowed: [SEARCH],
        nativeAnthropicBody: false,
      }),
    ).toBeUndefined();
  });

  it('gives OpenAI and Grok the Responses spec with the allowed caps', () => {
    const openai = buildVendorToolsTurn({ ...base, provider: 'OPENAI', allowed: [SEARCH, CODE] });
    expect(openai?.vendorServerTools).toEqual({
      vendor: 'OPENAI',
      spec: { webSearch: { maxCalls: 3 }, codeExecution: { maxCalls: 2 } },
    });
    expect(openai?.vendorToolsPlan?.codeBilling).toBe(VendorToolBilling.PER_USE);
    const session = allowed(
      VendorToolKind.CODE_EXECUTION,
      2,
      30_000,
      VendorToolBilling.PER_SESSION,
    );
    const sessionTurn = buildVendorToolsTurn({ ...base, provider: 'OPENAI', allowed: [session] });
    expect(sessionTurn?.vendorToolsPlan?.codeBilling).toBe(VendorToolBilling.PER_SESSION);
    const grok = buildVendorToolsTurn({ ...base, provider: 'GROK', allowed: [SEARCH] });
    expect(grok?.vendorServerTools).toEqual({
      vendor: 'GROK',
      spec: { webSearch: { maxCalls: 3 } },
    });
  });

  it('gives Gemini search and code together and holds for both', () => {
    const both = buildVendorToolsTurn({ ...base, provider: 'GEMINI', allowed: [SEARCH, CODE] });
    expect(both?.geminiServerTools).toEqual({
      googleSearch: true,
      urlContext: false,
      codeExecution: true,
    });
    expect(both?.vendorToolsPlan?.codeMax).toBe(2);
    expect(both?.vendorToolsHoldTokens).toBe(
      vendorToolsHoldTokens([SEARCH, CODE], SETTINGS, 3_000_000, false),
    );
    const codeOnly = buildVendorToolsTurn({ ...base, provider: 'GEMINI', allowed: [CODE] });
    expect(codeOnly?.geminiServerTools).toEqual({
      googleSearch: false,
      urlContext: false,
      codeExecution: true,
    });
  });

  it('sends nothing to a provider that has no server tools', () => {
    expect(
      buildVendorToolsTurn({ ...base, provider: 'MISTRAL', allowed: [SEARCH] }),
    ).toBeUndefined();
  });
});

describe('pickVendorToolsTurn', () => {
  it('returns only the vendor fields, or nothing', () => {
    expect(pickVendorToolsTurn(undefined)).toBeUndefined();
    const options: ExecutionOptions = {
      fastPathEnabled: false,
      applyShortResponseConstraint: false,
      vendorToolsOffer: true,
    };
    expect(pickVendorToolsTurn(options)).toBeUndefined();
    expect(pickVendorToolsTurn({ ...options, vendorToolsHoldTokens: 5 })).toEqual({
      vendorToolsHoldTokens: 5,
    });
  });
});
