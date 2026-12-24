/** Token counts a provider may add to a call's input and output. */
export type TokenDetails = {
  cachedTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
};
