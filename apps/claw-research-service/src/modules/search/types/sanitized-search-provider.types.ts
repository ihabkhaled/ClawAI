import type { SearchProvider } from '../../../generated/prisma';

/** Shape returned to clients — never echoes the encrypted secret blob. */
export type SanitizedSearchProvider = Omit<SearchProvider, 'encryptedSecret' | 'secretVersion'> & {
  hasSecret: boolean;
  /** No key stored and the provider cannot work without one: the list shows "needs key". */
  needsKey: boolean;
  secretVersion: number;
};
