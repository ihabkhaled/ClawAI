import type { PaygSurface, RoutingMode } from '@claw/shared-types';

import type { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type {
  VendorToolBilling,
  VendorToolCapField,
  VendorToolDenyReason,
  VendorToolKind,
} from '../enums/vendor-tool.enums';

/** One read of the vendor-tool registry keys; build it per request with `buildVendorToolSettings`. */
export interface VendorToolSettings {
  allEnabled: boolean;
  freePlanEnabled: boolean;
  webSearchEnabled: boolean;
  codeExecutionEnabled: boolean;
  webSearchesPerAnswer: number;
  codeRunsPerAnswer: number;
  /** Tokens one search result may add to the prompt; sizes the hold, so a long result cannot exceed it. */
  resultTokensPerUse: number;
  /** Most sources one answer keeps from the vendor. */
  maxSources: number;
  /** Largest page a vendor fetch may read, in tokens (Anthropic web fetch). */
  webFetchMaxContentTokens: number;
}

/**
 * The price row of the chosen model: integer micro-USD per use. Null or absent = the row has no price (the tool is
 * never sent); 0 = a known zero (the vendor bills tokens only). Code runs have their own rate, apart from plugin tool turns.
 */
export interface VendorToolRates {
  searchCallMicroUsd: number | null | undefined;
  codeRunMicroUsd: number | null | undefined;
}

export interface VendorToolRequest {
  kind: VendorToolKind;
  provider: string;
  surface: ChatSurface | undefined;
  routingMode: RoutingMode | undefined;
  localOnlyThread: boolean;
  codingAgent: boolean;
  paidPlan: boolean;
  /** True only for the call that writes the answer; labs, judges, critics and helpers are never offered a tool. */
  answerCall: boolean;
  /** Plugin tools, the tool loop or a native tool catalog ride on this call: a vendor tool does not mix with them. */
  otherToolsOffered: boolean;
  /** Our own research or search already put results in this turn's prompt: the vendor does not search a second time. */
  ownSearchRan: boolean;
  /** The user switched web research off for this turn: nothing may search. */
  webOff: boolean;
  /** A connected app is on the turn: the vendor writes its own queries, so private names could reach the web. */
  connectedApp: boolean;
  rates: VendorToolRates;
  settings: VendorToolSettings;
}

/** What one answer was allowed to use: the caps the reply reader and the sources step work from. */
export interface VendorToolsPlan {
  searchMax: number;
  codeMax: number;
  maxSources: number;
  /** How code runs are counted into money; the settlement counts what the vendor reported this way. */
  codeBilling: VendorToolBilling;
  /** The unit prices of the allowed tools, for a fee recorded while charging is off. */
  rates: VendorToolRates;
}

export interface VendorToolAllowed {
  allowed: true;
  kind: VendorToolKind;
  maxUses: number;
  capField: VendorToolCapField | null;
  billing: VendorToolBilling;
  unitPriceMicroUsd: number;
  holdMicroUsd: number;
}

export interface VendorToolDenied {
  allowed: false;
  kind: VendorToolKind;
  reason: VendorToolDenyReason;
}

export type VendorToolDecision = VendorToolAllowed | VendorToolDenied;

/** Calls a vendor reported for one answer, already normalised to whole counts. */
export interface VendorToolUsage {
  searchCalls: number;
  codeRuns: number;
}

/** Who a vendor fee belongs to and the prices it is counted at, kept from the hold until the answer. */
export interface VendorFeeOwner {
  userId: string;
  provider: string;
  model: string;
  surface: PaygSurface;
  plan: VendorToolsPlan;
}

export interface ChargeInput {
  usage: VendorToolUsage;
  rates: VendorToolRates;
  maxSearchCalls: number;
  maxCodeRuns: number;
}

export interface VendorToolCharge {
  searchCalls: number;
  codeRuns: number;
  costMicroUsd: number;
  overrunCalls: number;
}

export type VendorToolSettingReader = (key: VendorToolSettingKey) => number | boolean;

export type VendorToolSettingKey =
  | 'chat.vendorToolsEnabled'
  | 'chat.vendorToolsFreePlanEnabled'
  | 'chat.vendorWebSearchEnabled'
  | 'chat.vendorCodeExecutionEnabled'
  | 'chat.vendorWebSearchesPerAnswer'
  | 'chat.vendorCodeRunsPerAnswer'
  | 'chat.vendorToolResultTokensPerUse'
  | 'chat.vendorToolMaxSources'
  | 'chat.vendorWebFetchMaxContentTokens';

/** One page a vendor tool read or cited, kept for the answer. Untrusted text: shown, never obeyed. */
export interface VendorToolSource {
  url: string;
  title: string;
}

/** What the vendor says its tools did in one response, the same shape for every vendor. */
export interface VendorToolReport {
  searchCalls: number;
  fetchCalls: number;
  codeRuns: number;
  sources: VendorToolSource[];
}

/** The parts of a model response any vendor's tool report can sit in (structural, so this folder needs no chat types). */
export interface VendorToolReportInput {
  vendorToolUnits?: {
    webSearchRequests: number;
    webFetchRequests: number;
    codeExecutionRequests: number;
  };
  vendorToolSources?: ReadonlyArray<{ url: string; title: string }>;
  vendorToolUsage?: {
    web_search_calls: number;
    code_execution_calls: number;
    sources: ReadonlyArray<{ url: string; title: string }>;
  };
  vendorToolEvidence?: {
    searchQueries: number;
    urlRetrievals: number;
    codeRuns: number;
    sources: ReadonlyArray<{ url: string; title: string }>;
  };
}
