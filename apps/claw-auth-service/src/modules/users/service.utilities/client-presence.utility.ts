import { type ClientSurface, resolveClientSurface } from '@claw/shared-types';

import { PresenceState } from '../../../common/enums';
import { type ClientPresenceView } from '../types/users.types';
import { resolvePresence } from './presence.utility';

/** Stored presence rows as the admin view lists them, most recently seen first. */
export function toClientPresence(
  rows: ReadonlyArray<{ client: string; lastSeenAt: Date }>,
): ClientPresenceView[] {
  return rows
    .map((row) => ({ client: resolveClientSurface(row.client), lastSeenAt: row.lastSeenAt }))
    .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
}

/** The apps inside the online window, in the order given. */
export function toOnlineClients(
  presence: readonly ClientPresenceView[],
  now: Date,
): ClientSurface[] {
  return presence
    .filter((entry) => resolvePresence(entry.lastSeenAt, now) === PresenceState.ONLINE)
    .map((entry) => entry.client);
}
