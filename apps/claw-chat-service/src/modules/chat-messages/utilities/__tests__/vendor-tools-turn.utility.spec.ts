import { VendorToolBilling, VendorToolKind } from '../../../vendor-tools/enums/vendor-tool.enums';
import type {
  VendorToolAllowed,
  VendorToolSettings,
} from '../../../vendor-tools/types/vendor-tool.types';
import type { ExecutionOptions } from '../../types/execution-options.types';
import {
  buildVendorToolsTurn,
  heldVendorToolCost,
  pickVendorToolsTurn,
  vendorToolsHoldMicroUsd,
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
  it('counts the results of each use, never the fee', () => {
    expect(vendorToolsHoldTokens([SEARCH], SETTINGS, false)).toBe(18_000);
    expect(vendorToolsHoldTokens([SEARCH, CODE], SETTINGS, false)).toBe(30_000);
  });

  it('adds the page a fetch may read when fetch rides with the search', () => {
    expect(vendorToolsHoldTokens([SEARCH], SETTINGS, true)).toBe(48_000);
  });
});

describe('the vendor fees of a turn', () => {
  it('adds the most every allowed tool may cost, as money', () => {
    expect(vendorToolsHoldMicroUsd([SEARCH, CODE])).toBe(40_000);
    const turn = buildVendorToolsTurn({
      settings: SETTINGS,
      nativeAnthropicBody: true,
      provider: 'OPENAI',
      allowed: [SEARCH, CODE],
    });
    expect(turn?.vendorToolsHoldMicroUsd).toBe(40_000);
  });

  it('goes to the reserve input only when there is one', () => {
    const options = { fastPathEnabled: false, applyShortResponseConstraint: false };
    expect(heldVendorToolCost(undefined)).toEqual({});
    expect(heldVendorToolCost({ ...options, vendorToolsHoldMicroUsd: 0 })).toEqual({});
    expect(heldVendorToolCost({ ...options, vendorToolsHoldMicroUsd: 30_000 })).toEqual({
      toolCostMicroUsd: 30_000,
    });
  });
});

describe('buildVendorToolsTurn', () => {
  const base = {
    settings: SETTINGS,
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
    expect(turn?.vendorToolsHoldTokens).toBe(48_000);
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
    // 3 x 6000 search results, 3 x 10000 fetched page; free code: 2 x 6000 results and no fee.
    expect(turn?.vendorToolsHoldTokens).toBe(18_000 + 30_000 + 12_000);
    expect(turn?.vendorToolsHoldMicroUsd).toBe(30_000);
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
      vendorToolsHoldTokens([SEARCH, CODE], SETTINGS, false),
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
    const held = { vendorToolsHoldTokens: 5, vendorToolsHoldMicroUsd: 7 };
    expect(pickVendorToolsTurn({ ...options, ...held })).toEqual(held);
  });
});
