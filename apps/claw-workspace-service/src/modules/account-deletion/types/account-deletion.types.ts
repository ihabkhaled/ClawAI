import type { WorkspaceProvider } from '../../../generated/prisma';

/** The connector fields the purge needs: what to revoke at the provider and what to delete. */
export type DeletableConnector = {
  id: string;
  provider: WorkspaceProvider;
  encryptedTokens: string | null;
};

export type AccountDeletionCounts = {
  connectors: number;
  providerGrantsRevoked: number;
  rows: number;
};

export type IdRow = { id: string };

/** What a purge removed, and whether it reached the end (false when a batch cap stopped it). */
export type PurgeTally = { removed: number; complete: boolean };
