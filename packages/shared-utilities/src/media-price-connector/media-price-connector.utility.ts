import { MEDIA_ADAPTER_PRICE_CONNECTORS } from './media-price-connector.constants';

/** True for a hosted media adapter name such as `VIDEO_GROK`. */
export function isMediaAdapterProvider(provider: string): boolean {
  return MEDIA_ADAPTER_PRICE_CONNECTORS.has(provider);
}

/** The name a provider's price is stored under: a media adapter's connector, any other name unchanged. */
export function mediaPriceConnector(provider: string): string {
  return MEDIA_ADAPTER_PRICE_CONNECTORS.get(provider) ?? provider;
}

/** Every name one provider's models are known by: its price connector and that connector's media adapters. */
export function mediaProviderAliases(provider: string): string[] {
  const connector = mediaPriceConnector(provider);
  const adapters = [...MEDIA_ADAPTER_PRICE_CONNECTORS]
    .filter(([, target]) => target === connector)
    .map(([adapter]) => adapter);
  return [...new Set([provider, connector, ...adapters])];
}
