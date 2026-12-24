export enum VendorToolKind {
  WEB_SEARCH = 'WEB_SEARCH',
  CODE_EXECUTION = 'CODE_EXECUTION',
}

export enum VendorToolDenyReason {
  ALL_OFF = 'ALL_OFF',
  SURFACE = 'SURFACE',
  PRIVACY_MODE = 'PRIVACY_MODE',
  CODING_AGENT = 'CODING_AGENT',
  PLAN = 'PLAN',
  TOOL_OFF = 'TOOL_OFF',
  PROVIDER_UNSUPPORTED = 'PROVIDER_UNSUPPORTED',
  UNPRICED = 'UNPRICED',
  NO_ALLOWANCE = 'NO_ALLOWANCE',
  NOT_AN_ANSWER = 'NOT_AN_ANSWER',
  OTHER_TOOLS = 'OTHER_TOOLS',
  OWN_SEARCH = 'OWN_SEARCH',
  WEB_OFF = 'WEB_OFF',
  CONNECTED_APP = 'CONNECTED_APP',
  VENDOR_REFUSED = 'VENDOR_REFUSED',
}

/** How a tool's use is counted into money: each use, one container session per answer, or nothing at all. */
export enum VendorToolBilling {
  PER_USE = 'PER_USE',
  PER_SESSION = 'PER_SESSION',
  FREE_WITH_SEARCH = 'FREE_WITH_SEARCH',
}

export enum VendorToolCapField {
  MAX_USES = 'max_uses',
  MAX_TOOL_CALLS = 'max_tool_calls',
}
