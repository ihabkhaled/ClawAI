import { VendorToolBilling, VendorToolKind } from '../../vendor-tools/enums/vendor-tool.enums';
import type {
  VendorToolAllowed,
  VendorToolSettings,
} from '../../vendor-tools/types/vendor-tool.types';
import { MICRO_USD_PER_MILLION_TOKENS } from '../constants/vendor-tools-turn.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { VendorToolsTurn, VendorToolsTurnInput } from '../types/vendor-tools-turn.types';
import { vendorOfProvider } from './vendor-server-tools.utility';

// The extra prompt tokens that hold `microUsd` at the model's input price. Rounded up: a hold is never short.
function priceAsTokens(microUsd: number, inputPerMillionMicroUsd: number): number {
  return Math.ceil((microUsd * MICRO_USD_PER_MILLION_TOKENS) / inputPerMillionMicroUsd);
}

/**
 * The tokens the credit hold adds for the tool uses a turn may make: each allowed use at its price (as input tokens
 * at the model's own input rate) plus the result text it may put in the prompt. The reservation has no field for tool
 * money, so the price rides as prompt tokens; the settlement is exact because the real count is sent at the end.
 */
export function vendorToolsHoldTokens(
  allowed: ReadonlyArray<VendorToolAllowed>,
  settings: VendorToolSettings,
  inputPerMillionMicroUsd: number,
  includesFetch: boolean,
): number {
  let tokens = 0;
  for (const tool of allowed) {
    tokens += priceAsTokens(tool.holdMicroUsd, inputPerMillionMicroUsd);
    tokens += tool.maxUses * settings.resultTokensPerUse;
    if (includesFetch && tool.kind === VendorToolKind.WEB_SEARCH) {
      tokens += tool.maxUses * settings.webFetchMaxContentTokens;
    }
  }
  return tokens;
}

/** Which fields carry the allowed tools for this provider; undefined when the provider cannot carry them now. */
export function buildVendorToolsTurn(input: VendorToolsTurnInput): VendorToolsTurn | undefined {
  const search = input.allowed.find((tool) => tool.kind === VendorToolKind.WEB_SEARCH);
  const code = input.allowed.find((tool) => tool.kind === VendorToolKind.CODE_EXECUTION);
  if (search === undefined && code === undefined) return undefined;
  const provider = input.provider.trim().toUpperCase();
  const plan = {
    searchMax: search?.maxUses ?? 0,
    codeMax: code?.maxUses ?? 0,
    maxSources: input.settings.maxSources,
    codeBilling: code?.billing ?? VendorToolBilling.PER_USE,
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
        input.inputPerMillionMicroUsd,
        search !== undefined,
      ),
      vendorToolsPlan: plan,
    };
  }
  const holdTokens = vendorToolsHoldTokens(
    input.allowed,
    input.settings,
    input.inputPerMillionMicroUsd,
    false,
  );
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
      vendorToolsPlan: plan,
    };
  }
  if (provider === 'GEMINI') {
    // Search and code in one request is not verified for Gemini, so a turn that may search runs search only.
    const sent = search ?? code;
    return {
      geminiServerTools:
        search === undefined
          ? { googleSearch: false, urlContext: false, codeExecution: true }
          : { googleSearch: true, urlContext: false, codeExecution: false },
      vendorToolsHoldTokens:
        sent === undefined
          ? 0
          : vendorToolsHoldTokens([sent], input.settings, input.inputPerMillionMicroUsd, false),
      vendorToolsPlan: { ...plan, codeMax: search === undefined ? plan.codeMax : 0 },
    };
  }
  return undefined;
}

/** The extra prompt tokens a call's vendor tools add to its hold; 0 when it carries none. */
export function heldVendorToolTokens(options: ExecutionOptions | undefined): number {
  return options?.vendorToolsHoldTokens ?? 0;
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
    ...(options.vendorToolsPlan === undefined ? {} : { vendorToolsPlan: options.vendorToolsPlan }),
  };
  return Object.keys(turn).length === 0 ? undefined : turn;
}
