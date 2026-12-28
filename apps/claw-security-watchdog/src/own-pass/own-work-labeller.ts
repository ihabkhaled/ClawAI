/**
 * Reads the accepted passes that cover an event's time and applies {@link ownWorkLabel}.
 *
 * Fails toward alarming: an unreadable store means no label, so the alert is delivered and the
 * address can be blocked exactly as if no pass existed.
 */
import type { WatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import { ownWorkLabel } from './own-pass-label';
import { OWN_PASS_DOMAIN_SCOPES } from './own-pass-label.constants';
import type { OwnPassLabel } from './own-pass-label.types';
import { MongoAcceptedPassStore } from './own-pass-store';
import type { AcceptedPassStore } from './own-pass-store.types';

/** Who may be named for this event, or `null`. Never rejects. */
export type OwnWorkLabeller = (event: WatchdogEvent) => Promise<OwnPassLabel>;

export function createOwnWorkLabeller(
  store: Pick<AcceptedPassStore, 'activeAt'> = new MongoAcceptedPassStore(),
): OwnWorkLabeller {
  return async (event) => {
    const eventMs = Date.parse(event.detectedAt);
    // A domain that can never be labelled costs no read.
    if (Number.isNaN(eventMs) || OWN_PASS_DOMAIN_SCOPES[event.domain] === undefined) return null;
    try {
      const stored = await store.activeAt(eventMs);
      return ownWorkLabel(
        event,
        stored.map(({ fromAddress, acceptedAt: _acceptedAt, ...pass }) => ({
          fromAddress,
          pass: { v: 1, ...pass },
        })),
      );
    } catch (error) {
      logger.warn(
        { eventId: event.id, error: (error as Error).message },
        'own-pass: accepted passes unreadable; the event is treated as not ours',
      );
      return null;
    }
  };
}
