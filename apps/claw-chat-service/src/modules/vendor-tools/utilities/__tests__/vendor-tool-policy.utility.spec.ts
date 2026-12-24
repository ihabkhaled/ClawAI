import { RoutingMode } from '@claw/shared-types';

import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import {
  VendorToolBilling,
  VendorToolCapField,
  VendorToolDenyReason,
  VendorToolKind,
} from '../../enums/vendor-tool.enums';
import type { VendorToolRequest, VendorToolSettings } from '../../types/vendor-tool.types';
import {
  buildVendorToolSettings,
  decideVendorTool,
  decideVendorTools,
  freeCodeNextToSearch,
} from '../vendor-tool-policy.utility';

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

function request(over: Partial<VendorToolRequest> = {}): VendorToolRequest {
  return {
    kind: VendorToolKind.WEB_SEARCH,
    provider: 'ANTHROPIC',
    surface: ChatSurface.CHAT,
    routingMode: RoutingMode.AUTO,
    localOnlyThread: false,
    codingAgent: false,
    paidPlan: true,
    answerCall: true,
    otherToolsOffered: false,
    ownSearchRan: false,
    webOff: false,
    connectedApp: false,
    rates: { searchCallMicroUsd: 10_000, codeRunMicroUsd: 5_000 },
    settings: SETTINGS,
    ...over,
  };
}

describe('decideVendorTool', () => {
  it('allows a priced search on a paid chat and holds the most calls at the row price', () => {
    expect(decideVendorTool(request())).toEqual({
      allowed: true,
      kind: VendorToolKind.WEB_SEARCH,
      maxUses: 3,
      capField: VendorToolCapField.MAX_USES,
      billing: VendorToolBilling.PER_USE,
      unitPriceMicroUsd: 10_000,
      holdMicroUsd: 30_000,
    });
  });

  it('treats a missing surface as normal chat', () => {
    expect(decideVendorTool(request({ surface: undefined })).allowed).toBe(true);
  });

  it.each(
    Object.values(ChatSurface).filter((s) => s !== ChatSurface.CHAT && s !== ChatSurface.COMPARE),
  )('refuses surface %s', (surface) => {
    expect(decideVendorTool(request({ surface }))).toMatchObject({
      allowed: false,
      reason: VendorToolDenyReason.SURFACE,
    });
  });

  it.each([RoutingMode.LOCAL_ONLY, RoutingMode.PRIVACY_FIRST])(
    'refuses privacy mode %s',
    (routingMode) => {
      expect(decideVendorTool(request({ routingMode }))).toMatchObject({
        reason: VendorToolDenyReason.PRIVACY_MODE,
      });
    },
  );

  it('refuses a local-only thread and the coding agent', () => {
    expect(decideVendorTool(request({ localOnlyThread: true }))).toMatchObject({
      reason: VendorToolDenyReason.PRIVACY_MODE,
    });
    expect(decideVendorTool(request({ codingAgent: true }))).toMatchObject({
      reason: VendorToolDenyReason.CODING_AGENT,
    });
  });

  it('refuses Free unless the admin turns the Free switch on', () => {
    expect(decideVendorTool(request({ paidPlan: false }))).toMatchObject({
      reason: VendorToolDenyReason.PLAN,
    });
    expect(
      decideVendorTool(
        request({ paidPlan: false, settings: { ...SETTINGS, freePlanEnabled: true } }),
      ).allowed,
    ).toBe(true);
  });

  it('honours the master and per-tool switches', () => {
    expect(
      decideVendorTool(request({ settings: { ...SETTINGS, allEnabled: false } })),
    ).toMatchObject({
      reason: VendorToolDenyReason.ALL_OFF,
    });
    expect(
      decideVendorTool(request({ settings: { ...SETTINGS, webSearchEnabled: false } })),
    ).toMatchObject({
      reason: VendorToolDenyReason.TOOL_OFF,
    });
    expect(
      decideVendorTool(
        request({
          kind: VendorToolKind.CODE_EXECUTION,
          settings: { ...SETTINGS, codeExecutionEnabled: false },
        }),
      ),
    ).toMatchObject({ reason: VendorToolDenyReason.TOOL_OFF });
  });

  it('refuses an unknown provider and a tool the provider lacks', () => {
    expect(decideVendorTool(request({ provider: 'MISTRAL' }))).toMatchObject({
      reason: VendorToolDenyReason.PROVIDER_UNSUPPORTED,
    });
  });

  it.each([null, undefined, -1, 1.5, Number.NaN])('refuses an unpriced rate %s', (rate) => {
    expect(
      decideVendorTool(request({ rates: { searchCallMicroUsd: rate, codeRunMicroUsd: 1 } })),
    ).toMatchObject({ reason: VendorToolDenyReason.UNPRICED });
  });

  it('refuses a zero allowance, and an allowance that overflows the hold', () => {
    expect(
      decideVendorTool(request({ settings: { ...SETTINGS, webSearchesPerAnswer: 0 } })),
    ).toMatchObject({ reason: VendorToolDenyReason.NO_ALLOWANCE });
    expect(
      decideVendorTool(
        request({ rates: { searchCallMicroUsd: Number.MAX_SAFE_INTEGER, codeRunMicroUsd: 1 } }),
      ),
    ).toMatchObject({ allowed: false });
  });

  it('sends the vendor cap field only where one is verified', () => {
    const openai = decideVendorTool(request({ provider: 'openai' }));
    const grok = decideVendorTool(request({ provider: 'GROK' }));
    expect(openai).toMatchObject({ capField: VendorToolCapField.MAX_TOOL_CALLS });
    expect(grok).toMatchObject({ allowed: true, capField: null });
  });

  it.each([
    [{ webOff: true }, VendorToolDenyReason.WEB_OFF],
    [{ connectedApp: true }, VendorToolDenyReason.CONNECTED_APP],
  ])('refuses the search, not the code, on %j', (override, reason) => {
    expect(decideVendorTool(request(override))).toMatchObject({ allowed: false, reason });
    expect(
      decideVendorTool(request({ ...override, kind: VendorToolKind.CODE_EXECUTION })),
    ).not.toMatchObject({ reason });
  });

  it('refuses a call that is not the answer, one with other tools, and a search after our own search', () => {
    expect(decideVendorTool(request({ answerCall: false }))).toMatchObject({
      reason: VendorToolDenyReason.NOT_AN_ANSWER,
    });
    expect(decideVendorTool(request({ otherToolsOffered: true }))).toMatchObject({
      reason: VendorToolDenyReason.OTHER_TOOLS,
    });
    expect(decideVendorTool(request({ ownSearchRan: true }))).toMatchObject({
      reason: VendorToolDenyReason.OWN_SEARCH,
    });
    // Our search does not stop a code run.
    expect(
      decideVendorTool(request({ ownSearchRan: true, kind: VendorToolKind.CODE_EXECUTION }))
        .allowed,
    ).toBe(true);
  });

  it('uses the code-run allowance and the code-run rate for code execution', () => {
    expect(decideVendorTool(request({ kind: VendorToolKind.CODE_EXECUTION }))).toMatchObject({
      maxUses: 2,
      unitPriceMicroUsd: 5_000,
      holdMicroUsd: 10_000,
      billing: VendorToolBilling.PER_USE,
    });
  });

  it('allows a known zero code rate (Gemini) and refuses a code tool with no rate row', () => {
    const gemini = decideVendorTool(
      request({
        provider: 'GEMINI',
        kind: VendorToolKind.CODE_EXECUTION,
        rates: { searchCallMicroUsd: 14_000, codeRunMicroUsd: 0 },
      }),
    );
    expect(gemini).toMatchObject({ allowed: true, unitPriceMicroUsd: 0, holdMicroUsd: 0 });
    expect(
      decideVendorTool(
        request({
          provider: 'GEMINI',
          kind: VendorToolKind.CODE_EXECUTION,
          rates: { searchCallMicroUsd: 14_000, codeRunMicroUsd: null },
        }),
      ),
    ).toMatchObject({ reason: VendorToolDenyReason.UNPRICED });
  });

  it('holds one full container session for OpenAI code, however many runs are allowed', () => {
    const openai = decideVendorTool(
      request({
        provider: 'OPENAI',
        kind: VendorToolKind.CODE_EXECUTION,
        rates: { searchCallMicroUsd: 10_000, codeRunMicroUsd: 30_000 },
      }),
    );
    expect(openai).toMatchObject({
      maxUses: 2,
      billing: VendorToolBilling.PER_SESSION,
      holdMicroUsd: 30_000,
    });
  });

  it('holds Claude code per use at the 5-minute minimum price when it runs alone', () => {
    const claude = decideVendorTool(
      request({
        kind: VendorToolKind.CODE_EXECUTION,
        rates: { searchCallMicroUsd: 10_000, codeRunMicroUsd: 4_167 },
      }),
    );
    expect(claude).toMatchObject({ holdMicroUsd: 8_334, billing: VendorToolBilling.PER_USE });
  });
});

describe('freeCodeNextToSearch', () => {
  const search = decideVendorTool(request());
  const code = decideVendorTool(
    request({
      kind: VendorToolKind.CODE_EXECUTION,
      rates: { searchCallMicroUsd: 10_000, codeRunMicroUsd: 4_167 },
    }),
  );

  it('makes Claude code free when a search rides in the same request', () => {
    if (!search.allowed || !code.allowed) throw new Error('setup');
    const result = freeCodeNextToSearch('ANTHROPIC', [search, code]);
    expect(result[1]).toMatchObject({
      billing: VendorToolBilling.FREE_WITH_SEARCH,
      holdMicroUsd: 0,
    });
    expect(result[0]).toEqual(search);
  });

  it('keeps Claude code paid when it runs alone, and every other vendor paid', () => {
    if (!search.allowed || !code.allowed) throw new Error('setup');
    expect(freeCodeNextToSearch('ANTHROPIC', [code])[0]).toMatchObject({ holdMicroUsd: 8_334 });
    expect(freeCodeNextToSearch('OPENAI', [search, code])[1]).toMatchObject({
      holdMicroUsd: 8_334,
    });
  });
});

describe('decideVendorTools', () => {
  it('adds the hold of the allowed tools only', () => {
    const { kind: _kind, ...base } = request();
    const result = decideVendorTools(
      { ...base, rates: { searchCallMicroUsd: 10_000, codeRunMicroUsd: null } },
      [VendorToolKind.WEB_SEARCH, VendorToolKind.CODE_EXECUTION],
    );
    expect(result.holdMicroUsd).toBe(30_000);
    expect(result.decisions[1]).toMatchObject({
      allowed: false,
      reason: VendorToolDenyReason.UNPRICED,
    });
  });
});

describe('buildVendorToolSettings', () => {
  it('reads every key', () => {
    const values: Record<string, number | boolean> = {
      'chat.vendorToolsEnabled': true,
      'chat.vendorToolsFreePlanEnabled': false,
      'chat.vendorWebSearchEnabled': true,
      'chat.vendorCodeExecutionEnabled': false,
      'chat.vendorWebSearchesPerAnswer': 3,
      'chat.vendorCodeRunsPerAnswer': 2,
      'chat.vendorToolResultTokensPerUse': 6000,
      'chat.vendorToolMaxSources': 8,
      'chat.vendorWebFetchMaxContentTokens': 10000,
    };
    expect(buildVendorToolSettings((key) => values[key] ?? false)).toEqual({
      allEnabled: true,
      freePlanEnabled: false,
      webSearchEnabled: true,
      codeExecutionEnabled: false,
      webSearchesPerAnswer: 3,
      codeRunsPerAnswer: 2,
      resultTokensPerUse: 6000,
      maxSources: 8,
      webFetchMaxContentTokens: 10000,
    });
  });
});
