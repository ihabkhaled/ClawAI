import type {
  VendorToolAllowed,
  VendorToolSettings,
} from '../../vendor-tools/types/vendor-tool.types';
import type { ExecutionOptions } from './execution-options.types';

/** The fields a turn's vendor tools add to the call's options; empty object = no tool. */
export type VendorToolsTurn = Pick<
  ExecutionOptions,
  | 'anthropicVendorTools'
  | 'vendorServerTools'
  | 'geminiServerTools'
  | 'vendorToolsHoldTokens'
  | 'vendorToolsHoldMicroUsd'
  | 'vendorToolsPlan'
>;

export interface VendorToolsTurnInput {
  provider: string;
  /** Anthropic's tools ride only on the native body, which the call has when prompt caching is armed. */
  nativeAnthropicBody: boolean;
  allowed: ReadonlyArray<VendorToolAllowed>;
  settings: VendorToolSettings;
}
