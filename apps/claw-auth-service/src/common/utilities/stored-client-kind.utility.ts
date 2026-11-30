import { type ClientSurface, knownClientSurface } from '@claw/shared-types';

import { type SessionClientKind } from '../../generated/prisma';

/** A client as a ledger column stores it: unknown is NULL, never a guess. */
export function toStoredClientKind(client: ClientSurface | undefined): SessionClientKind | null {
  const known = knownClientSurface(client);
  return known === undefined ? null : `${known}`;
}
