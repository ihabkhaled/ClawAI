import type { PaygFinalizeCalls } from '@claw/shared-entitlements';
import type { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import type { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { AssembledContext } from './context.types';
import type { ExecutionOptions } from './execution-options.types';
import type { PaygCallOptions } from './payg.types';

/** What `VendorToolsManager.apply` needs to decide the provider's own tools for one model call. */
export interface VendorToolsApplyInput {
  provider: string;
  model: string;
  surface: ChatSurface;
  context: AssembledContext;
  options: ExecutionOptions | undefined;
  /** The PAYG surface the call is billed under (the coding agent is refused by it). */
  paygSurface: PaygSurface | undefined;
}

/** What one provider call's credit hold is placed from. */
export interface PaygHoldArgs {
  provider: string;
  model: string;
  context: AssembledContext;
  ledgerContext: TokenLedgerContext;
  requestedMax: number;
  paygCall: PaygCallOptions | undefined;
  executionOptions?: ExecutionOptions;
}

/**
 * The call counts a settlement sends. Vendor code runs have their own count (`codeRuns`), apart from the tool-call
 * count plugin tool turns use. Until `PaygFinalizeCalls` itself names the field this carries it.
 */
export type VendorFinalizeCalls = PaygFinalizeCalls & { codeRuns?: number };
