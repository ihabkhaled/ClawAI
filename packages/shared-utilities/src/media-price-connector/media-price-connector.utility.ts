import { MEDIA_ADAPTER_PRICE_CONNECTORS } from './media-price-connector.constants';

/** True for a hosted media adapter name such as `VIDEO_GROK`. */
export function isMediaAdapterProvider(provider: string): boolean {
  return MEDIA_ADAPTER_PRICE_CONNECTORS.has(provider);
}

/** The name a provider's price is stored under: a media adapter's connector, any other name unchanged. */
export function mediaPriceConnector(provider: string): string {
  return MEDIA_ADAPTER_PRICE_CONNECTORS.get(provider) ?? provider;
}
