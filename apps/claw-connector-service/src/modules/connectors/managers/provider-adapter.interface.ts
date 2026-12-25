import type { ModelBehaviorProbeResult } from '@claw/shared-types';
import { type HealthCheckResult, type NormalizedModel } from '../types/connectors.types';
import { type ProviderCreditHeadroom } from '../types/credit-headroom.types';

export interface ProviderAdapter {
  healthCheck(config: ConnectorConfig): Promise<HealthCheckResult>;
  syncModels(config: ConnectorConfig): Promise<NormalizedModel[]>;
  getCapabilities(): ProviderCapabilities;
  // Optional: not every provider exposes a surface a behavioural probe can
  // exercise. Callers must check rather than assume, so an unprobed provider
  // reports FAILED instead of silently looking proven.
  probeToolCapability?(
    config: ConnectorConfig,
    modelKey: string,
  ): Promise<ModelBehaviorProbeResult>;
  // Optional: only providers that pre-authorize output against the key's
  // credit (OpenRouter) expose it. Never throws — an unreadable balance is
  // `{ known: false }`, and the caller then applies no pre-flight cap.
  getCreditHeadroom?(config: ConnectorConfig): Promise<ProviderCreditHeadroom>;
}

export type ConnectorConfig = {
  provider: string;
  apiKey: string;
  baseUrl?: string;
  region?: string;
  // Only some providers scope a key to a workspace. Anthropic's identity-linked
  // keys reject every request that does not name one.
  workspaceId?: string;
  // The most models an Ollama sync keeps (setting connector.ollamaCatalogMaxModels).
  catalogMaxModels?: number;
  // Cloudflare Workers AI puts the account in every URL path. Filled into the
  // preset's `{ACCOUNT_ID}` placeholder; never logged, though it is not secret.
  accountId?: string;
  // Extra headers for an LLM gateway in front of the provider (F092). Added
  // under the provider's own headers by withGatewayHeaders; never logged.
  gatewayHeaders?: Record<string, string>;
};

export type ProviderCapabilities = {
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
};
