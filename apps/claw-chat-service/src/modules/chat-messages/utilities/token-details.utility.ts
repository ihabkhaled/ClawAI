import type { TokenDetails } from '../types/token-details.types';

/** The optional token counts of a call, only the ones the provider reported. */
export function tokenDetails(counts: TokenDetails): TokenDetails {
  const { cachedTokens, cacheWriteTokens, reasoningTokens } = counts;
  return {
    ...(cachedTokens === undefined ? {} : { cachedTokens }),
    ...(cacheWriteTokens === undefined ? {} : { cacheWriteTokens }),
    ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
  };
}
