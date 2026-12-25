import { VendorToolBilling, VendorToolKind } from '../../vendor-tools/enums/vendor-tool.enums';
import type {
  VendorToolAllowed,
  VendorToolSettings,
} from '../../vendor-tools/types/vendor-tool.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { VendorToolsTurn, VendorToolsTurnInput } from '../types/vendor-tools-turn.types';
import { vendorOfProvider } from './vendor-server-tools.utility';

/**
 * The prompt tokens the credit hold adds for the tool uses a turn may make: the result text each use may put in the
 * prompt. The fees are never tokens: they are held as money (`vendorToolsHoldMicroUsd`).
 */
export function vendorToolsHoldTokens(
  allowed: ReadonlyArray<VendorToolAllowed>,
  settings: VendorToolSettings,
  includesFetch: boolean,
): number {
  let tokens = 0;
  for (const tool of allowed) {
    tokens += tool.maxUses * settings.resultTokensPerUse;
    if (includesFetch && tool.kind === VendorToolKind.WEB_SEARCH) {
      tokens += tool.maxUses * settings.webFetchMaxContentTokens;
    }
  }
  return tokens;
}

/** The vendor's fees for the most uses a turn may make, searches and code runs together, in micro-USD. */
export function vendorToolsHoldMicroUsd(allowed: ReadonlyArray<VendorToolAllowed>): number {
  return allowed.reduce((sum, tool) => sum + tool.holdMicroUsd, 0);
}

/** Which fields carry the allowed tools for this provider; undefined when the provider cannot carry them now. */
export function buildVendorToolsTurn(input: VendorToolsTurnInput): VendorToolsTurn | undefined {
  const search = input.allowed.find((tool) => tool.kind === VendorToolKind.WEB_SEARCH);
  const code = input.allowed.find((tool) => tool.kind === VendorToolKind.CODE_EXECUTION);
  if (search === undefined && code === undefined) return undefined;
  const provider = input.provider.trim().toUpperCase();
  const holdMicroUsd = vendorToolsHoldMicroUsd(input.allowed);
  const plan = {
    searchMax: search?.maxUses ?? 0,
    codeMax: code?.maxUses ?? 0,
    maxSources: input.settings.maxSources,
    codeBilling: code?.billing ?? VendorToolBilling.PER_USE,
    rates: {
      searchCallMicroUsd: search?.unitPriceMicroUsd ?? null,
      codeRunMicroUsd: code?.unitPriceMicroUsd ?? null,
    },
  };
  if (provider === 'ANTHROPIC') {
    if (!input.nativeAnthropicBody) return undefined;
    return {
      anthropicVendorTools: {
        ...(search === undefined
          ? {}
          : {
              webSearch: { maxUses: search.maxUses },
              // Fetching a page costs only its tokens, which the hold already counts; it follows the search switch.
              webFetch: {
                maxUses: search.maxUses,
                maxContentTokens: input.settings.webFetchMaxContentTokens,
              },
            }),
        ...(code === undefined ? {} : { codeExecution: true }),
        // The hold for results is carried by `vendorToolsHoldTokens`, not counted a second time here.
        holdTokensPerUse: 0,
        maxSources: input.settings.maxSources,
      },
      vendorToolsHoldTokens: vendorToolsHoldTokens(
        input.allowed,
        input.settings,
        search !== undefined,
      ),
      vendorToolsHoldMicroUsd: holdMicroUsd,
      vendorToolsPlan: plan,
    };
  }
  const holdTokens = vendorToolsHoldTokens(input.allowed, input.settings, false);
  const vendor = vendorOfProvider(provider);
  if (vendor !== undefined) {
    return {
      vendorServerTools: {
        vendor,
        spec: {
          ...(search === undefined ? {} : { webSearch: { maxCalls: search.maxUses } }),
          ...(code === undefined ? {} : { codeExecution: { maxCalls: code.maxUses } }),
        },
      },
      vendorToolsHoldTokens: holdTokens,
      vendorToolsHoldMicroUsd: holdMicroUsd,
      vendorToolsPlan: plan,
    };
  }
  if (provider === 'GEMINI') {
    // Google documents search and code execution together; a model that refuses the pair gets the one retry
    // without vendor tools. The model then picks by what the question needs.
    return {
      geminiServerTools: {
        googleSearch: search !== undefined,
        urlContext: false,
        codeExecution: code !== undefined,
      },
      vendorToolsHoldTokens: holdTokens,
      vendorToolsHoldMicroUsd: holdMicroUsd,
      vendorToolsPlan: plan,
    };
  }
  return undefined;
}

/** The extra prompt tokens a call's vendor tools add to its hold; 0 when it carries none. */
export function heldVendorToolTokens(options: ExecutionOptions | undefined): number {
  return options?.vendorToolsHoldTokens ?? 0;
}

/**
 * The fee a call's vendor tools add to its hold, as the reserve input's field; empty when it carries none.
 * The settlement sends none: `searchCalls` and `codeRuns` price every fee, and one fee never goes both ways.
 */
export function heldVendorToolCost(options: ExecutionOptions | undefined): {
  toolCostMicroUsd?: number;
} {
  const cost = options?.vendorToolsHoldMicroUsd ?? 0;
  return cost > 0 ? { toolCostMicroUsd: cost } : {};
}

/** The vendor-tool fields of a call's options, or undefined when the call carries none. */
export function pickVendorToolsTurn(
  options: ExecutionOptions | undefined,
): VendorToolsTurn | undefined {
  if (options === undefined) return undefined;
  const turn: VendorToolsTurn = {
    ...(options.anthropicVendorTools === undefined
      ? {}
      : { anthropicVendorTools: options.anthropicVendorTools }),
    ...(options.vendorServerTools === undefined
      ? {}
      : { vendorServerTools: options.vendorServerTools }),
    ...(options.geminiServerTools === undefined
      ? {}
      : { geminiServerTools: options.geminiServerTools }),
    ...(options.vendorToolsHoldTokens === undefined
      ? {}
      : { vendorToolsHoldTokens: options.vendorToolsHoldTokens }),
    ...(options.vendorToolsHoldMicroUsd === undefined
      ? {}
      : { vendorToolsHoldMicroUsd: options.vendorToolsHoldMicroUsd }),
    ...(options.vendorToolsPlan === undefined ? {} : { vendorToolsPlan: options.vendorToolsPlan }),
  };
  return Object.keys(turn).length === 0 ? undefined : turn;
}
